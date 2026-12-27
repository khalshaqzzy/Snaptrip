import { applyOps, OFFER_TTL_MS } from './apply.js';
import type { EphemeralLiveContext, LivePlace } from './live.js';
import { computeLedger, formatIdr } from './money.js';
import type { TripOp } from './ops.js';
import {
  bookingOf,
  deriveLegs,
  isBooked,
  leaveFrom,
  stayForNight,
  timedItems,
  type DerivedLeg,
} from './schedule.js';
import {
  fromInstant,
  itemDurationMin,
  itemEnd,
  itemStart,
  MINUTE_MS,
  shiftTiming,
} from './time.js';
import { distanceKm, legTiming } from './transport.js';
import type { Day, Item, TripDocument } from './trip.js';

export type DiagnosticCode =
  | 'TIME_OVERLAP'
  | 'CLOSED_AT_VISIT'
  | 'ARRIVES_AFTER_CLOSE'
  | 'IMPOSSIBLE_TRANSFER'
  | 'FLIGHT_BUFFER_MISSED'
  | 'TIGHT_CONNECTION'
  | 'CLOSES_SOON'
  | 'NO_LODGING_NIGHT'
  | 'OVER_BUDGET'
  | 'STALE_PRICE'
  | 'BOOKING_MISMATCH'
  | 'HIGH_COMMUTE_LOAD'
  | 'GEOGRAPHIC_OUTLIER'
  | 'DAY_OVERPACKED'
  | 'UNVERIFIED_HOURS';

/** Never persisted: messages can contain live travel times and opening hours. */
export interface Diagnostic {
  /** Stable for the same finding, so previews can tell new findings from resolved ones. */
  id: string;
  code: DiagnosticCode;
  severity: 'error' | 'warning' | 'info';
  critical: boolean;
  dayId: string | null;
  itemIds: string[];
  /** Stands alone. `onStop` says the same next to the stop it is about, without its name. */
  message: string;
  onStop: string;
  quickFix: { label: string; ops: TripOp[] } | null;
}

const TIGHT_MIN = 10;
const CLOSES_SOON_MIN = 30;
const OUTLIER_KM = 15;
const COMMUTE_WARNING_MIN = 150;
const COMMUTE_CRITICAL_MIN = 210;
const COMMUTE_CRITICAL_SHARE = 0.3;
const PACKED_STOPS = 8;
const PACKED_ACTIVE_MIN = 14 * 60;
const SHIFT_STEP_MIN = 5;
const WEEK_MIN = 7 * 1440;

export type HoursState = 'open' | 'closes_soon' | 'closed' | 'after_close' | 'unverified';

/** Opening state for a visit that starts at `start`. */
export function hoursAt(place: LivePlace | undefined, start: number, zone: string): HoursState {
  if (!place?.openingPeriods) return 'unverified';
  const local = fromInstant(start, zone);
  const weekday = new Date(`${local.date}T00:00:00Z`).getUTCDay();
  const [h, m] = local.time.split(':').map(Number) as [number, number];
  const minute = h * 60 + m;
  const at = weekday * 1440 + minute;
  let closedToday = false;
  for (const p of place.openingPeriods) {
    const open = p.weekday * 1440 + p.open;
    const length = p.close > p.open ? p.close - p.open : p.close + 1440 - p.open;
    const elapsed = (at - open + WEEK_MIN) % WEEK_MIN;
    if (elapsed < length) {
      const alwaysOpen = length === 1440 && place.openingPeriods.length === 7;
      return !alwaysOpen && length - elapsed < CLOSES_SOON_MIN ? 'closes_soon' : 'open';
    }
    if (p.weekday === weekday && p.close > p.open && minute >= p.close) closedToday = true;
  }
  const opensLater = place.openingPeriods.some((p) => p.weekday === weekday && p.open > minute);
  return closedToday && !opensLater ? 'after_close' : 'closed';
}

export interface RippleResult {
  /** Shifts of flexible items (and accepted preferred ones), in schedule order. */
  ops: TripOp[];
  /** The first item that could not move, with the shift it would need. */
  blockedBy: {
    itemId: string;
    reason: 'locked' | 'preferred' | 'closing';
    proposedOp: TripOp | null;
  } | null;
}

/**
 * Resolves downstream time pressure in one fixed order: use free slack, shift flexible items,
 * stop at a preferred item with a proposal, and never move a locked item or pass closing time.
 */
export function rippleDay(
  doc: TripDocument,
  live: EphemeralLiveContext,
  dayId: string,
  acceptedPreferred: ReadonlySet<string> = new Set(),
): RippleResult {
  const day = doc.days.find((d) => d.id === dayId);
  const result: RippleResult = { ops: [], blockedBy: null };
  if (!day) return result;
  const legs = legsByPair(doc, day);
  const items = timedItems(doc, dayId).filter((i) => i.type !== 'stay');
  let previousEnd: number | null = null;
  let previous: Item | null = null;
  for (const item of items) {
    const start = itemStart(item)!;
    let actual = start;
    if (previous && previousEnd !== null) {
      const leg = legs.get(`${previous.id}>${item.id}`);
      const timing = leg ? legTiming(leg, live) : null;
      const needed =
        previousEnd + ((timing?.travelMin ?? 0) + (timing?.bufferMin ?? 0)) * MINUTE_MS;
      if (needed > start) {
        const step = SHIFT_STEP_MIN * MINUTE_MS;
        const target = Math.ceil(needed / step) * step;
        const op: TripOp = {
          type: 'update_item',
          itemId: item.id,
          // Naming the flexibility keeps a shifted item from becoming a user-chosen time.
          patch: { ...shiftTiming(item, target), flexibility: item.flexibility },
        };
        if (item.locked || item.type === 'flight' || isBooked(bookingOf(doc, item))) {
          return { ...result, blockedBy: { itemId: item.id, reason: 'locked', proposedOp: null } };
        }
        if (item.flexibility === 'preferred' && !acceptedPreferred.has(item.id)) {
          return { ...result, blockedBy: { itemId: item.id, reason: 'preferred', proposedOp: op } };
        }
        const place = item.placeId ? live.places[item.placeId] : undefined;
        const before = hoursAt(place, start, item.startZone);
        const after = hoursAt(place, target, item.startZone);
        const wasOpen = before === 'open' || before === 'closes_soon';
        if ((after === 'after_close' || after === 'closed') && wasOpen) {
          return { ...result, blockedBy: { itemId: item.id, reason: 'closing', proposedOp: null } };
        }
        if (fromInstant(target, item.startZone).date !== day.date) {
          return { ...result, blockedBy: { itemId: item.id, reason: 'closing', proposedOp: null } };
        }
        result.ops.push(op);
        actual = target;
      }
    }
    const length = (itemDurationMin(item) ?? 0) * MINUTE_MS;
    previousEnd = Math.max(previousEnd ?? -Infinity, actual + length);
    previous = item;
  }
  return result;
}

function legsByPair(doc: TripDocument, day: Day): Map<string, DerivedLeg> {
  return new Map(deriveLegs(doc, day).map((l) => [`${l.from.id}>${l.to.id}`, l]));
}

/** Returns the fix only when it applies cleanly and leaves nothing blocked. */
function rippleFix(
  doc: TripDocument,
  live: EphemeralLiveContext,
  dayId: string,
): Diagnostic['quickFix'] {
  const { ops, blockedBy } = rippleDay(doc, live, dayId);
  if (!ops.length || blockedBy) return null;
  let n = 0;
  const check = applyOps(doc, ops, {
    actor: 'user',
    mutationId: 'quick-fix-check',
    baseVersion: doc.version,
    now: live.now,
    newId: () => `check-${n++}`,
  });
  if (check.status !== 'applied') return null;
  return { label: ops.length === 1 ? 'Move 1 stop later' : `Move ${ops.length} stops later`, ops };
}

const dateText = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

function endsText(item: Item): string {
  const end = itemEnd(item);
  const at = end === null ? '' : ` at ${fromInstant(end, item.endZone).time}`;
  return item.type === 'flight' ? `your flight lands${at}` : `${item.label} ends${at}`;
}

/** Pure schedule and budget checks. Missing live data yields "unverified", never a guess. */
export function diagnoseTrip(doc: TripDocument, live: EphemeralLiveContext): Diagnostic[] {
  const out: Diagnostic[] = [];
  const add = (
    code: DiagnosticCode,
    severity: Diagnostic['severity'],
    dayId: string | null,
    itemIds: string[],
    message: string,
    extra: { critical?: boolean; quickFix?: Diagnostic['quickFix']; onStop?: string } = {},
  ) =>
    out.push({
      id: [code, dayId ?? '-', ...itemIds].join('|'),
      code,
      severity,
      critical: extra.critical ?? false,
      dayId,
      itemIds,
      message,
      onStop: extra.onStop ?? message,
      quickFix: extra.quickFix ?? null,
    });

  doc.days.forEach((day, dayIndex) => {
    if (live.checkingDayIds.includes(day.id)) return;
    const items = timedItems(doc, day.id);
    const stops = items.filter((i) => i.type !== 'stay');
    let fix: Diagnostic['quickFix'] | undefined;
    const quickFix = () => (fix ??= rippleFix(doc, live, day.id));

    const overlapping = new Set<string>();
    stops.forEach((item, i) => {
      const start = itemStart(item)!;
      const clash = stops.slice(0, i).find((p) => (itemEnd(p) ?? itemStart(p)!) > start);
      if (!clash) return;
      overlapping.add(`${clash.id}>${item.id}`);
      add(
        'TIME_OVERLAP',
        'error',
        day.id,
        [clash.id, item.id],
        `${item.label} starts before ${clash.label} ${clash.type === 'flight' ? 'lands' : 'ends'}`,
        {
          quickFix: quickFix(),
          onStop: `Starts before ${endsText(clash)}`,
        },
      );
    });

    let commute = 0;
    for (const leg of deriveLegs(doc, day)) {
      const { travelMin, bufferMin } = legTiming(leg, live);
      if (travelMin === null) continue;
      commute += travelMin;
      const from = leg.kind === 'from_stay' ? null : leaveFrom(leg.from);
      const to = leg.kind === 'to_stay' || leg.to.type === 'stay' ? null : itemStart(leg.to);
      if (from === null || to === null || overlapping.has(`${leg.from.id}>${leg.to.id}`)) continue;
      const spare = (to - from) / MINUTE_MS - travelMin - bufferMin;
      const ids = [leg.from.id, leg.to.id];
      const isFlight = leg.from.type === 'flight' || leg.to.type === 'flight';
      if (spare < 0) {
        const late = Math.ceil(-spare);
        add(
          isFlight ? 'FLIGHT_BUFFER_MISSED' : 'IMPOSSIBLE_TRANSFER',
          'error',
          day.id,
          ids,
          isFlight
            ? leg.to.type === 'flight'
              ? `You would reach the airport for ${leg.to.label} ${late} min late`
              : `You would reach ${leg.to.label} ${late} min late after landing`
            : `You would reach ${leg.to.label} ${late} min late`,
          {
            quickFix: quickFix(),
            onStop:
              leg.to.type === 'flight'
                ? `You would be at the airport ${late} min late`
                : `You would arrive ${late} min late`,
          },
        );
      } else if (spare < TIGHT_MIN) {
        add(
          'TIGHT_CONNECTION',
          'warning',
          day.id,
          ids,
          `Only ${Math.floor(spare)} min to spare before ${leg.to.label}`,
          { onStop: `Only ${Math.floor(spare)} min to spare` },
        );
      }
    }
    const firstStart = stops[0] ? itemStart(stops[0])! : 0;
    const lastEnd = Math.max(firstStart, ...stops.map((i) => itemEnd(i) ?? itemStart(i)!));
    const activeMin = (lastEnd - firstStart) / MINUTE_MS;
    if (commute > COMMUTE_WARNING_MIN) {
      const critical =
        commute > COMMUTE_CRITICAL_MIN ||
        (activeMin > 0 && commute > activeMin * COMMUTE_CRITICAL_SHARE);
      add(
        'HIGH_COMMUTE_LOAD',
        'warning',
        day.id,
        [],
        `About ${(commute / 60).toFixed(1)} h of travel this day`,
        { critical },
      );
    }

    for (const item of items) {
      if (item.type === 'activity' || item.type === 'food') checkHours(item, day.id);
    }
    const visits = stops.filter((i) => i.type === 'activity' || i.type === 'food');
    const busy = visits.reduce((sum, i) => sum + (itemDurationMin(i) ?? 0), 0);
    if (visits.length > PACKED_STOPS || busy > PACKED_ACTIVE_MIN) {
      add(
        'DAY_OVERPACKED',
        'info',
        day.id,
        [],
        `${visits.length} stops may be too many for one day`,
      );
    }
    checkOutliers(day);

    if (dayIndex < doc.days.length - 1 && !stayForNight(doc, day.date) && !fliesOvernight(day)) {
      add(
        'NO_LODGING_NIGHT',
        'warning',
        day.id,
        [],
        `No stay for the night of ${dateText(day.date)}`,
      );
    }
  });

  function checkHours(item: Item, dayId: string) {
    if (!item.placeId) return;
    const state = hoursAt(live.places[item.placeId], itemStart(item)!, item.startZone);
    if (state === 'unverified')
      add(
        'UNVERIFIED_HOURS',
        'info',
        dayId,
        [item.id],
        `Opening hours for ${item.label} are not verified`,
        { onStop: 'Opening hours not verified' },
      );
    if (state === 'closed')
      add('CLOSED_AT_VISIT', 'error', dayId, [item.id], `${item.label} is closed at that time`, {
        onStop: 'Closed at that time',
      });
    if (state === 'after_close')
      add(
        'ARRIVES_AFTER_CLOSE',
        'error',
        dayId,
        [item.id],
        `You would reach ${item.label} after it closes`,
        { onStop: 'You would arrive after it closes' },
      );
    if (state === 'closes_soon')
      add(
        'CLOSES_SOON',
        'warning',
        dayId,
        [item.id],
        `${item.label} closes within 30 min of your arrival`,
        { onStop: 'Closes within 30 min of your arrival' },
      );
  }

  function checkOutliers(day: Day) {
    const located = Object.values(doc.items).flatMap((i) => {
      const at = i.placeId ? live.places[i.placeId]?.location : null;
      const counts =
        i.dayId === day.id && i.type !== 'flight' && i.type !== 'transfer' && i.type !== 'note';
      return at && counts ? [{ item: i, at }] : [];
    });
    if (located.length < 3) return;
    for (const { item, at } of located) {
      const nearest = Math.min(
        ...located.filter((o) => o.item !== item).map((o) => distanceKm(at, o.at)),
      );
      if (nearest > OUTLIER_KM) {
        add(
          'GEOGRAPHIC_OUTLIER',
          'info',
          day.id,
          [item.id],
          `${item.label} is ${Math.round(nearest)} km from the other stops`,
          { onStop: `${Math.round(nearest)} km from the other stops` },
        );
      }
    }
  }

  function fliesOvernight(day: Day): boolean {
    return Object.values(doc.items).some(
      (i) =>
        i.type === 'flight' &&
        i.startDate === day.date &&
        i.endDate !== null &&
        i.endDate > day.date,
    );
  }

  const ledger = computeLedger(doc);
  if (ledger.remainingIdr !== null && ledger.remainingIdr < 0) {
    add('OVER_BUDGET', 'warning', null, [], `${formatIdr(-ledger.remainingIdr)} over budget`);
  }
  const now = Date.parse(live.now);
  for (const item of Object.values(doc.items)) {
    if (item.dayId && live.checkingDayIds.includes(item.dayId)) continue;
    const booking = bookingOf(doc, item);
    const day = doc.days.find((d) => d.id === item.dayId);
    if (item.startDate && isBooked(booking) && item.startDate !== day?.date) {
      add(
        'BOOKING_MISMATCH',
        'warning',
        item.dayId,
        [item.id],
        `${item.label} is booked for ${dateText(item.startDate)}, which does not match the plan`,
        { onStop: `Booked for ${dateText(item.startDate)}, not this day` },
      );
    }
  }
  for (const booking of Object.values(doc.bookings)) {
    if (booking.priceSource !== 'kiwi_quote' || booking.paymentStatus !== 'unbooked') continue;
    if (!booking.capturedAt || now - Date.parse(booking.capturedAt) <= OFFER_TTL_MS) continue;
    const linked = Object.values(doc.items).filter((i) => i.bookingId === booking.id);
    add(
      'STALE_PRICE',
      'warning',
      null,
      linked.map((i) => i.id),
      `The fare for ${booking.title} needs a fresh check`,
    );
  }
  const rank = { error: 0, warning: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

import { applyOps, OFFER_TTL_MS } from './apply.js';
import type { EphemeralLiveContext, LivePlace } from './live.js';
import { airportForCity } from './geography.js';
import { checkInAfter, firstNight } from './flows.js';
import { computeLedger, formatIdr } from './money.js';
import type { TripOp } from './ops.js';
import {
  bookingOf,
  deriveLegs,
  isBooked,
  isProtected,
  itemsInDay,
  stayForNight,
  timedItems,
  type DerivedLeg,
} from './schedule.js';
import {
  daysBetween,
  fromInstant,
  itemDurationMin,
  itemEnd,
  itemStart,
  MINUTE_MS,
  shiftTiming,
} from './time.js';
import { departures, distanceKm, legTiming } from './transport.js';
import type { Day, Item, TripDocument } from './trip.js';

export type DiagnosticCode =
  | 'TIME_OVERLAP'
  | 'STILL_FLYING'
  | 'NIGHT_BEFORE_LANDING'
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

export const TIGHT_MIN = 10;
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
  const items = timedItems(doc, dayId);
  let previousEnd: number | null = null;
  let previous: Item | null = null;
  /** The stop before it was moved here and now leaves this one too little room. */
  const crowded = (needed: number, room: number, item: Item) =>
    result.ops.length > 0 &&
    needed + room > itemStart(item)! &&
    item.type !== 'flight' &&
    !isProtected(doc, item) &&
    (item.flexibility !== 'preferred' || acceptedPreferred.has(item.id));
  for (const item of items) {
    const start = itemStart(item)!;
    let actual = start;
    if (previous && previousEnd !== null) {
      const leg = legs.get(`${previous.id}>${item.id}`);
      const timing = leg ? legTiming(leg, live) : null;
      const needed =
        previousEnd + ((timing?.travelMin ?? 0) + (timing?.bufferMin ?? 0)) * MINUTE_MS;
      // What moves gets a little room for its ride, so the fix is not the next thing to fix.
      const room = timing?.travelMin == null ? 0 : TIGHT_MIN * MINUTE_MS;
      if (needed > start && item.type === 'stay') {
        // Check-in waits. The stops after it do not.
        actual = needed;
      } else if (needed > start || crowded(needed, room, item)) {
        const step = SHIFT_STEP_MIN * MINUTE_MS;
        const target = Math.ceil((needed + room) / step) * step;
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
    const length =
      ((item.type === 'stay' ? item.durationMin : itemDurationMin(item)) ?? 0) * MINUTE_MS;
    previousEnd = Math.max(previousEnd ?? -Infinity, actual + length);
    previous = item;
  }
  return result;
}

function legsByPair(doc: TripDocument, day: Day): Map<string, DerivedLeg> {
  return new Map(deriveLegs(doc, day).map((l) => [`${l.from.id}>${l.to.id}`, l]));
}

/** Problems that make a day impossible as planned, apart from opening hours. */
const TIMING = new Set<DiagnosticCode>([
  'TIME_OVERLAP',
  'STILL_FLYING',
  'IMPOSSIBLE_TRANSFER',
  'FLIGHT_BUFFER_MISSED',
]);

/** Returns the fix only when the day works afterwards. */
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
  // Moving one stop can put it behind the next, so the whole day is looked at again.
  const left = diagnose(check.doc, live, false);
  if (left.some((d) => d.dayId === dayId && TIMING.has(d.code))) return null;
  return { label: ops.length === 1 ? 'Move 1 stop later' : `Move ${ops.length} stops later`, ops };
}

/**
 * Gives one stop another start, but only when that leaves the day in the same order with nothing
 * late or overlapping. Otherwise the choice is not a one-press fix.
 */
function retimeFix(
  doc: TripDocument,
  live: EphemeralLiveContext,
  item: Item,
  target: number,
  label: string,
): Diagnostic['quickFix'] {
  const { dayId } = item;
  const day = doc.days.find((d) => d.id === dayId);
  if (!day || item.locked || item.type === 'flight' || isBooked(bookingOf(doc, item))) return null;
  if (fromInstant(target, item.startZone).date !== day.date) return null;
  const place = item.placeId ? live.places[item.placeId] : undefined;
  const hours = hoursAt(place, target, item.startZone);
  if (hours === 'closed' || hours === 'after_close') return null;
  const ops: TripOp[] = [
    {
      type: 'update_item',
      itemId: item.id,
      patch: { ...shiftTiming(item, target), flexibility: item.flexibility },
    },
  ];
  const check = applyOps(doc, ops, {
    actor: 'user',
    mutationId: 'quick-fix-check',
    baseVersion: doc.version,
    now: live.now,
    newId: () => 'check',
  });
  if (check.status !== 'applied') return null;
  const order = (d: TripDocument) =>
    timedItems(d, day.id)
      .map((i) => i.id)
      .join();
  const after = rippleDay(check.doc, live, day.id);
  return order(doc) === order(check.doc) && !after.ops.length && !after.blockedBy
    ? { label, ops }
    : null;
}

/** Moves a visit into the opening hours of the same day, as close to the plan as they allow. */
function openingFix(
  doc: TripDocument,
  live: EphemeralLiveContext,
  item: Item,
): Diagnostic['quickFix'] {
  const start = itemStart(item);
  const periods = item.placeId ? live.places[item.placeId]?.openingPeriods : null;
  if (start === null || !periods) return null;
  const local = fromInstant(start, item.startZone);
  const weekday = new Date(`${local.date}T00:00:00Z`).getUTCDay();
  const [h, m] = local.time.split(':').map(Number) as [number, number];
  const now = h * 60 + m;
  const length = Math.max(CLOSES_SOON_MIN, itemDurationMin(item) ?? 0);
  const starts = periods
    .filter((p) => p.weekday === weekday && p.close > p.open)
    .flatMap((p) => [Math.ceil(p.open / 15) * 15, Math.floor((p.close - length) / 15) * 15])
    .sort((a, b) => Math.abs(a - now) - Math.abs(b - now));
  for (const minute of starts) {
    const target = start + (minute - now) * MINUTE_MS;
    const label = `Move to ${fromInstant(target, item.startZone).time}`;
    const fix = retimeFix(doc, live, item, target, label);
    if (fix) return fix;
  }
  return null;
}

/** "45 min", "1 h 20 min" */
export const span = (min: number) =>
  min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;

const dateText = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

function endsText(item: Item): string {
  const end = itemEnd(item);
  const at = end === null ? '' : ` at ${fromInstant(end, item.endZone).time}`;
  return item.type === 'flight' ? `your flight lands${at}` : `${item.label} ends${at}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const landsText = (flight: Item): string => {
  const { date, time } = fromInstant(itemEnd(flight)!, flight.endZone);
  return `${dateText(date)} at ${time}`;
};

/** The flight of an earlier day that lands last, on this day or after it. */
function latestLanding(doc: TripDocument, dayIndex: number): Item | undefined {
  const { date } = doc.days[dayIndex]!;
  return doc.days
    .slice(0, dayIndex)
    .flatMap((d) => itemsInDay(doc, d.id))
    .filter((i) => i.type === 'flight' && i.endDate && i.endDate >= date && itemEnd(i) !== null)
    .sort((a, b) => itemEnd(b)! - itemEnd(a)!)[0];
}

/** Starts a stay on the night of the landing. */
function laterStay(doc: TripDocument, stay: Item, night: string): Diagnostic['quickFix'] {
  const day = doc.days.find((d) => d.date === night);
  if (!day || isProtected(doc, stay) || !stay.endDate || stay.endDate <= night) return null;
  const { landing } = firstNight(doc)!;
  const startTime = checkInAfter(landing, night, '14:00');
  const before = timedItems(doc, day.id).filter((i) => i.startTime! <= startTime);
  return {
    label: `Start on ${dateText(night)}`,
    ops: [
      {
        type: 'move_item',
        itemId: stay.id,
        dayId: day.id,
        afterItemId: before.at(-1)?.id ?? null,
      },
      {
        type: 'update_item',
        itemId: stay.id,
        patch: {
          startDate: night,
          startTime,
          endDate: stay.endDate,
          flexibility: stay.flexibility,
        },
      },
    ],
  };
}

const leavesText = (flight: Item): string =>
  `your flight leaves at ${flight.startTime ?? 'an unknown time'}`;

/** Pure schedule and budget checks. Missing live data yields "unverified", never a guess. */
export function diagnoseTrip(doc: TripDocument, live: EphemeralLiveContext): Diagnostic[] {
  return diagnose(doc, live, true);
}

function diagnose(doc: TripDocument, live: EphemeralLiveContext, fixes: boolean): Diagnostic[] {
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
    const quickFix = () => {
      if (fix === undefined) fix = fixes ? rippleFix(doc, live, day.id) : null;
      return fix;
    };

    const flights = items.filter((i) => i.type === 'flight');
    const airport = airportForCity(doc.brief.destinations.value[0]);
    const goesHome = (i: Item) => i.flight !== null && i.flight.from === airport;
    // One flight in a trip of one day can go either way.
    const twoWays = doc.days.length > 1 || flights.length > 1;
    const outbound = dayIndex === 0 && twoWays ? flights.find((i) => !goesHome(i)) : undefined;
    const lastFlight = dayIndex === doc.days.length - 1 ? flights.at(-1) : undefined;
    const homebound =
      lastFlight && (dayIndex > 0 || goesHome(lastFlight) || flights.length > 1)
        ? lastFlight
        : undefined;
    // A meal hours before the flight there, or after the flight home, is in the wrong city. It can
    // also be meant that way, so it is no error.
    for (const item of stops.filter((i) => i.type === 'activity' || i.type === 'food')) {
      const start = itemStart(item)!;
      if (outbound && (itemEnd(item) ?? start) <= itemStart(outbound)!) {
        add(
          'TIME_OVERLAP',
          'warning',
          day.id,
          [outbound.id, item.id],
          `${item.label} is before ${outbound.label}`,
          { onStop: `Starts before ${endsText(outbound)}` },
        );
      }
      if (homebound && start >= (itemEnd(homebound) ?? itemStart(homebound)!)) {
        const message = `${item.label} is after ${homebound.label}`;
        add('TIME_OVERLAP', 'warning', day.id, [homebound.id, item.id], message, {
          onStop: `Starts after ${leavesText(homebound)}`,
        });
      }
    }

    // A flight that takes a night or two makes the days it is in the air impossible.
    const flying = latestLanding(doc, dayIndex);
    const missed = stops.filter(
      (i) => flying && i.type !== 'flight' && itemStart(i)! < itemEnd(flying)!,
    );
    if (flying && missed.length > 2) {
      const lost =
        missed.length === stops.length ? `its ${missed.length} stops` : `${missed.length} stops`;
      add(
        'STILL_FLYING',
        'error',
        day.id,
        [],
        `You are still on the way on Day ${dayIndex + 1}, so ${lost} cannot happen`,
        { onStop: `You land on ${landsText(flying)}, so ${lost} cannot happen` },
      );
    } else if (flying) {
      for (const item of missed) {
        add(
          'TIME_OVERLAP',
          'error',
          day.id,
          [flying.id, item.id],
          `${item.label} starts before ${flying.label} lands`,
          { onStop: `Starts before you land on ${landsText(flying)}` },
        );
      }
    }
    const { night } = firstNight(doc) ?? {};
    for (const stay of items.filter((i) => i.type === 'stay' && dayIndex === 0)) {
      if (!night || !stay.startDate || stay.startDate >= night) continue;
      const early = plural(daysBetween(stay.startDate, night), 'night');
      add(
        'NIGHT_BEFORE_LANDING',
        'warning',
        day.id,
        [stay.id],
        `${stay.label} starts ${early} before you can be there`,
        {
          onStop: `Starts ${early} before you can be there`,
          quickFix: laterStay(doc, stay, night),
        },
      );
    }

    const overlapping = new Set<string>();
    stops.forEach((next, i) => {
      const start = itemStart(next)!;
      const previous = stops.slice(0, i).find((p) => (itemEnd(p) ?? itemStart(p)!) > start);
      if (!previous) return;
      // On the day of arrival nothing can happen before the landing, so the stop is what is wrong.
      const arrival = dayIndex === 0 && next.type === 'flight' && previous.type !== 'flight';
      const [clash, item] = arrival ? [next, previous] : [previous, next];
      // The ride between them runs in the order of the day, which may be the other way round.
      overlapping.add(`${clash.id}>${item.id}`).add(`${item.id}>${clash.id}`);
      add(
        'TIME_OVERLAP',
        'error',
        day.id,
        [clash.id, item.id],
        clash === homebound
          ? `${item.label} starts after ${clash.label} leaves`
          : `${item.label} starts before ${clash.label} ${clash.type === 'flight' ? 'lands' : 'ends'}`,
        {
          quickFix: quickFix(),
          onStop:
            clash === homebound
              ? `Starts after ${leavesText(clash)}`
              : `Starts before ${endsText(clash)}`,
        },
      );
    });

    let commute = 0;
    const legs = deriveLegs(doc, day);
    const leaving = departures(legs, live);
    for (const leg of legs) {
      const { travelMin, bufferMin } = legTiming(leg, live);
      const isFlight = leg.from.type === 'flight' || leg.to.type === 'flight';
      // Bags and check-in take their time however long the road is, so a flight is looked at anyway.
      if (travelMin === null && !isFlight) continue;
      // The way to and from an airport is not something another plan would shorten.
      if (!isFlight) commute += travelMin ?? 0;
      const from = leg.kind === 'from_stay' ? null : (leaving.get(leg.from.id) ?? null);
      const to = leg.kind === 'to_stay' || leg.to.type === 'stay' ? null : itemStart(leg.to);
      if (from === null || to === null || overlapping.has(`${leg.from.id}>${leg.to.id}`)) continue;
      const spare = (to - from) / MINUTE_MS - (travelMin ?? 0) - bufferMin;
      const ids = [leg.from.id, leg.to.id];
      if (spare < 0) {
        const late = `${travelMin === null ? 'at least ' : ''}${span(Math.ceil(-spare))}`;
        add(
          isFlight ? 'FLIGHT_BUFFER_MISSED' : 'IMPOSSIBLE_TRANSFER',
          'error',
          day.id,
          ids,
          isFlight
            ? leg.to.type === 'flight'
              ? `You would reach the airport for ${leg.to.label} ${late} late`
              : `You would reach ${leg.to.label} ${late} late after landing`
            : `You would reach ${leg.to.label} ${late} late`,
          {
            quickFix: quickFix(),
            onStop:
              leg.to.type === 'flight'
                ? `You would be at the airport ${late} late`
                : `You would arrive ${late} late`,
          },
        );
      } else if (travelMin !== null && spare < TIGHT_MIN) {
        const left = Math.floor(spare);
        const room = left ? `Only ${left} min to spare` : 'No time to spare';
        add('TIGHT_CONNECTION', 'warning', day.id, ids, `${room} before ${leg.to.label}`, {
          onStop: room,
          quickFix: roomFix(leg.to, TIGHT_MIN - spare),
        });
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
        `Day ${dayIndex + 1} has ${span(Math.round(commute))} of travel`,
        { critical, onStop: `${span(Math.round(commute))} of travel this day` },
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
        `${visits.length} stops may be too many for Day ${dayIndex + 1}`,
        { onStop: `${visits.length} stops may be too many for one day` },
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

  function roomFix(item: Item, missingMin: number) {
    const more = Math.ceil(missingMin / SHIFT_STEP_MIN) * SHIFT_STEP_MIN;
    if (!fixes) return null;
    const target = itemStart(item)! + more * MINUTE_MS;
    return retimeFix(doc, live, item, target, `Start ${more} min later`);
  }

  function checkHours(item: Item, dayId: string) {
    const openAgain = () => (fixes ? openingFix(doc, live, item) : null);
    // Guests of a place to stay come and go as they like.
    if (!item.placeId || item.type === 'stay') return;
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
        quickFix: openAgain(),
      });
    if (state === 'after_close')
      add(
        'ARRIVES_AFTER_CLOSE',
        'error',
        dayId,
        [item.id],
        `You would reach ${item.label} after it closes`,
        {
          onStop: 'You would arrive after it closes',
          quickFix: openAgain(),
        },
      );
    if (state === 'closes_soon')
      add(
        'CLOSES_SOON',
        'warning',
        dayId,
        [item.id],
        `${item.label} closes within 30 min of your arrival`,
        {
          onStop: 'Closes within 30 min of your arrival',
          quickFix: openAgain(),
        },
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
        {
          onStop: `Booked for ${dateText(item.startDate)}, ${day ? 'not this day' : 'a day this trip no longer has'}`,
        },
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

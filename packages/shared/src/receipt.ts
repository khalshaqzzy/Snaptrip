import { z } from 'zod';
import { applyOps, type ApplyContext, type ApplyResult, type Notice } from './apply.js';
import { IdSchema, LocalTimeSchema } from './common.js';
import { getEntity, groupsOf, pick, type Entity } from './changes.js';
import { diagnoseTrip, type Diagnostic } from './diagnose.js';
import type { EphemeralLiveContext } from './live.js';
import { deepEqual } from './hash.js';
import { computeLedger } from './money.js';
import { EntityKindSchema, type Change, type EntityKind, type TripOp } from './ops.js';
import { bookingOf, deriveLegs, isProtected, itemsInDay } from './schedule.js';
import { daysBetween } from './time.js';
import { legTiming } from './transport.js';
import { DateRangeSchema, ItemTypeSchema, type BriefKey, type TripDocument } from './trip.js';
import { undo } from './undo.js';

/** An amount in IDR, a number of people or nights, or the dates of the trip. */
const FactSchema = z.union([z.int(), DateRangeSchema]).nullable();

/** The part of a receipt that may be stored: ids, authored labels and booking money only. */
export const StoredReceiptSchema = z.strictObject({
  changes: z.array(
    z.strictObject({
      entity: EntityKindSchema,
      id: IdSchema,
      label: z.string(),
      /** The name before, when another stop took its place. */
      was: z.string().optional(),
      action: z.enum(['added', 'removed', 'moved', 'parked', 'changed', 'priced']),
      /** The stop right after the change, so an old answer still reads as it did. */
      stop: z
        .strictObject({
          type: ItemTypeSchema,
          /** 0 is Ideas. */
          day: z.int().min(0),
          startTime: LocalTimeSchema.nullable(),
        })
        .optional(),
      /** Where the stop was before, when it has another day or time now. */
      from: z
        .strictObject({ day: z.int().min(0), startTime: LocalTimeSchema.nullable() })
        .optional(),
      /** What a number or date was and is: the budget, the travelers, the dates, a price, the nights of a stay. */
      value: z.strictObject({ was: FactSchema, is: FactSchema }).optional(),
    }),
  ),
  protectedIds: z.array(IdSchema),
  projectedDeltaIdr: z.int(),
  paidDeltaIdr: z.int(),
  /** The total right after it. The same as the difference when these are the first prices. */
  projectedIdr: z.int().optional(),
  /** Stops on each day right after it, notes left out. */
  stopsPerDay: z.array(z.int().min(0)).optional(),
});
export type StoredReceipt = z.infer<typeof StoredReceiptSchema>;

/** Derived from live routing and opening hours, so it is shown but never stored. */
export interface LiveReceipt {
  /** null when a leg on either side has no known travel time. */
  travelDeltaMin: number | null;
  introduced: Diagnostic[];
  resolved: Diagnostic[];
}

export interface ChangeReceipt {
  stored: StoredReceipt;
  live: LiveReceipt;
}

const BRIEF_LABELS: Record<BriefKey, string> = {
  title: 'Trip name',
  origin: 'Origin',
  destinations: 'Destinations',
  dates: 'Dates',
  travelers: 'Travelers',
  targetBudgetIdr: 'Budget',
  interests: 'Interests',
  pace: 'Pace',
  transportPreference: 'Getting around',
  timeZone: 'Time zone',
};

function label(before: TripDocument, after: TripDocument, entity: EntityKind, id: string): string {
  if (entity === 'item') return (after.items[id] ?? before.items[id])!.label;
  if (entity === 'booking') return (after.bookings[id] ?? before.bookings[id])!.title;
  if (entity === 'brief') return BRIEF_LABELS[id as BriefKey];
  if (entity === 'day') return [...after.days, ...before.days].find((d) => d.id === id)!.date;
  const leg = (after.legs[id] ?? before.legs[id])!;
  const name = (itemId: string) =>
    (after.items[itemId] ?? before.items[itemId])?.label ?? 'removed stop';
  return `${name(leg.fromItemId)} → ${name(leg.toItemId)}`;
}

function travelMinutes(doc: TripDocument, live: EphemeralLiveContext): number | null {
  let total = 0;
  for (const day of doc.days) {
    for (const leg of deriveLegs(doc, day)) {
      const { travelMin } = legTiming(leg, live);
      if (travelMin === null) return null;
      total += travelMin;
    }
  }
  return total;
}

/** The stop itself is as it was, apart from its pin on the map. Only what it costs is new. */
const onlyMoney = (was: Entity, is: Entity) =>
  groupsOf('item').every(([group, all]) => {
    if (group === 'money') return !deepEqual(pick(was, all), pick(is, all));
    const fields = all.filter((f) => f !== 'placeId');
    return deepEqual(pick(was, fields), pick(is, fields));
  });

/** Found on the map, and otherwise as it was. Nobody has to read that. */
const onlyPin = (was: Entity, is: Entity) =>
  groupsOf('item').every(([, all]) => {
    const fields = all.filter((f) => f !== 'placeId');
    return deepEqual(pick(was, fields), pick(is, fields));
  });

/** Another hour of the same day. */
const onlyTime = (was: Entity, is: Entity) =>
  (was as { startTime?: unknown }).startTime !== (is as { startTime?: unknown }).startTime &&
  groupsOf('item').every(
    ([group, fields]) => group === 'time' || deepEqual(pick(was, fields), pick(is, fields)),
  );

type Fact = z.infer<typeof FactSchema>;
/** The one number or date a row is about, or null when it is about something else. */
function factOf(doc: TripDocument, entity: EntityKind, id: string): Fact {
  if (entity === 'booking') return doc.bookings[id]?.amountIdr ?? null;
  if (entity === 'item') {
    const item = doc.items[id];
    if (item?.type !== 'stay' || !item.startDate || !item.endDate) return null;
    return daysBetween(item.startDate, item.endDate);
  }
  if (entity !== 'brief') return null;
  if (id === 'targetBudgetIdr') return doc.brief.targetBudgetIdr.value;
  if (id === 'dates') return doc.brief.dates.value;
  if (id === 'travelers') {
    const { adults, children, infants } = doc.brief.travelers.value;
    return adults + children + infants;
  }
  return null;
}

export function buildReceipt(
  before: TripDocument,
  after: TripDocument,
  changes: readonly Change[],
  live: EphemeralLiveContext,
  /** Live context after the change when routes were refetched; defaults to the same one. */
  liveAfter: EphemeralLiveContext = live,
): ChangeReceipt {
  const rows = new Map<string, StoredReceipt['changes'][number]>();
  for (const change of changes) {
    const { entity, id } = change;
    // Several edits read as one: only what differs between the two documents counts.
    const [was, is] = [getEntity(before, entity, id), getEntity(after, entity, id)];
    if (!was && !is) continue;
    if (entity === 'item' && was && is && !deepEqual(was, is) && onlyPin(was, is)) continue;
    let action: StoredReceipt['changes'][number]['action'];
    if (!was) action = 'added';
    else if (!is) action = 'removed';
    else if (change.kind !== 'updated') action = 'changed';
    else if (entity === 'item' && change.group === 'position') {
      action = change.after.dayId === null && change.before.dayId !== null ? 'parked' : 'moved';
    } else action = 'changed';
    if (action === 'changed' && entity === 'item') {
      if (onlyMoney(was!, is!)) action = 'priced';
      else if (onlyTime(was!, is!) && before.items[id]!.type !== 'stay') action = 'moved';
    }
    const key = `${entity}:${id}`;
    const row = rows.get(key);
    if (row && (!['changed', 'priced'].includes(row.action) || action === 'changed')) continue;
    const name = label(before, after, entity, id);
    const old = was && is && entity === 'item' ? before.items[id]!.label : name;
    const stop = entity === 'item' ? (after.items[id] ?? before.items[id]) : undefined;
    const home = after.items[id] ? after : before;
    const place = (doc: TripDocument) => {
      const item = entity === 'item' ? doc.items[id] : undefined;
      return (
        item && {
          day: doc.days.findIndex((d) => d.id === item.dayId) + 1,
          startTime: item.startTime,
        }
      );
    };
    const [stood, stands] = [place(before), place(after)];
    const [had, has] = [factOf(before, entity, id), factOf(after, entity, id)];
    rows.set(key, {
      entity,
      id,
      label: name,
      ...(old !== name && { was: old }),
      action,
      ...(stop && {
        stop: {
          type: stop.type,
          day: home.days.findIndex((d) => d.id === stop.dayId) + 1,
          startTime: stop.startTime,
        },
      }),
      ...(stood && stands && !deepEqual(stood, stands) && { from: stood }),
      ...(was && is && !deepEqual(had, has) && { value: { was: had, is: has } }),
    });
  }
  const touched = new Set(changes.map((c) => `${c.entity}:${c.id}`));
  const protectedIds = Object.values(before.items)
    .filter((i) => {
      const userPriced = bookingOf(before, i)?.priceSource === 'user_edited';
      const untouched = !touched.has(`item:${i.id}`) && !touched.has(`booking:${i.bookingId}`);
      return untouched && (isProtected(before, i) || userPriced);
    })
    .map((i) => i.id);
  const [a, b] = [computeLedger(before), computeLedger(after)];
  const [minutesBefore, minutesAfter] = [
    travelMinutes(before, live),
    travelMinutes(after, liveAfter),
  ];
  const [old, now] = [diagnoseTrip(before, live), diagnoseTrip(after, liveAfter)];
  const oldIds = new Set(old.map((d) => d.id));
  const nowIds = new Set(now.map((d) => d.id));
  return {
    stored: {
      changes: [...rows.values()],
      protectedIds,
      projectedDeltaIdr: b.projectedIdr - a.projectedIdr,
      paidDeltaIdr: b.paidIdr - a.paidIdr,
      projectedIdr: b.projectedIdr,
      stopsPerDay: after.days.map(
        (d) => itemsInDay(after, d.id).filter((i) => i.type !== 'note').length,
      ),
    },
    live: {
      travelDeltaMin:
        minutesBefore === null || minutesAfter === null ? null : minutesAfter - minutesBefore,
      introduced: now.filter((d) => !oldIds.has(d.id)),
      resolved: old.filter((d) => !nowIds.has(d.id)),
    },
  };
}

/**
 * A whole turn as one receipt. The traveler may have edited the trip meanwhile, so the amounts are
 * the difference between the plan and the same plan without the turn, not with the plan before it.
 */
export function turnReceipt(
  before: TripDocument,
  after: TripDocument,
  turn: { turnId: string; changes: readonly Change[]; live: EphemeralLiveContext },
): StoredReceipt {
  const { stored } = buildReceipt(before, after, turn.changes, turn.live);
  let n = 0;
  const without = undo(
    after,
    turn.changes,
    { kind: 'turn', turnId: turn.turnId },
    { mutationId: 'without', newId: () => `without-day-${n++}` },
  ).doc;
  const [a, b] = [computeLedger(without), computeLedger(after)];
  return {
    ...stored,
    projectedDeltaIdr: b.projectedIdr - a.projectedIdr,
    paidDeltaIdr: b.paidIdr - a.paidIdr,
  };
}

export type PreviewResult =
  | { status: 'ok'; receipt: ChangeReceipt; notices: Notice[]; doc: TripDocument }
  | Exclude<ApplyResult, { status: 'applied' | 'duplicate' | 'needs_approval' }>;

/** Consequences of a mutation before it is committed, computed by the same code as the commit. */
export function previewOps(
  doc: TripDocument,
  ops: readonly TripOp[],
  ctx: Omit<ApplyContext, 'approved' | 'mutationId' | 'newId'>,
  live: EphemeralLiveContext,
  liveAfter?: EphemeralLiveContext,
): PreviewResult {
  let n = 0;
  const result = applyOps(doc, ops, {
    ...ctx,
    mutationId: `preview-${doc.version}`,
    newId: () => `preview-day-${n++}`,
    approved: true,
  });
  if (result.status === 'conflict' || result.status === 'error') return result;
  if (result.status !== 'applied') throw new Error(`Unexpected preview status: ${result.status}`);
  const receipt = buildReceipt(doc, result.doc, result.changes, live, liveAfter);
  return { status: 'ok', receipt, notices: result.notices, doc: result.doc };
}

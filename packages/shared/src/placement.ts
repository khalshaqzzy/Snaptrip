import { applyOps } from './apply.js';
import { hoursAt, rippleDay, TIGHT_MIN } from './diagnose.js';
import { ownCheckIn } from './flows.js';
import type { EphemeralLiveContext } from './live.js';
import type { OpOf, TripOp } from './ops.js';
import { deriveLegs, isProtected, itemsInDay, leaveFrom } from './schedule.js';
import {
  fromInstant,
  itemDurationMin,
  itemStart,
  MINUTE_MS,
  shiftTiming,
  toInstant,
} from './time.js';
import { legTiming } from './transport.js';
import type { Item, TripDocument } from './trip.js';

/** Travel time assumed between two stops until a route is known. */
const DEFAULT_TRAVEL_MIN = 20;
const STEP_MS = 5 * MINUTE_MS;
/** A stop that arrives with nothing to spare would only be the next thing to fix. */
const SPARE_MS = TIGHT_MIN * MINUTE_MS;
const FIRST_START = '09:00';

function applied(doc: TripDocument, ops: TripOp[], now: string): TripDocument | null {
  let n = 0;
  const result = applyOps(doc, ops, {
    actor: 'user',
    mutationId: 'placement-check',
    baseVersion: doc.version,
    now,
    newId: () => `placement-${n++}`,
  });
  return result.status === 'applied' ? result.doc : null;
}

const timed = (item: Item) => item.type !== 'note' && item.type !== 'stay' && itemStart(item);

/** Milliseconds on the road along these stops: known rides, or a cautious default for each. */
function road(doc: TripDocument, live: EphemeralLiveContext, stops: Item[]): number {
  const day = doc.days.find((d) => d.id === stops[0]!.dayId);
  const legs = day ? deriveLegs(doc, day) : [];
  return stops.slice(1).reduce((sum, to, i) => {
    const leg = legs.find((l) => l.from.id === stops[i]!.id && l.to.id === to.id);
    const timing = leg ? legTiming(leg, live) : { travelMin: null, bufferMin: 0 };
    return sum + ((timing.travelMin ?? DEFAULT_TRAVEL_MIN) + timing.bufferMin) * MINUTE_MS;
  }, 0);
}

/**
 * Moves a stop and gives it a time that fits its new neighbours. The time stays as it is when it
 * already fits. Flexible stops after it shift later when they have to; protected ones never do.
 */
export function moveOps(
  doc: TripDocument,
  live: EphemeralLiveContext,
  move: OpOf<'move_item'>,
): TripOp[] {
  const moved = applied(doc, [move], live.now);
  const item = moved?.items[move.itemId];
  const day = moved?.days.find((d) => d.id === item?.dayId);
  if (!moved || !item || !day || item.type === 'note' || item.type === 'stay') return [move];
  // Times that were booked or locked belong to the traveler's real plans.
  if (item.type === 'flight' || isProtected(moved, item)) return [move];

  // A stay between two stops has no time of its own, but the road still leads past it.
  const around = itemsInDay(moved, day.id).filter((i) => i.type !== 'note');
  const at = around.findIndex((i) => i.id === item.id);
  const before = around.slice(0, at).filter(timed).at(-1);
  const after = around.slice(at + 1).find(timed);
  // Checking in takes time too, so a stay that is reached on the way counts as well.
  const passed = around.slice(before ? around.indexOf(before) : 0, at);
  const earliest = passed.reduce<number | null>((latest, stop, i) => {
    const free = leaveFrom(stop) ?? itemStart(stop);
    if (free === null) return latest;
    const start = around.indexOf(passed[0]!) + i;
    return Math.max(latest ?? 0, free + road(moved, live, around.slice(start, at + 1)));
  }, null);
  const length = (itemDurationMin(item) ?? 60) * MINUTE_MS;
  const latest = after
    ? itemStart(after)! - road(moved, live, around.slice(at, around.indexOf(after) + 1)) - length
    : null;

  const own = itemStart(item);
  const settle = (own: TripOp[]): TripOp[] => {
    const placed = applied(doc, own, live.now);
    if (!placed) return own;
    const here = placed.items[item.id]!;
    const next = after && placed.items[after.id]!;
    // By the clock the next stop would now come first, so it goes behind before the rest is settled.
    const passedBy =
      next && itemStart(next)! <= itemStart(here)! && next.flexibility === 'flexible';
    const behind: TripOp[] =
      passedBy && next.type !== 'flight' && !isProtected(placed, next)
        ? [
            {
              type: 'update_item',
              itemId: next.id,
              patch: {
                ...shiftTiming(
                  next,
                  Math.ceil(
                    (itemStart(here)! +
                      length +
                      road(moved, live, around.slice(at, around.indexOf(after) + 1)) +
                      SPARE_MS) /
                      STEP_MS,
                  ) * STEP_MS,
                ),
                flexibility: next.flexibility,
              },
            },
          ]
        : [];
    const ops = [...own, ...behind];
    const settled = applied(doc, ops, live.now);
    if (!settled) return own;
    const ripple = rippleDay(settled, assumed(settled, live, day.id), day.id).ops;
    return [...ops, ...ripple.filter((op) => 'itemId' in op && op.itemId !== item.id)];
  };
  const fits =
    own !== null &&
    (earliest === null || own >= earliest + SPARE_MS) &&
    (after === undefined || own + length <= itemStart(after)!);
  if (fits) return settle([move]);
  let start: number;
  if (earliest !== null) start = Math.ceil((earliest + SPARE_MS) / STEP_MS) * STEP_MS;
  else if (latest !== null) start = Math.floor(latest / STEP_MS) * STEP_MS;
  else start = toInstant(day.date, FIRST_START, item.startZone);
  start = whenOpen(item, live, start);

  const shifted = shiftTiming(item, start);
  if (shifted.startDate !== day.date) return [move];
  const retime: TripOp = {
    type: 'update_item',
    itemId: item.id,
    patch: { ...shifted, flexibility: item.flexibility },
  };
  const ops = [move, retime];
  return applied(doc, ops, live.now) ? settle(ops) : [move];
}

/** The first time from `start` on that the place is open, or `start` when it stays closed that day. */
function whenOpen(item: Item, live: EphemeralLiveContext, start: number): number {
  const place = item.placeId ? live.places[item.placeId] : undefined;
  const { date } = fromInstant(start, item.startZone);
  for (let at = start; fromInstant(at, item.startZone).date === date; at += STEP_MS) {
    const hours = hoursAt(place, at, item.startZone);
    if (hours !== 'closed' && hours !== 'after_close') return at;
  }
  return start;
}

/** The live data with the usual travel time where a new neighbour has no route yet. */
function assumed(doc: TripDocument, live: EphemeralLiveContext, dayId: string) {
  const day = doc.days.find((d) => d.id === dayId)!;
  const legs = { ...live.legs };
  for (const leg of deriveLegs(doc, day)) {
    if (legTiming(leg, live).travelMin !== null) continue;
    legs[leg.id] = {
      mode: 'DRIVE',
      status: 'estimated',
      durationMin: DEFAULT_TRAVEL_MIN,
      distanceM: null,
      polyline: null,
      steps: [],
      fare: null,
      betaNotice: false,
      message: null,
    };
  }
  return { ...live, legs };
}

/** Changes the time of a stop and keeps the day in the order things happen. */
export function retimeOps(doc: TripDocument, update: OpOf<'update_item'>, now: string): TripOp[] {
  const next = applied(doc, [update], now);
  const item = next?.items[update.itemId];
  const start = item && item.type !== 'note' ? itemStart(item) : null;
  if (!next || !item || start === null || item.dayId === null) return [update];
  const others = itemsInDay(next, item.dayId).filter((i) => i.id !== item.id);
  const at = itemsInDay(next, item.dayId).findIndex((i) => i.id === item.id);
  const early = others.slice(0, at).some((i) => timed(i) && itemStart(i)! > start);
  const late = others.slice(at).some((i) => timed(i) && itemStart(i)! < start);
  if (!early && !late) return [update];
  const previous = others.filter((i) => timed(i) && itemStart(i)! <= start).at(-1);
  return [
    update,
    {
      type: 'move_item',
      itemId: item.id,
      dayId: item.dayId,
      afterItemId: previous?.id ?? null,
    },
  ];
}

/** Takes a stop out. A room that only waited for the flight there can be entered at the usual time again. */
export function removeOps(doc: TripDocument, itemId: string, now: string): TripOp[] {
  const remove: TripOp = { type: 'remove_item', itemId };
  const first = itemsInDay(doc, doc.days[0]?.id ?? null).find((i) => i.type === 'flight');
  if (first?.id !== itemId) return [remove];
  const back = Object.values(doc.items)
    .filter((i) => i.type === 'stay' && i.dayId !== null && !isProtected(doc, i))
    .flatMap((stay): TripOp[] => {
      const startTime = ownCheckIn(doc, stay);
      if (!stay.startTime || startTime === stay.startTime) return [];
      const patch = { startTime, flexibility: stay.flexibility };
      return retimeOps(doc, { type: 'update_item', itemId: stay.id, patch }, now);
    });
  return [...back, remove];
}

/** Where a stop belongs in a day by its time: the stop it follows, null for first. Never after the flight home. */
export function slotInDay(
  doc: TripDocument,
  itemId: string,
  dayId: string,
): string | null | undefined {
  const time = doc.items[itemId]?.startTime;
  if (!time) return undefined;
  const all = itemsInDay(doc, dayId).filter((i) => i.id !== itemId);
  // The flight on the first day brings the traveler there, so only a second one leads home.
  const flights = all.filter((i) => i.type === 'flight');
  const leaves =
    doc.days.at(-1)?.id === dayId && flights.length > (doc.days.length > 1 ? 0 : 1)
      ? flights.at(-1)!
      : null;
  const others = leaves ? all.slice(0, all.indexOf(leaves)) : all;
  return others.filter((i) => i.startTime !== null && i.startTime <= time).at(-1)?.id ?? null;
}

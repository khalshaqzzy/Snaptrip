import { generateKeyBetween } from 'fractional-indexing';
import { SnaptripError, type Stamp } from './common.js';
import { allLegIds, bookingOf, isBooked, isProtected, itemsInDay } from './schedule.js';
import { addDays, dateRange, daysBetween, itemEnd, itemStart } from './time.js';
import type { BriefKey, BriefValues, DateRange, Day, Item, TripDocument } from './trip.js';

export interface CreateTripInput {
  id: string;
  mutationId: string;
  brief?: Partial<BriefValues>;
  /** Fields the traveler stated; every other field is recorded as assumed. */
  stated?: BriefKey[];
  newId: () => string;
}

export const BRIEF_DEFAULTS: BriefValues = {
  title: 'Untitled trip',
  origin: null,
  destinations: [],
  dates: null,
  travelers: { adults: 1, children: 0, infants: 0 },
  targetBudgetIdr: null,
  interests: [],
  pace: 'balanced',
  transportPreference: 'AUTO',
  timeZone: 'Asia/Jakarta',
};

export function createTrip(input: CreateTripInput): TripDocument {
  const stamp: Stamp = { rev: 0, actor: 'system', turnId: null, mutationId: input.mutationId };
  const values = { ...BRIEF_DEFAULTS, ...input.brief };
  const brief = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      {
        value,
        provenance: input.stated?.includes(key as BriefKey) ? 'stated' : 'assumed',
        stamp: { ...stamp },
      },
    ]),
  ) as TripDocument['brief'];
  const doc: TripDocument = {
    schemaVersion: 1,
    id: input.id,
    version: 0,
    brief,
    days: [],
    items: {},
    legs: {},
    bookings: {},
    offers: {},
    tombstones: {},
    recentMutationIds: [],
  };
  layoutDays(doc, values.dates, stamp, input.newId);
  return doc;
}

/** "4 days in Bali" follows the dates. A name the traveler thought of stays. */
export function titleForDays(title: string, days: number): string {
  return title.replace(/^\d+ days?(?= in )/, days === 1 ? '1 day' : `${days} days`);
}

function newDay(id: string, date: string, stamp: Stamp): Day {
  return {
    id,
    date,
    transportMode: null,
    stamps: { time: { ...stamp }, position: { ...stamp } },
  };
}

/** Order key for a slot; `afterItemId` undefined means last and null means first. */
export function orderKey(
  doc: TripDocument,
  dayId: string | null,
  afterItemId: string | null | undefined,
  movingId: string,
): string {
  const siblings = itemsInDay(doc, dayId).filter((i) => i.id !== movingId);
  if (afterItemId === undefined) return generateKeyBetween(siblings.at(-1)?.order ?? null, null);
  const index = afterItemId === null ? -1 : siblings.findIndex((i) => i.id === afterItemId);
  if (afterItemId !== null && index === -1) {
    throw new SnaptripError('NOT_FOUND', 'The item to place this after is not in that day');
  }
  const before = siblings[index]?.order ?? null;
  // Skip siblings that share the same key after concurrent inserts.
  const next = siblings.slice(index + 1).find((s) => before === null || s.order > before);
  return generateKeyBetween(before, next?.order ?? null);
}

/** The item a timed one follows in its day; undefined when nothing in that day starts later. */
export function slotByTime(doc: TripDocument, item: Item): string | null | undefined {
  const start = itemStart(item);
  if (start === null) return undefined;
  const timed = itemsInDay(doc, item.dayId).filter(
    (i) => i.id !== item.id && i.type !== 'note' && itemStart(i) !== null,
  );
  if (!timed.some((i) => itemStart(i)! > start)) return undefined;
  return timed.filter((i) => itemStart(i)! <= start).at(-1)?.id ?? null;
}

/** Puts an item on a day. A booked item keeps its real dates; any other item moves with the day. */
export function placeItem(
  doc: TripDocument,
  item: Item,
  day: Day | null,
  afterItemId: string | null | undefined,
): void {
  item.order = orderKey(doc, day?.id ?? null, afterItemId, item.id);
  item.dayId = day?.id ?? null;
  if (day && !isBooked(bookingOf(doc, item))) alignDates(item, day.date);
}

export function alignDates(item: Item, date: string): void {
  // Without a start date there is nothing to shift from, so a given end date stands.
  if (item.startDate && item.endDate) {
    item.endDate = addDays(item.endDate, daysBetween(item.startDate, date));
  }
  item.startDate = date;
}

/** Fills dates the caller left out and rejects an end before its start. */
export function completeTiming(item: Item, dayDate: string | null): void {
  if (item.startTime && !item.startDate) item.startDate = dayDate;
  if (item.endTime && !item.endDate && item.startDate) {
    item.endDate = item.startDate;
    const start = itemStart(item);
    if (start !== null && itemEnd(item)! < start) item.endDate = addDays(item.startDate, 1);
  }
  const start = itemStart(item);
  const end = itemEnd(item);
  if (start !== null && end !== null && end < start) {
    throw new SnaptripError('VALIDATION', `"${item.label}" would end before it starts`);
  }
  if (item.startDate && item.endDate && item.endDate < addDays(item.startDate, -1)) {
    throw new SnaptripError('VALIDATION', `"${item.label}" would end before it starts`);
  }
}

/**
 * Rebuilds the day list for new trip dates. Nothing is deleted: items on days that disappear
 * are parked.
 *
 * A trip of the same length, or one that does not overlap the old dates, moves as a block
 * (day 1 stays day 1). Otherwise days are matched by calendar date.
 */
export function layoutDays(
  doc: TripDocument,
  range: DateRange | null,
  stamp: Stamp,
  newId: (date: string) => string,
): void {
  const dates = range ? dateRange(range.startDate, range.endDate) : [];
  const old = doc.days;
  const byIndex = dates.length === old.length || !old.some((d) => dates.includes(d.date));
  const days = dates.map((date, i) => {
    const match = byIndex ? old[i] : old.find((d) => d.date === date);
    return match ? { ...match, date } : newDay(newId(date), date, stamp);
  });
  const previous = new Map(old.map((d) => [d.id, d]));
  const ends = [old[0], old.at(-1)] as const;
  // The way there, the way back and the bed belong to the first and last day, whichever those are.
  const turning = [...itemsInDay(doc, ends[0]?.id ?? null), ...itemsInDay(doc, ends[1]?.id ?? null)]
    .filter((i) => i.dayId !== null && days.length > 1 && old.length > 1 && !isProtected(doc, i))
    .filter((i) => i.type === 'flight' || i.type === 'stay');
  const spans = turning.map((item) => ({
    item,
    first: item.dayId === ends[0]!.id,
    wholeTrip:
      item.type === 'stay' && item.startDate === ends[0]!.date && item.endDate === ends[1]!.date,
  }));
  doc.days = days;

  for (const oldDay of old) {
    for (const item of itemsInDay(doc, oldDay.id)) {
      const day = days.find((d) => d.id === oldDay.id) ?? null;
      const moved = day !== null && previous.get(day.id)!.date !== day.date;
      if (day && !moved) continue;
      if (isBooked(bookingOf(doc, item))) {
        const real = days.find((d) => d.date === item.startDate) ?? null;
        if (real?.id !== item.dayId) placeItem(doc, item, real, undefined);
      } else if (day) alignDates(item, day.date);
      else placeItem(doc, item, null, undefined);
    }
  }
  for (const { item, first, wholeTrip } of spans) {
    if (item.type === 'stay' && !wholeTrip) continue;
    const day = first ? days[0]! : days.at(-1)!;
    if (item.dayId !== day.id) {
      placeItem(doc, item, day, undefined);
      item.order = orderKey(doc, day.id, slotByTime(doc, item), item.id);
    }
    if (wholeTrip) item.endDate = days.at(-1)!.date;
  }
}

/** Drops stored leg choices whose endpoints are no longer consecutive. */
export function pruneLegs(doc: TripDocument): string[] {
  const valid = allLegIds(doc);
  const dropped = Object.keys(doc.legs).filter((id) => !valid.has(id));
  for (const id of dropped) delete doc.legs[id];
  return dropped;
}

export function bookingReferences(doc: TripDocument): Set<string> {
  const refs = new Set<string>();
  for (const e of [...Object.values(doc.items), ...Object.values(doc.legs)]) {
    if (e.bookingId) refs.add(e.bookingId);
  }
  return refs;
}

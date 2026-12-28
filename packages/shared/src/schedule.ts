import { airportForCity } from './geography.js';
import { itemEnd, itemStart, MINUTE_MS } from './time.js';
import type { Booking, Day, Item, TransitLeg, TripDocument } from './trip.js';

export function byOrder(a: Item, b: Item): number {
  if (a.order !== b.order) return a.order < b.order ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}

/** Items of a day (or the parked list for null) in display order. */
export function itemsInDay(doc: TripDocument, dayId: string | null): Item[] {
  return Object.values(doc.items)
    .filter((i) => i.dayId === dayId)
    .sort(byOrder);
}

export function bookingOf(doc: TripDocument, item: Item | TransitLeg): Booking | null {
  return item.bookingId ? (doc.bookings[item.bookingId] ?? null) : null;
}

export function isBooked(booking: Booking | null): boolean {
  return booking !== null && booking.paymentStatus !== 'unbooked';
}

/** An item the agent may not touch without approval. */
export function isProtected(doc: TripDocument, item: Item): boolean {
  return item.locked || isBooked(bookingOf(doc, item));
}

/** The stay that covers the night starting on `date`. */
export function stayForNight(doc: TripDocument, date: string): Item | null {
  const stays = Object.values(doc.items).filter(
    (i) =>
      i.type === 'stay' &&
      i.dayId !== null &&
      i.startDate !== null &&
      i.startDate <= date &&
      (i.endDate !== null ? date < i.endDate : i.startDate === date),
  );
  return (
    stays.sort((a, b) =>
      a.startDate! < b.startDate! ? 1 : a.startDate! > b.startDate! ? -1 : byOrder(a, b),
    )[0] ?? null
  );
}

/** When you can leave an item. A stay is free again once you have checked in, not at check-out. */
export function leaveFrom(item: Item): number | null {
  if (item.type !== 'stay') return itemEnd(item);
  const start = itemStart(item);
  return start === null ? null : start + (item.durationMin ?? 0) * MINUTE_MS;
}

export function legId(fromItemId: string, toItemId: string): string {
  return `${fromItemId}--${toItemId}`;
}

export interface DerivedLeg {
  id: string;
  dayId: string;
  kind: 'stop' | 'from_stay' | 'to_stay';
  from: Item;
  to: Item;
  /** The stored choice for this pair, if any. */
  override: TransitLeg | null;
}

/** Every leg the schedule implies, including the ones from and back to the stay. */
export function deriveLegs(doc: TripDocument, day: Day): DerivedLeg[] {
  const all = itemsInDay(doc, day.id).filter((i) => i.type !== 'note');
  const flight = all.findLastIndex((i) => i.type === 'flight');
  // Nobody checks in tonight's room and then flies there, whatever the order says. The way from the
  // landing to that room is added below, and there is no road from it to the airport at home.
  const stops = all.filter((i, at) => at > flight || i.type !== 'stay' || i.startDate !== day.date);
  const first = stops[0];
  const last = stops.at(-1);
  if (!first || !last) return [];
  const legs: DerivedLeg[] = [];
  const add = (kind: DerivedLeg['kind'], from: Item, to: Item) => {
    const id = legId(from.id, to.id);
    legs.push({ id, dayId: day.id, kind, from, to, override: doc.legs[id] ?? null });
  };
  const index = doc.days.findIndex((d) => d.id === day.id);
  const airport = airportForCity(doc.brief.destinations.value[0]);
  const outbound = index === 0 && airport ? all.find((i) => i.type === 'flight') : undefined;
  const wayThere = outbound?.flight && outbound.flight.from !== airport ? outbound.id : null;
  const previous = doc.days[index - 1];
  const morning = previous ? stayForNight(doc, previous.date) : null;
  if (morning && morning.id !== first.id) add('from_stay', morning, first);
  for (let i = 1; i < stops.length; i++) {
    const [from, to] = [stops[i - 1]!, stops[i]!];
    // What stands before the flight there is at the destination, and no road leads to the airport at home.
    if (to.id === wayThere && (from.type === 'activity' || from.type === 'food')) continue;
    add('stop', from, to);
  }
  const tonight = stayForNight(doc, day.date);
  const overnightFlight =
    last.type === 'flight' && last.endDate !== null && last.endDate > day.date;
  if (tonight && tonight.id !== last.id && !overnightFlight) add('to_stay', last, tonight);
  return legs;
}

export function allLegIds(doc: TripDocument): Set<string> {
  return new Set(doc.days.flatMap((d) => deriveLegs(doc, d).map((l) => l.id)));
}

export function timedItems(doc: TripDocument, dayId: string): Item[] {
  return itemsInDay(doc, dayId)
    .filter((i) => i.type !== 'note' && itemStart(i) !== null)
    .sort((a, b) => itemStart(a)! - itemStart(b)! || byOrder(a, b));
}

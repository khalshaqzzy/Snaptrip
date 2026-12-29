import { bookingOf } from './schedule.js';
import { nightsOf } from './time.js';
import type { Item, Travelers, TripDocument } from './trip.js';

/**
 * Who is there on which day, and how many times a price for one is paid. Rooms, tickets, meals and
 * cars all follow from these two, so none of them counts people on its own.
 */

/** Everybody who is part of the trip, whether or not they are there on every day. */
export function countTravelers(doc: Pick<TripDocument, 'brief'>): number {
  const { adults, children, infants } = doc.brief.travelers.value;
  return adults + children + infants;
}

/** People of the group who are not there on this day. Without a day nobody is missing. */
const missingOn = (travelers: Travelers, day: number | null): number =>
  day === null
    ? 0
    : (travelers.partly ?? [])
        .filter((p) => day < p.fromDay || (p.toDay !== null && day > p.toDay))
        .reduce((sum, p) => sum + p.people, 0);

/** Counted from 1. null for a stop without a day. */
const dayNumber = (doc: TripDocument, dayId: string | null): number | null => {
  const index = doc.days.findIndex((d) => d.id === dayId);
  return index < 0 ? null : index + 1;
};

/** People in the car or at the table on a day. */
export const peopleOn = (doc: TripDocument, dayId: string | null): number =>
  Math.max(1, countTravelers(doc) - missingOn(doc.brief.travelers.value, dayNumber(doc, dayId)));

/** Those who need a bed and a ticket of their own. Infants share both. */
export const payersOn = (doc: TripDocument, dayId: string | null): number =>
  Math.max(1, peopleOn(doc, dayId) - doc.brief.travelers.value.infants);

/** Those who fly there and back together. Whoever joins later or leaves earlier has their own way. */
export function flyersOf(doc: Pick<TripDocument, 'brief' | 'days'>): Travelers {
  const { partly, ...all } = doc.brief.travelers.value;
  const last = doc.days.length;
  const own = (partly ?? [])
    .filter((p) => p.fromDay > 1 || (p.toDay !== null && p.toDay < last))
    .reduce((sum, p) => sum + p.people, 0);
  return { ...all, adults: Math.max(1, all.adults - own) };
}
export const countFlyers = (doc: Pick<TripDocument, 'brief' | 'days'>): number => {
  const { adults, children, infants } = flyersOf(doc);
  return adults + children + infants;
};

/** Two share a room. */
export const roomsFor = (people: number): number => Math.max(1, Math.ceil(people / 2));

/** Rooms for the fullest night of a stay when two share one, unless the stay has its own number. */
export function roomsOf(doc: TripDocument, stay: Item): number {
  const own = bookingOf(doc, stay)?.rooms;
  if (own) return own;
  const { startDate, endDate } = stay;
  const nights =
    startDate && endDate ? doc.days.filter((d) => d.date >= startDate && d.date < endDate) : [];
  const beds = nights.length
    ? Math.max(...nights.map((d) => payersOn(doc, d.id)))
    : payersOn(doc, null);
  return roomsFor(beds);
}

/** What a price is for: each person, or the group whatever its size. A stay is for rooms and nights. */
export type CountedPer = 'person' | 'group';

/** How many times the price of one is paid for this stop. */
export function unitsOf(doc: TripDocument, item: Item, per: CountedPer): number {
  if (item.type === 'stay') return Math.max(1, nightsOf(item)) * roomsOf(doc, item);
  return per === 'group' ? 1 : payersOn(doc, item.dayId);
}

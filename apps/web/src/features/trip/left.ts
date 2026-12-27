import { bookingOf, isBooked, itemsInDay, type Item, type TripDocument } from '@snaptrip/shared';
import type { ObjectName } from '../../ui/objects.js';
import { daysToFill } from './when.js';

/** Something only the traveler can settle, or has to ask for. */
export interface Task {
  id: string;
  /** What there is to do, and what stands there once it is done. */
  label: string;
  settled: string;
  object: ObjectName;
  done: boolean;
  /** Where it is done. */
  at: { kind: 'dates' } | { kind: 'book'; itemId: string } | { kind: 'fill'; dayId: string };
}

/**
 * What is left for the traveler, read from the trip itself, so it is right whoever did the work.
 * Settled dates and bookings stay on the list, which shows how far along the trip is.
 */
export function tasksOf(doc: TripDocument): Task[] {
  const tasks: Task[] = [];
  const items = doc.days.flatMap((d) => itemsInDay(doc, d.id));
  const open = (i: Item) => !isBooked(bookingOf(doc, i));
  const { value: dates, provenance } = doc.brief.dates;
  if (dates) {
    tasks.push({
      id: 'dates',
      label: 'Confirm the dates',
      settled: 'Dates set',
      object: 'notes',
      done: provenance !== 'assumed',
      at: { kind: 'dates' },
    });
  }
  for (const name of daysToFill(doc)) {
    const day = doc.days[Number(name.slice(4)) - 1];
    if (!day) continue;
    tasks.push({
      id: `fill:${day.id}`,
      label: `Plan ${name}`,
      settled: `${name} planned`,
      object: 'map',
      done: false,
      at: { kind: 'fill', dayId: day.id },
    });
  }
  const flights = items.filter((i) => i.type === 'flight');
  const flight = flights.find(open) ?? flights[0];
  if (flight) {
    const many = flights.length > 1;
    tasks.push({
      id: 'flights',
      label: many ? 'Book your flights' : 'Book your flight',
      settled: many ? 'Flights booked' : 'Flight booked',
      object: 'plane',
      done: !flights.some(open),
      at: { kind: 'book', itemId: flight.id },
    });
  }
  const stays = items.filter((i) => i.type === 'stay');
  for (const stay of stays) {
    const many = stays.length > 1;
    tasks.push({
      id: `stay:${stay.id}`,
      label: many ? `Book ${stay.label}` : 'Book your stay',
      settled: many ? `${stay.label} booked` : 'Stay booked',
      object: 'bed',
      done: !open(stay),
      at: { kind: 'book', itemId: stay.id },
    });
  }
  return tasks;
}

/** A day that is planned now is no longer a gap, but the traveler should see it settled. */
export function keepSettled(before: readonly Task[], now: readonly Task[]): Task[] {
  const here = new Set(now.map((t) => t.id));
  const filled = before
    .filter((t) => t.at.kind === 'fill' && !here.has(t.id))
    .map((t) => ({ ...t, done: true }));
  return [...filled, ...now];
}

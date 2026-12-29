import {
  fromInstant,
  itemEnd,
  itemsInDay,
  lateCheckIn,
  travelDay,
  type Item,
  type TripDocument,
} from '@snaptrip/shared';
import { dayMonth, nightsOf, plural, weekday, weekdayLong, zoneName } from '../../lib/format.js';

export const dayNumber = (doc: TripDocument, dayId: string | null) =>
  doc.days.findIndex((d) => d.id === dayId) + 1;

/** "08:30 – 10:30", with the date or zone when it is not the obvious one. */
export function timeText(item: Item, dayDate: string | null, doc?: TripDocument): string | null {
  if (item.type === 'stay') {
    const nights = nightsOf(item);
    const late = doc && lateCheckIn(doc, item);
    const from = late
      ? `Check-in after you land, ${weekday(late.arriveDate)} ${late.arriveTime}`
      : item.startTime
        ? `Check-in from ${item.startTime}`
        : null;
    return (
      [from, nights ? plural(nights, 'night').replace(' ', '\u00a0') : null]
        .filter(Boolean)
        .join(', ') || null
    );
  }
  // Without a day an hour says nothing.
  if (!item.startTime || item.dayId === null) return null;
  const end = itemEnd(item);
  const zones = item.startZone !== item.endZone && item.startDate;
  const start = zones
    ? `${item.startTime} ${zoneName(item.startZone, item.startDate!)}`
    : item.startTime;
  const off =
    item.startDate && dayDate && item.startDate !== dayDate ? `${dayMonth(item.startDate)}, ` : '';
  if (end === null) return off + start;
  const local = fromInstant(end, item.endZone);
  const next = item.startDate && local.date !== item.startDate ? ` ${weekday(local.date)}` : '';
  return `${off}${start} – ${local.time}${zones ? ` ${zoneName(item.endZone, local.date)}` : ''}${next}`;
}

/** Days with a bed or a flight and nothing to do, by name. A day that a flight takes is no such day. */
export const daysToFill = (doc: TripDocument): string[] =>
  doc.days.flatMap((d, i) => {
    const items = itemsInDay(doc, d.id).filter((x) => x.type !== 'stay');
    const idle = items.every((x) => x.type === 'flight');
    return idle && !travelDay(doc, i) ? [`Day ${i + 1}`] : [];
  });

/** What a flight that takes the whole day does, before “, so this day stays free”. */
export function whyFlying(flight: Item, arriving: boolean): string {
  if (!arriving) return `Your flight home leaves at ${flight.startTime}`;
  const next = flight.endDate !== flight.startDate && flight.endDate;
  return `You land ${next ? `on ${weekdayLong(next)} ` : ''}at ${flight.endTime}`;
}

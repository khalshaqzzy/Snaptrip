import {
  fromInstant,
  itemEnd,
  itemsInDay,
  lateLanding,
  type Item,
  type TripDocument,
} from '@snaptrip/shared';
import { dayMonth, nightsOf, plural, weekday, zoneName } from '../../lib/format.js';

export const dayNumber = (doc: TripDocument, dayId: string | null) =>
  doc.days.findIndex((d) => d.id === dayId) + 1;

/** "08:30 – 10:30", with the date or zone when it is not the obvious one. */
export function timeText(item: Item, dayDate: string | null): string | null {
  if (item.type === 'stay') {
    const nights = nightsOf(item);
    const from = item.startTime ? `Check-in ${item.startTime}` : null;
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

/** Days with a bed or a flight and nothing to do, by name. An evening landing is no such day. */
export const daysToFill = (doc: TripDocument): string[] =>
  doc.days.flatMap((d, i) => {
    const items = itemsInDay(doc, d.id).filter((x) => x.type !== 'note' && x.type !== 'stay');
    const idle = items.every((x) => x.type === 'flight');
    return idle && !(i === 0 && items.some((x) => lateLanding(x))) ? [`Day ${i + 1}`] : [];
  });

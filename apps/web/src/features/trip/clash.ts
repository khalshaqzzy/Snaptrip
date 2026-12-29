import { itemsInDay, type Conflict, type TripDocument } from '@snaptrip/shared';
import { dateSpan, minutes, priceText } from '../../lib/format.js';

/** One thing that was changed in two places at once. */
export interface ClashView {
  name: string | null;
  removed: boolean;
  /** What each side made of it, where that can be said in a few words. */
  values: { mine: string; other: string } | null;
}

/**
 * Puts a clash into words. `other` is the trip as it is saved, `mine` the same trip with the change
 * that waits.
 */
export function clashView(
  other: TripDocument,
  mine: TripDocument,
  conflicts: readonly Conflict[],
): ClashView {
  const first = conflicts[0];
  if (!first) return { name: null, removed: false, values: null };
  const grave = other.tombstones[first.id]?.value;
  const name =
    other.items[first.id]?.label ??
    other.bookings[first.id]?.title ??
    (grave && 'label' in grave ? grave.label : null);
  if (first.current === null) return { name, removed: true, values: null };
  for (const conflict of conflicts) {
    const values = { mine: wordsFor(mine, conflict), other: wordsFor(other, conflict) };
    if (values.mine !== null && values.other !== null && values.mine !== values.other) {
      return { name, removed: false, values: values as { mine: string; other: string } };
    }
  }
  return { name, removed: false, values: null };
}

function wordsFor(doc: TripDocument, { entity, id, group }: Conflict): string | null {
  if (entity === 'booking') {
    const booking = doc.bookings[id];
    return booking && group === 'money' && booking.amountIdr !== null
      ? priceText(booking.amountIdr)
      : null;
  }
  if (entity === 'brief') {
    const { title, dates } = doc.brief;
    if (id === 'title') return title.value;
    if (id === 'dates') return dates.value && dateSpan(dates.value.startDate, dates.value.endDate);
    return null;
  }
  const item = entity === 'item' ? doc.items[id] : undefined;
  if (!item) return null;
  switch (group) {
    case 'text':
      return item.notes ? `${item.label}, with the note “${item.notes}”` : item.label;
    case 'time': {
      const length = item.durationMin ? `for ${minutes(item.durationMin)}` : null;
      return [item.startTime ?? 'no time', item.type === 'stay' ? null : length]
        .filter(Boolean)
        .join(', ');
    }
    case 'position': {
      const day = doc.days.findIndex((d) => d.id === item.dayId) + 1;
      const place = itemsInDay(doc, item.dayId).findIndex((i) => i.id === id) + 1;
      return day ? `Day ${day}, stop ${place}` : 'Ideas';
    }
    default:
      return null;
  }
}

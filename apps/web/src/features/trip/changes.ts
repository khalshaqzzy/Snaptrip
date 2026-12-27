import { bookingOf, type StoredReceipt, type TripDocument } from '@snaptrip/shared';
import { formatIdr, plural } from '../../lib/format.js';
import { dayNumber, timeText } from './when.js';

type Row = StoredReceipt['changes'][number];

/**
 * Changes worth reading, stops first. A stop and its new price are one change, days follow from the
 * dates, and everything about the trip itself fits in one line.
 */
export function tellingChanges(receipt: StoredReceipt): Row[] {
  const items = receipt.changes.filter((c) => c.entity === 'item');
  const named = new Set(items.map((c) => c.label));
  const newStops = items.some((c) => c.action === 'added');
  const others = receipt.changes.filter(
    (c) =>
      (c.entity === 'leg' && c.action !== 'removed') ||
      (c.entity === 'booking' && !named.has(c.label) && !(newStops && c.action === 'added')),
  );
  const brief = receipt.changes.filter((c) => c.entity === 'brief');
  const about = brief.length > 1 ? brief.filter((c) => c.id !== 'title') : brief;
  const label = about.map((c, i) => (i ? c.label.toLowerCase() : c.label)).join(', ');
  return [...items, ...others, ...(about[0] ? [{ ...about[0], label }] : [])];
}

export const ACTION: Record<Row['action'], string> = {
  added: 'Added',
  removed: 'Removed',
  moved: 'Moved',
  parked: 'Not scheduled',
  changed: 'Changed',
};

/** "8 added, 2 moved" */
export function countText(all: readonly Row[]): string {
  const stops = all.filter((r) => r.entity === 'item');
  const rows = stops.length ? stops : all;
  const count = (action: Row['action']) => rows.filter((r) => r.action === action).length;
  const said = (['added', 'moved', 'changed', 'removed', 'parked'] as const)
    .filter((a) => count(a) > 0)
    .map((a) => `${count(a)} ${a === 'parked' ? 'without a day' : a}`);
  return said.join(', ') || plural(rows.length, 'change');
}

/** What exactly differs, as "09:00 to 15:00". */
export function difference(before: TripDocument, after: TripDocument, row: Row): string {
  if (row.entity === 'booking') {
    const price = (doc: TripDocument) => {
      const amount = doc.bookings[row.id]?.amountIdr;
      return amount == null ? 'no price' : formatIdr(amount);
    };
    return price(before) === price(after)
      ? ACTION[row.action]
      : `${price(before)} to ${price(after)}`;
  }
  const [a, b] = [before.items[row.id], after.items[row.id]];
  if (row.entity !== 'item' || !a || !b) return ACTION[row.action];
  const said: string[] = [];
  if (a.label !== b.label) said.push(`becomes ${b.label}`);
  if (a.dayId !== b.dayId) {
    const day = (doc: TripDocument, id: string | null) =>
      id ? `Day ${dayNumber(doc, id)}` : 'no day';
    said.push(`${day(before, a.dayId)} to ${day(after, b.dayId)}`);
  }
  const [was, is] = [timeText(a, null), timeText(b, null)];
  if (was !== is) said.push(`${was ?? 'no time'} to ${is ?? 'no time'}`);
  const [old, now] = [bookingOf(before, a)?.amountIdr, bookingOf(after, b)?.amountIdr];
  if (old !== now)
    said.push(
      `${old == null ? 'no price' : formatIdr(old)} to ${now == null ? 'no price' : formatIdr(now)}`,
    );
  return said.join(', ') || ACTION[row.action];
}

import {
  diagnoseTrip,
  itemsInDay,
  moveOps,
  previewOps,
  removeOps,
  slotInDay,
  type Item,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { newId } from '../../lib/data/client.js';
import { leadMove } from '../../ui/flip.js';
import { followInto } from '../../ui/motion.js';
import { toast } from '../../ui/toast.js';
import { setDesk, useTrip, type Trip } from './context.js';
import { undoLast } from './edits.js';
import { dayNumber } from './when.js';

/** The flight that brings the traveler to the trip. Nothing there happens before it lands. */
function arrivalOn(doc: TripDocument, dayId: string | null, moving: string): Item | null {
  if (!dayId || doc.days[0]?.id !== dayId) return null;
  const [first] = itemsInDay(doc, dayId).filter((i) => i.type !== 'note' && i.id !== moving);
  return first?.type === 'flight' && first.endTime ? first : null;
}

const focusStop = (id: string | undefined) =>
  requestAnimationFrame(() => {
    const row = id && document.querySelector<HTMLElement>(`#stop-${CSS.escape(id)} [data-toggle]`);
    (row || document.querySelector<HTMLElement>('[data-add-stop]'))?.focus({ preventScroll: true });
  });
/** The stop the keyboard goes on with when this one leaves the day. */
function neighbourOf(doc: TripDocument, item: Item): string | undefined {
  const row = itemsInDay(doc, item.dayId);
  const at = row.findIndex((i) => i.id === item.id);
  return (row[at + 1] ?? row[at - 1])?.id;
}

/** Takes a stop out, says so, and offers it back. */
export function removeStop({ id, doc, live, edit }: Trip, item: Item): void {
  const next = neighbourOf(doc, item);
  // A return fare is one price for both ways.
  const other =
    item.type === 'flight' && item.bookingId && doc.bookings[item.bookingId]?.amountIdr
      ? Object.values(doc.items).find((i) => i.id !== item.id && i.bookingId === item.bookingId)
      : undefined;
  if (!edit(removeOps(doc, item.id, live.now), `Deleted ${item.label}`)) return;
  focusStop(next);
  const takeBack = undoLast(id);
  toast({
    message: other
      ? `Deleted ${item.label}. ${other.label} keeps the price of both flights`
      : `Deleted ${item.label}`,
    key: 'trip',
    action: { label: 'Undo', run: () => void takeBack().then(() => focusStop(item.id)) },
  });
}

/** The same stop once more, at the first time that fits after it. */
export function copyStop({ id, doc, live, edit }: Trip, item: Item): void {
  const { id: _id, stamps: _s, order: _o, dayId, bookingId: _b, locked: _l, ...copy } = item;
  const itemId = newId('item');
  const options = { actor: 'user' as const, baseVersion: doc.version, now: live.now };
  const known = new Set(diagnoseTrip(doc, live).map((d) => d.id));
  /** The copy after that stop, or null when something else would have to give way for it. */
  const after = (afterItemId: string): TripOp[] | null => {
    const add: TripOp = { type: 'add_item', itemId, dayId, afterItemId, item: copy };
    const added = previewOps(doc, [add], options, live);
    if (added.status !== 'ok') return null;
    const move = { type: 'move_item' as const, itemId, dayId, afterItemId };
    const ops = [add, ...moveOps(added.doc, live, move).filter((op) => op.type !== 'move_item')];
    if (ops.some((op) => op.type === 'update_item' && op.itemId !== itemId)) return null;
    const result = previewOps(doc, ops, options, live);
    if (result.status !== 'ok') return null;
    const clash = diagnoseTrip(result.doc, live).some(
      (d) => d.severity === 'error' && !known.has(d.id),
    );
    return clash ? null : ops;
  };
  const day = itemsInDay(doc, dayId);
  const later = dayId ? day.slice(day.findIndex((i) => i.id === item.id)) : [];
  const fitting = later.map((i) => after(i.id)).find((ops) => ops !== null);
  const ops: TripOp[] = fitting ?? [{ type: 'add_item', itemId, dayId: null, item: copy }];
  if (!edit(ops, `Copy of ${item.label}`)) return;
  const placed = ops.find((op) => op.type === 'update_item' && op.itemId === itemId);
  const at = placed?.type === 'update_item' ? placed.patch.startTime : null;
  focusStop(itemId);
  const takeBack = undoLast(id);
  toast({
    message: fitting
      ? at
        ? `Copy added at ${at}`
        : 'Copy added'
      : dayId
        ? `Day ${dayNumber(doc, dayId)} has no time for a copy, so it is in Ideas`
        : 'Copy added to Ideas',
    key: 'trip',
    action: { label: 'Undo', run: () => void takeBack() },
  });
}

/** Moves a stop, gives it a time that fits, and says so. */
export function moveStop(
  trip: Trip,
  item: Item,
  dayId: string | null,
  afterItemId: string | null | undefined,
): void {
  const { doc, live, edit } = trip;
  const arrival = item.type === 'flight' ? null : arrivalOn(doc, dayId, item.id);
  const before = arrival && afterItemId ? itemsInDay(doc, dayId).map((i) => i.id) : [];
  const early =
    arrival !== null &&
    (afterItemId === null ||
      (afterItemId !== undefined && before.indexOf(afterItemId) < before.indexOf(arrival.id)));
  if (early) afterItemId = arrival.id;
  const lands = early ? `Your flight lands at ${arrival.endTime}` : null;
  const ops = moveOps(doc, live, {
    type: 'move_item',
    itemId: item.id,
    dayId,
    ...(afterItemId !== undefined && { afterItemId }),
  });
  const after = previewOps(
    doc,
    ops,
    { actor: 'user', baseVersion: doc.version, now: live.now },
    live,
  );
  leadMove(item.id);
  if (!edit(ops, `Moved ${item.label}`)) return;
  // Said at once, because the stop may now be on a day that is not on screen.
  const known = new Set(diagnoseTrip(doc, live).map((d) => d.id));
  const clashes =
    after.status === 'ok'
      ? diagnoseTrip(after.doc, live).filter(
          (d) => d.severity === 'error' && (!known.has(d.id) || d.itemIds.includes(item.id)),
        )
      : [];
  const clash = clashes[0];
  const day = dayNumber(doc, dayId);
  const where = day ? `is on Day ${day}` : 'is in Ideas now';
  const retimed = ops.find((op) => op.type === 'update_item' && op.itemId === item.id);
  const time = retimed?.type === 'update_item' ? retimed.patch.startTime : null;
  const at = time ?? (dayId === item.dayId ? null : item.startTime);
  // Stops that made room are named too, so nothing changes in silence.
  const others = ops.flatMap((op) =>
    op.type === 'update_item' && op.itemId !== item.id && op.patch.startTime
      ? [{ time: op.patch.startTime }]
      : [],
  );
  const also =
    others.length === 1
      ? `, next at ${others[0]!.time}`
      : others.length
        ? `, ${others.length} more later`
        : '';
  const takeBack = undoLast(trip.id);
  toast({
    ...((clash || lands) && { tone: 'info' as const }),
    message: clash
      ? `Moved. ${clash.message}${clashes.length > 1 ? `, and ${clashes.length - 1} more to fix` : ''}`
      : lands
        ? `${lands}, so this ${at ? `starts at ${at}` : 'comes after it'}${also}`
        : dayId === item.dayId
          ? // The stop is on screen, so its name would only make the message cover more of the day.
            `Moved${time ? ` to ${time}` : ''}${also}`
          : `${item.label} ${where}${day && at ? ` at ${at}` : ''}${also}`,
    key: 'trip',
    action: { label: 'Undo', run: () => void takeBack() },
  });
}

/** Every way to move a stop without dragging. */
export function useMove(item: Item) {
  const trip = useTrip();
  const { doc } = trip;
  const siblings = itemsInDay(doc, item.dayId);
  const at = siblings.findIndex((i) => i.id === item.id);
  const day = doc.days.findIndex((d) => d.id === item.dayId);
  const keepFocus = () =>
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(`#stop-${CSS.escape(item.id)} [data-toggle]`)
        ?.focus({ preventScroll: false }),
    );
  /** The message stands at the foot of the screen, and the stop and what is said about it above it. */
  const keepInView = () => {
    keepFocus();
    followInto(`stop-${item.id}`);
  };
  const toDay = (dayId: string | null) => {
    moveStop(trip, item, dayId, dayId === null ? undefined : slotInDay(doc, item.id, dayId));
    if (dayId !== item.dayId) focusStop(neighbourOf(doc, item));
  };
  const across = (delta: number) => {
    const target = doc.days[day + delta];
    if (day < 0 || !target) return undefined;
    return () => {
      toDay(target.id);
      setDesk({ day: day + delta + 1 });
      keepFocus();
    };
  };
  return {
    up:
      at > 0 &&
      !(item.type !== 'flight' && siblings[at - 1] === arrivalOn(doc, item.dayId, item.id))
        ? () => {
            moveStop(trip, item, item.dayId, siblings[at - 2]?.id ?? null);
            keepInView();
          }
        : undefined,
    down:
      at >= 0 && at < siblings.length - 1
        ? () => {
            moveStop(trip, item, item.dayId, siblings[at + 1]!.id);
            keepInView();
          }
        : undefined,
    previousDay: across(-1),
    nextDay: across(1),
    toDay,
  };
}

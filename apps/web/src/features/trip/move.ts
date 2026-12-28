import {
  diagnoseTrip,
  itemsInDay,
  moveOps,
  previewOps,
  slotInDay,
  type Item,
} from '@snaptrip/shared';
import { leadMove } from '../../ui/flip.js';
import { followInto } from '../../ui/motion.js';
import { toast } from '../../ui/toast.js';
import { setDesk, useTrip, type Trip } from './context.js';
import { undo } from './edits.js';
import { dayNumber } from './when.js';

/** Moves a stop, gives it a time that fits, and says so. */
export function moveStop(
  trip: Trip,
  item: Item,
  dayId: string | null,
  afterItemId: string | null | undefined,
): void {
  const { doc, live, edit } = trip;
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
  const before = new Set(diagnoseTrip(doc, live).map((d) => d.id));
  const clashes =
    after.status === 'ok'
      ? diagnoseTrip(after.doc, live).filter(
          (d) => d.severity === 'error' && (!before.has(d.id) || d.itemIds.includes(item.id)),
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
  toast({
    ...(clash && { tone: 'info' as const }),
    message: clash
      ? `Moved. ${clash.message}${clashes.length > 1 ? `, and ${clashes.length - 1} more to fix` : ''}`
      : dayId === item.dayId
        ? // The stop is on screen, so its name would only make the message cover more of the day.
          `Moved${time ? ` to ${time}` : ''}${also}`
        : `${item.label} ${where}${day && at ? ` at ${at}` : ''}${also}`,
    key: 'trip',
    action: { label: 'Undo', run: () => void undo(trip.id) },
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
  const toDay = (dayId: string | null) =>
    moveStop(trip, item, dayId, dayId === null ? undefined : slotInDay(doc, item.id, dayId));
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
      at > 0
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

import type { Item, TripDocument } from '@snaptrip/shared';
import { cx, dayClass } from '../../ui/cx.js';
import { dayNumber } from './when.js';

/** The day of a stop, small enough for a list. */
export function DayDot({ doc, item }: { doc: TripDocument; item: Item }) {
  const n = dayNumber(doc, item.dayId);
  return (
    <span
      title={n ? `Day ${n}` : 'Ideas, without a day'}
      className={cx(
        dayClass(n),
        'grid size-5 shrink-0 place-items-center rounded-xs bg-tint text-2xs font-semibold text-deep',
      )}
    >
      <span className="sr-only">Day </span>
      {n || '?'}
    </span>
  );
}

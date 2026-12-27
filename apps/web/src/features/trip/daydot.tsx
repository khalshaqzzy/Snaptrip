import type { TripDocument } from '@snaptrip/shared';
import { cx, dayClass } from '../../ui/cx.js';
import { dayNumber } from './when.js';

/** The day of a stop, small enough for a list. */
export function DayDot({ doc, dayId }: { doc: TripDocument; dayId: string | null }) {
  const n = dayNumber(doc, dayId);
  return (
    <span
      title={n ? `Day ${n}` : 'Ideas, without a day'}
      className={cx(
        dayClass(n),
        'grid h-5 min-w-5 shrink-0 place-items-center rounded-xs bg-tint text-2xs font-semibold text-deep',
        !n && 'px-1.5',
      )}
    >
      {n > 0 && <span className="sr-only">Day </span>}
      {n || 'Ideas'}
    </span>
  );
}

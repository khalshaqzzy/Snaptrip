import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { addDays, dayOfMonth, weekdayLong } from '../lib/format.js';
import { IconButton } from './button.js';
import { cx, dayClass } from './cx.js';

const MONTH_YEAR = new Intl.DateTimeFormat('en-GB', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const firstOf = (date: string) => `${date.slice(0, 7)}-01`;
const shiftMonth = (date: string, by: number) => {
  const [year, month] = date.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 + by, 1)).toISOString().slice(0, 10);
};
/** Monday is 0. */
const column = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;

/** Chooses the first day of a trip. The days that follow light up in the colours they will have. */
export function TripCalendar({
  start,
  days,
  min,
  near = null,
  onPick,
}: {
  start: string | null;
  /** Where to open when no day is chosen yet. */
  near?: string | null;
  days: number;
  min: string;
  onPick: (date: string) => void;
}) {
  // The last days of a month are hardly a choice, so then it opens on the next one.
  const next = shiftMonth(min, 1);
  const opening =
    start ?? (near && near > min ? near : null) ?? (addDays(min, 7) > next ? next : min);
  const [focused, setFocused] = useState(opening);
  const [month, setMonth] = useState(firstOf(opening));
  const [pointed, setPointed] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  // Opens on its day, so the arrow keys work at once.
  const moved = useRef(true);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current
      ?.querySelector<HTMLElement>(`[data-date="${focused}"]`)
      ?.focus({ preventScroll: true });
  }, [focused]);

  const go = (date: string) => {
    const next = date < min ? min : date;
    moved.current = true;
    setFocused(next);
    setMonth(firstOf(next));
  };
  const turn = (by: number) => {
    const next = shiftMonth(month, by);
    setMonth(next);
    setFocused(next < min ? min : next);
  };
  const lead = column(month);
  const length = Number(dayOfMonth(addDays(shiftMonth(month, 1), -1)));
  const cells = Array.from({ length }, (_, i) => addDays(month, i));
  const until = (from: string) => addDays(from, days - 1);
  return (
    <div onPointerLeave={() => setPointed(null)}>
      <div className="flex items-center justify-between pb-1.5 pl-2">
        <p aria-live="polite" className="font-semibold">
          {MONTH_YEAR.format(new Date(`${month}T00:00:00Z`))}
        </p>
        <span className="flex">
          <IconButton
            size="sm"
            label="Previous month"
            disabled={month <= firstOf(min)}
            onClick={() => turn(-1)}
          >
            <CaretLeftIcon weight="bold" className="size-4" />
          </IconButton>
          <IconButton size="sm" label="Next month" onClick={() => turn(1)}>
            <CaretRightIcon weight="bold" className="size-4" />
          </IconButton>
        </span>
      </div>
      <div aria-hidden className="grid grid-cols-7 text-center text-2xs font-medium text-slate">
        {WEEK.map((d) => (
          <span key={d} className="py-1">
            {d}
          </span>
        ))}
      </div>
      <div
        ref={grid}
        role="group"
        aria-label="First day of the trip"
        className="grid grid-cols-7 gap-y-0.5"
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
          const page = { PageUp: -1, PageDown: 1 }[e.key];
          if (step) go(addDays(focused, step));
          else if (page) go(shiftMonth(focused, page));
          else return;
          e.preventDefault();
        }}
      >
        {cells.map((date, i) => {
          const number =
            start && date >= start && date <= until(start)
              ? Math.round((Date.parse(date) - Date.parse(start)) / 864e5) + 1
              : 0;
          const near = pointed !== null && date >= pointed && date <= until(pointed);
          const past = date < min;
          return (
            <button
              key={date}
              type="button"
              data-date={date}
              disabled={past}
              tabIndex={date === focused ? 0 : -1}
              aria-pressed={date === start}
              aria-label={`${weekdayLong(date)} ${dayOfMonth(date)} ${MONTH_YEAR.format(new Date(`${date}T00:00:00Z`))}${number ? `, day ${number} of your trip` : ''}`}
              style={i === 0 ? { gridColumnStart: lead + 1 } : undefined}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setPointed(past ? null : date)}
              onClick={() => {
                setFocused(date);
                onPick(date);
              }}
              className={cx(
                'relative isolate grid h-9 place-items-center text-sm font-medium transition-colors duration-120 focus-visible:z-1 focus-visible:-outline-offset-2 pointer-coarse:h-10.5',
                past && 'text-edge/60',
                number > 0 ? cx(dayClass(number), 'font-semibold text-deep') : 'rounded-md',
                !past && !number && near && 'text-ink',
              )}
            >
              <span
                aria-hidden
                className={cx(
                  'absolute inset-x-px inset-y-0 -z-1 rounded-md transition-colors duration-120',
                  number > 0 ? 'bg-tint' : near && !past ? 'bg-well' : !past && 'hover:bg-well',
                )}
              />
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

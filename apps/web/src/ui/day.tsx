import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { cx, dayClass } from './cx.js';
import { Obj, ObjTile, type ObjectName } from './objects.js';

/** The number of a stop. The same number and colour mark it on the map. */
export function StopNumber({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        'grid size-4.5 place-items-center rounded-full bg-deep text-2xs font-semibold text-white',
        className,
      )}
    >
      {children}
    </span>
  );
}

/** The shape of a trip in one line: a segment per day in its colour, as wide as the day is full. */
export function TripBar({ stops, className }: { stops: readonly number[]; className?: string }) {
  const total = stops.reduce((a, b) => a + b, 0);
  return (
    <span
      role="img"
      aria-label={`${stops.length} ${stops.length === 1 ? 'day' : 'days'}, ${total} ${total === 1 ? 'stop' : 'stops'}`}
      className={cx('flex h-1.5', stops.length > 7 ? 'gap-px' : 'gap-0.5', className)}
    >
      {stops.map((count, i) => (
        <span
          key={i}
          className={cx(
            dayClass(i + 1),
            stops.length > 7 ? 'min-w-1' : 'min-w-1.5',
            'rounded-full bg-[color-mix(in_oklab,var(--day-tint),var(--day-line)_38%)]',
          )}
          style={{ flex: `${Math.max(1, count)} 1 0` }}
        />
      ))}
    </span>
  );
}

/** Days as equal blocks; dots under the number say how full each one is. */
export function DayBlocks({ stops, className }: { stops: readonly number[]; className?: string }) {
  const total = stops.reduce((a, b) => a + b, 0);
  return (
    <span
      role="img"
      aria-label={`${stops.length} ${stops.length === 1 ? 'day' : 'days'}, ${total} ${total === 1 ? 'stop' : 'stops'}`}
      className={cx('flex gap-0.5', className)}
    >
      {stops.map((count, i) => (
        <span
          key={i}
          className={cx(
            dayClass(i + 1),
            'flex h-7 max-w-14 min-w-5 flex-1 flex-col items-center justify-center rounded-xs bg-tint text-xs leading-3.5 font-semibold text-deep',
          )}
        >
          {i + 1}
          <span className="flex h-0.75 gap-0.5">
            {Array.from({ length: Math.min(5, count) }, (_, dot) => (
              <span key={dot} className="size-0.75 rounded-full bg-deep/70" />
            ))}
          </span>
        </span>
      ))}
    </span>
  );
}

export interface StripDay {
  number: number;
  /** Short weekday. Without dates it is null and `date` says "Day 2". */
  weekday: string | null;
  date: string;
  stops: number;
  /** Something on this day needs a look. */
  alert?: 'warn' | 'stop' | null;
  /** Being filled right now. */
  busy?: boolean;
}

/** Picks a day. Sits on the day's own panel, so the panel colour confirms the choice. */
export function DayStrip({
  days,
  value,
  target = null,
  onChange,
  className,
}: {
  days: readonly StripDay[];
  value: number;
  /** Day a dragged stop would land on. */
  target?: number | null;
  onChange: (number: number) => void;
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const on = root.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!on || !thumb.current) return;
      thumb.current.style.width = `${on.offsetWidth}px`;
      thumb.current.style.transform = `translateX(${on.offsetLeft}px)`;
      const strip = root.current!;
      const hidden =
        on.offsetLeft < strip.scrollLeft ||
        on.offsetLeft + on.offsetWidth > strip.scrollLeft + strip.clientWidth;
      if (hidden) strip.scrollLeft = on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2;
    };
    place();
    const observer = new ResizeObserver(place);
    if (root.current) observer.observe(root.current);
    return () => observer.disconnect();
  }, [value, days.length]);
  // Dots only help when some days are fuller than others.
  const uneven = days.some((d) => d.number > 0 && d.stops !== days[0]!.stops);
  return (
    <div className={cx('-mx-1', className)}>
      <div
        ref={root}
        role="group"
        aria-label="Days"
        className={cx(
          'rail relative isolate flex gap-1 overflow-x-auto p-1',
          // Ten days still fit side by side in the plan on a large screen.
          days.length > 7 && days.length <= 11 && 'lg:gap-0.5 lg:*:min-w-0!',
        )}
      >
        <span
          ref={thumb}
          aria-hidden
          className="absolute inset-y-1 left-0 -z-10 rounded-md bg-deep transition-[transform,width] duration-260 ease-settle"
        />
        {days.map((d) => {
          const on = d.number === value;
          return (
            <button
              key={d.number}
              type="button"
              data-day={d.number}
              aria-pressed={on}
              onClick={() => onChange(d.number)}
              className={cx(
                'relative flex min-h-9.5 min-w-14 flex-1 flex-col items-center justify-center rounded-md py-1.5 transition-colors pointer-coarse:min-h-11 duration-200 ease-settle',
                on ? 'text-white' : 'bg-white/45 text-deep hover:bg-white/75',
                target === d.number && 'bg-white! ring-2 ring-deep',
                d.busy && !on && 'animate-breathe',
              )}
            >
              {(!d.number || d.weekday) && (
                <span className="sr-only">{d.number ? `Day ${d.number}, ` : 'Ideas, '}</span>
              )}
              {d.weekday && (
                <span className={cx('text-2xs font-medium', !on && 'opacity-80')}>
                  {d.weekday}{' '}
                </span>
              )}
              <span
                className={cx(
                  'leading-4.5 font-semibold whitespace-nowrap',
                  d.weekday ? 'text-base' : 'text-sm',
                )}
              >
                {d.date}
              </span>
              {d.number > 0 && (
                <span className="sr-only">
                  , {d.stops} {d.stops === 1 ? 'stop' : 'stops'}
                  {d.alert && ', something to check'}
                </span>
              )}
              {d.alert && (
                <span
                  aria-hidden
                  className={cx(
                    'absolute top-1 right-1 size-1.75 rounded-full ring-2',
                    days.length > 7 && 'lg:top-0.5 lg:right-0.5',
                    on ? 'ring-deep' : 'ring-tint',
                    d.alert === 'stop' ? 'bg-stop' : 'bg-warn-mark',
                  )}
                />
              )}
              {uneven && (
                <span aria-hidden className="mt-1 flex h-1 gap-0.75">
                  {Array.from({ length: Math.min(5, d.stops) }, (_, i) => (
                    <span
                      key={i}
                      className={cx('size-1 rounded-full bg-current', !on && 'opacity-80')}
                    />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface Fact {
  label: string;
  value: ReactNode;
}

/** Figures that decide something, separated by hairlines. */
export function Facts({ facts, className }: { facts: readonly Fact[]; className?: string }) {
  return (
    <dl className={cx('flex divide-x divide-current/15', className)}>
      {facts.map((f) => (
        <div key={f.label} className="flex min-w-0 flex-col-reverse px-3.5 first:pl-0 last:pr-0">
          <dt className="truncate text-xs opacity-80">{f.label}</dt>
          <dd className="text-base font-semibold whitespace-nowrap">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The coloured top of a day: what it is, and the facts that decide if it is a good day. */
export function DayHeader({
  number,
  title,
  subtitle,
  facts = [],
  object,
  actions,
  children,
  className,
  as: Heading = 'h2',
}: {
  number: number | null;
  title: ReactNode;
  subtitle?: ReactNode;
  facts?: readonly Fact[];
  object?: ObjectName | undefined;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
  as?: 'h1' | 'h2' | 'h3';
}) {
  return (
    <div className={cx(dayClass(number), 'tinted rounded-xl p-3.5 text-deep md:p-4', className)}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {subtitle && <p className="text-sm font-medium">{subtitle}</p>}
          <Heading className="display text-2xl">{title}</Heading>
        </div>
        {actions && <div className="flex shrink-0 gap-1.5">{actions}</div>}
        {object && <Obj name={object} className="-my-1 size-13 shrink-0 max-sm:hidden" />}
      </div>
      {facts.length > 0 && <Facts facts={facts} className="mt-3" />}
      {children}
    </div>
  );
}

/** One stop: a thing, a name, a time and a price. */
export function StopRow({
  number,
  object,
  title,
  time,
  note,
  end,
  className,
  children,
}: {
  number?: number | string | undefined;
  object: ObjectName;
  title: ReactNode;
  time?: ReactNode;
  note?: ReactNode;
  end?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cx('rounded-lg bg-paper p-2', className)}>
      <div className="flex items-center gap-3">
        <span className="relative shrink-0">
          <ObjTile name={object} className="size-10 rounded-md" />
          {number !== undefined && (
            <StopNumber className="absolute -top-1 -left-1 ring-2 ring-paper">{number}</StopNumber>
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="leading-snug font-semibold">{title}</div>
          {(time || note) && (
            <div className="flex flex-wrap gap-x-2 text-sm text-slate">
              {time && <span className="whitespace-nowrap">{time}</span>}
              {note && <span className="min-w-0">{note}</span>}
            </div>
          )}
        </div>
        {end && <div className="shrink-0 pr-1.5 text-right text-sm">{end}</div>}
      </div>
      {children}
    </div>
  );
}

/** The ride between two stops, on the line that joins their tiles. */
export function RideRow({
  object,
  children,
  className,
}: {
  object: ObjectName;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('flex min-h-9 items-center gap-3 pl-2 text-sm', className)}>
      <span className="relative flex w-10 shrink-0 items-center justify-center self-stretch">
        <span aria-hidden className="absolute -inset-y-2 w-0.5 bg-line/35" />
        <span className="relative grid size-6 place-items-center rounded-full bg-paper shadow-card">
          <Obj name={object} className="size-4.5" />
        </span>
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5 py-1">
        {children}
      </div>
    </div>
  );
}

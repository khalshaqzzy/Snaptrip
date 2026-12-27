import type { ReactNode } from 'react';
import { cx, dayClass } from './cx.js';
import { Obj, ObjTile, type ObjectName } from './objects.js';

/** The number of a stop. The same number and colour mark it on the map. */
export function StopNumber({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        'grid size-6 place-items-center rounded-full bg-deep text-xs font-bold text-white',
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Each day of a trip as one numbered block, as wide as the day is full. */
export function DayBlocks({ stops, className }: { stops: readonly number[]; className?: string }) {
  const total = stops.reduce((a, b) => a + b, 0);
  return (
    <span
      role="img"
      aria-label={`${stops.length} ${stops.length === 1 ? 'day' : 'days'}, ${total} ${total === 1 ? 'stop' : 'stops'}`}
      className={cx('flex gap-1', className)}
    >
      {stops.map((count, i) => (
        <span
          key={i}
          className={cx(
            dayClass(i + 1),
            'flex h-9 min-w-6 items-center justify-center rounded-sm bg-tint text-sm font-bold text-deep',
          )}
          style={{ flex: `${Math.max(1, count)} 1 0` }}
        >
          {i + 1}
        </span>
      ))}
    </span>
  );
}

/** The coloured top of a day: what it is, and the facts that decide if it is a good day. */
export function DayHeader({
  number,
  title,
  subtitle,
  facts = [],
  objects = [],
  actions,
  children,
  as: Heading = 'h2',
}: {
  number: number | null;
  title: ReactNode;
  subtitle?: ReactNode;
  facts?: readonly { label: string; value: ReactNode }[];
  objects?: readonly ObjectName[];
  actions?: ReactNode;
  children?: ReactNode;
  as?: 'h1' | 'h2' | 'h3';
}) {
  return (
    <div className={cx(dayClass(number), 'relative rounded-xl bg-tint p-5 text-deep md:p-6')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Heading className="display text-3xl">{title}</Heading>
          {subtitle && <p className="mt-1 text-lg font-medium">{subtitle}</p>}
        </div>
        {objects.length > 0 && (
          <span className="-mt-1 hidden shrink-0 sm:flex" aria-hidden>
            {objects.slice(0, 3).map((name) => (
              <Obj key={name} name={name} className="-ml-2 size-18 first:ml-0" />
            ))}
          </span>
        )}
      </div>
      {(facts.length > 0 || actions) && (
        <div className="mt-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <dl className="flex flex-wrap gap-x-7 gap-y-3">
            {facts.map((f) => (
              <div key={f.label} className="flex flex-col-reverse">
                <dt className="text-sm font-medium">{f.label}</dt>
                <dd className="display text-xl">{f.value}</dd>
              </div>
            ))}
          </dl>
          {actions && <div className="flex gap-2">{actions}</div>}
        </div>
      )}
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
    <div className={cx('rounded-xl bg-paper p-3', className)}>
      <div className="flex items-center gap-4">
        <span className="relative shrink-0">
          <ObjTile name={object} className="size-16 rounded-lg" />
          {number !== undefined && (
            <StopNumber className="absolute -top-1.5 -left-1.5 ring-2 ring-paper">
              {number}
            </StopNumber>
          )}
        </span>
        <div className="min-w-0 flex-1">
          {time && <p className="text-sm font-semibold text-slate">{time}</p>}
          <div className="text-lg leading-snug font-semibold">{title}</div>
          {note && <div className="mt-0.5 text-sm text-slate">{note}</div>}
        </div>
        {end && <div className="shrink-0 self-center pr-2 text-right">{end}</div>}
      </div>
      {children}
    </div>
  );
}

/** The ride between two stops, hanging on a dotted road between their pictures. */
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
    <div className={cx('relative flex min-h-13 items-center gap-4 py-1 pl-3', className)}>
      <span className="relative flex w-16 shrink-0 items-center justify-center self-stretch">
        <span aria-hidden className="absolute inset-y-0 border-l-4 border-dotted border-line/55" />
        <span className="relative grid size-9 place-items-center rounded-full bg-mist">
          <Obj name={object} className="size-7" />
        </span>
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">{children}</div>
    </div>
  );
}

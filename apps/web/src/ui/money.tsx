import type { ReactNode } from 'react';
import { formatIdr } from '../lib/format.js';
import { cx } from './cx.js';
import { Obj } from './objects.js';
import { TickBar } from './tickbar.js';

export const MONEY_PARTS = {
  paid: { label: 'Paid', fill: 'bg-[#b9ec6b]' },
  later: { label: 'Booked, pay later', fill: 'bg-[#ffd95a]' },
  open: { label: 'Still to book', fill: 'bg-[#a9d0ff]' },
} as const;

/** What the trip costs, on ink. Colour stands for days everywhere else, so money has its own ground. */
export function MoneyPanel({
  paid,
  later,
  open,
  budget,
  people,
  note,
  action,
  className,
  compact = false,
}: {
  paid: number;
  later: number;
  open: number;
  budget: number | null;
  people: number;
  note?: ReactNode;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  const total = paid + later + open;
  const over = budget !== null && total > budget;
  const left = budget === null ? null : budget - total;
  return (
    <section
      aria-label="Trip cost"
      className={cx(
        'relative flex flex-col overflow-hidden rounded-xl bg-ink p-5 text-white focus-within:[--color-focus:white] md:p-6',
        className,
      )}
    >
      <Obj
        name="wallet"
        className="absolute top-4 right-4 size-20 rotate-6 md:top-5 md:right-5 md:size-24"
      />
      <p className="pr-24 font-medium text-white/80">
        {people > 1 ? `Whole trip for ${people} people` : 'Whole trip'}
      </p>
      <p className="display mt-1 pr-24 text-3xl whitespace-nowrap md:text-4xl">
        {formatIdr(total)}
      </p>
      <p className={cx('mt-1.5 text-lg font-semibold', over ? 'text-[#ffa391]' : 'text-[#b9ec6b]')}>
        {left === null
          ? 'No budget set'
          : over
            ? `${formatIdr(-left)} over your budget`
            : left === 0
              ? 'Exactly on budget'
              : `${formatIdr(left)} left of ${formatIdr(budget!)}`}
      </p>
      <TickBar
        className="mt-auto pt-6"
        tall
        ticks={compact ? 30 : 40}
        max={Math.max(budget ?? 0, total)}
        rest="bg-white/16"
        label={`Paid ${formatIdr(paid)}, booked to pay later ${formatIdr(later)}, still to book ${formatIdr(open)}`}
        segments={[
          { key: 'paid', value: paid, ...MONEY_PARTS.paid },
          { key: 'later', value: later, ...MONEY_PARTS.later },
          { key: 'open', value: open, ...MONEY_PARTS.open },
        ]}
        {...(over && { limit: budget })}
      />
      <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {(['paid', 'later', 'open'] as const).map((key) => (
          <div key={key} className="flex items-center gap-2">
            <span aria-hidden className={cx('h-4 w-1.5 rounded-full', MONEY_PARTS[key].fill)} />
            <dt className="text-white/80">{MONEY_PARTS[key].label}</dt>
            <dd className="font-semibold">{formatIdr({ paid, later, open }[key])}</dd>
          </div>
        ))}
      </dl>
      {note && <div className="mt-3 text-sm text-white/80">{note}</div>}
      {action && <div className="mt-5">{action}</div>}
    </section>
  );
}

import type { ReactNode } from 'react';
import { formatIdr } from '../lib/format.js';
import { cx } from './cx.js';
import { Obj } from './objects.js';
import { TickBar } from './tickbar.js';

export const MONEY_PARTS = {
  paid: { label: 'Paid', fill: 'bg-[#b8e86f]' },
  later: { label: 'Booked, pay later', fill: 'bg-[#ffd55c]' },
  open: { label: 'Still to book', fill: 'bg-[#8fc1ff]' },
} as const;

export interface Money {
  paid: number;
  later: number;
  open: number;
  budget: number | null;
  people: number;
}

const segmentsOf = ({ paid, later, open }: Pick<Money, 'paid' | 'later' | 'open'>) => [
  { key: 'paid', value: paid, ...MONEY_PARTS.paid },
  { key: 'later', value: later, ...MONEY_PARTS.later },
  { key: 'open', value: open, ...MONEY_PARTS.open },
];
const spoken = ({ paid, later, open }: Pick<Money, 'paid' | 'later' | 'open'>) =>
  `Paid ${formatIdr(paid)}, booked to pay later ${formatIdr(later)}, still to book ${formatIdr(open)}`;

/** "Rp 1.550.000 left of Rp 8.500.000", or what it is over by. */
export function budgetLine(total: number, budget: number | null): string {
  if (budget === null) return 'No budget set';
  const left = budget - total;
  if (left < 0) return `${formatIdr(-left)} over your budget`;
  return left === 0 ? 'Exactly on budget' : `${formatIdr(left)} left of ${formatIdr(budget)}`;
}
const ground =
  'bg-ink bg-[radial-gradient(120%_120%_at_0%_0%,#2b2e37,#16181d_62%)] text-white focus-within:[--color-focus:white]';

/** The budget in two lines, for phones and page headers. */
export function MoneyStrip({ className, ...m }: Money & { className?: string }) {
  const total = m.paid + m.later + m.open;
  const over = m.budget !== null && total > m.budget;
  return (
    <section aria-label="Trip cost" className={cx(ground, 'rounded-xl px-3.5 py-3', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="display text-xl whitespace-nowrap">{formatIdr(total)}</p>
        <p
          className={cx('truncate text-xs font-medium', over ? 'text-[#ffa391]' : 'text-[#b8e86f]')}
        >
          {budgetLine(total, m.budget)}
        </p>
      </div>
      <TickBar
        className="mt-2"
        height="h-3"
        ticks={48}
        max={Math.max(m.budget ?? 0, total)}
        rest="bg-white/14"
        label={spoken(m)}
        segments={segmentsOf(m)}
        {...(over && { limit: m.budget })}
      />
    </section>
  );
}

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
  ticks = 48,
}: Money & { note?: ReactNode; action?: ReactNode; className?: string; ticks?: number }) {
  const total = paid + later + open;
  const over = budget !== null && total > budget;
  return (
    <section
      aria-label="Trip cost"
      className={cx(ground, 'relative flex flex-col overflow-hidden rounded-xl p-4', className)}
    >
      <Obj name="wallet" className="absolute top-3.5 right-3.5 size-12" />
      <p className="pr-14 text-sm text-white/75">
        {people > 1 ? `Whole trip for ${people}` : 'Whole trip'}
      </p>
      <p className="display mt-0.5 pr-14 text-3xl whitespace-nowrap">{formatIdr(total)}</p>
      <p className={cx('mt-0.5 text-sm font-medium', over ? 'text-[#ffa391]' : 'text-[#b8e86f]')}>
        {budgetLine(total, budget)}
      </p>
      <TickBar
        className="mt-auto pt-4"
        ticks={ticks}
        max={Math.max(budget ?? 0, total)}
        rest="bg-white/14"
        label={spoken({ paid, later, open })}
        segments={segmentsOf({ paid, later, open })}
        {...(over && { limit: budget })}
      />
      <dl className="mt-3 flex flex-col gap-1.5 text-sm">
        {(['paid', 'later', 'open'] as const).map((key) => (
          <div key={key} className="flex items-center gap-2">
            <span aria-hidden className={cx('size-2 rounded-[3px]', MONEY_PARTS[key].fill)} />
            <dt className="flex-1 text-white/75">{MONEY_PARTS[key].label}</dt>
            <dd className="font-medium">{formatIdr({ paid, later, open }[key])}</dd>
          </div>
        ))}
      </dl>
      {note && <div className="mt-3 text-sm text-white/75">{note}</div>}
      {action && <div className="mt-3.5">{action}</div>}
    </section>
  );
}

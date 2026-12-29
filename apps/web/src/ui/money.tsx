import type { Booking, FeedEntry } from '@snaptrip/shared';
import type { ReactNode } from 'react';
import { formatIdr, plural, shortIdr } from '../lib/format.js';
import { useCountUp } from '../lib/hooks.js';
import { cx } from './cx.js';
import { Obj, type ObjectName } from './objects.js';
import { Rolling } from './rolling.js';
import { TickBar } from './tickbar.js';

export const MONEY_PARTS = {
  paid: { label: 'Paid', short: 'Paid', fill: 'bg-[#b8e86f]' },
  later: { label: 'Booked, pay later', short: 'Pay later', fill: 'bg-[#ffd55c]' },
  open: { label: 'Still to book', short: 'To book', fill: 'bg-[#8fc1ff]' },
} as const;

export interface Money {
  paid: number;
  later: number;
  open: number;
  budget: number | null;
  people: number;
  /**
   * What the rides may cost together, 0 when no price is known. They are paid on the way, so they are
   * never in the total.
   */
  rides?: { minIdr: number; maxIdr: number; unknown?: number } | null;
  /** The trip needs a flight and has none, so what is left has to pay for it too. */
  noFlight?: boolean;
  /** The same total by kind of cost. */
  kinds?: Partial<Record<Category, number>>;
}

const segmentsOf = ({ paid, later, open }: Pick<Money, 'paid' | 'later' | 'open'>) => [
  { key: 'paid', value: paid, ...MONEY_PARTS.paid },
  { key: 'later', value: later, ...MONEY_PARTS.later },
  { key: 'open', value: open, ...MONEY_PARTS.open },
];
const spoken = ({ paid, later, open }: Pick<Money, 'paid' | 'later' | 'open'>) =>
  `Paid ${formatIdr(paid)}, booked to pay later ${formatIdr(later)}, still to book ${formatIdr(open)}`;

/** "Rp 1.550.000 left before rides", or what it is over by. */
export function budgetLine(
  total: number,
  budget: number | null,
  rides?: Money['rides'],
  noFlight = false,
): string {
  if (budget === null) return 'No budget set';
  // Without a cost there is nothing left over yet.
  if (total === 0) return `Budget ${formatIdr(budget)}`;
  const left = budget - total;
  if (left < 0) return `${formatIdr(-left)} over your budget`;
  if (left === 0) return 'Exactly on budget';
  if (noFlight) return `${formatIdr(left)} left before flights${rides ? ' and rides' : ''}`;
  if (rides && left < rides.maxIdr)
    return `${shortIdr(left)} left, rides up to ${shortIdr(rides.maxIdr)}`;
  return `${formatIdr(left)} left ${rides ? 'before rides' : `of ${formatIdr(budget)}`}`;
}
/** Money left that the rides may use up is not green, and neither is it while some have no price. */
const budgetTone = (
  total: number,
  budget: number | null,
  rides?: Money['rides'],
  noFlight = false,
) =>
  budget === null || total === 0
    ? 'text-white/70'
    : total > budget
      ? 'text-[#ffa391]'
      : rides && budget - total < rides.maxIdr
        ? 'text-[#ffb35c]'
        : rides?.unknown || noFlight
          ? 'text-white/75'
          : 'text-[#b8e86f]';
const ground =
  'bg-ink bg-[radial-gradient(120%_120%_at_0%_0%,#2b2e37,#16181d_62%)] text-white focus-within:[--color-focus:white]';

/** What the colours of the strip stand for, where there is room to say it. */
function StripKey({
  parts,
  short = false,
  className,
}: {
  parts: readonly { key: string; short: string; value: number; fill: string }[];
  /** Without the amounts, when something else needs the line on a phone. */
  short?: boolean;
  className: string;
}) {
  if (!parts.length) return null;
  return (
    <p
      aria-hidden
      className={cx('flex gap-x-3 text-xs text-white/75 @max-[24rem]:text-2xs', className)}
    >
      {parts.map((p) => (
        <span key={p.key} className="flex items-center gap-1.5 whitespace-nowrap">
          <span className={cx('size-2 rounded-[3px]', p.fill)} />
          {p.short}{' '}
          <span className={short ? '@max-[34rem]:hidden' : '@max-[19rem]:hidden'}>
            {shortIdr(p.value)}
          </span>
        </span>
      ))}
    </p>
  );
}

/** The budget in two lines, for phones and page headers. */
export function MoneyStrip({
  className,
  ticks = 48,
  tall = false,
  flush = false,
  inside = false,
  pending = false,
  unpriced = 0,
  wrong = null,
  ...m
}: Money & {
  className?: string;
  /** The plan is still being made, so nothing is free yet. */
  pending?: boolean;
  /** Stops that are not in the total because nobody knows their price yet. */
  unpriced?: number;
  /** Why the total is not right as it stands. */
  wrong?: string | null;
  ticks?: number;
  /** With what the colours mean on a line of its own. */
  tall?: boolean;
  /** Part of a card that already has the corners. */
  flush?: boolean;
  /** Inside a button, whose name is then made of the words here. */
  inside?: boolean;
}) {
  const total = m.paid + m.later + m.open;
  const over = m.budget !== null && total > m.budget;
  const left = (m.budget ?? 0) - total;
  const early = pending && total === 0;
  /** Planning ended before anything had a price. */
  const nothing = !pending && total === 0;
  /** Nothing is booked, so all of it is an estimate. */
  const guess = m.open > 0 && !m.paid && !m.later;
  /** The rides may use up what is left. A phone says so on the line below. */
  const tight =
    m.budget !== null && m.rides != null && !m.noFlight && left > 0 && left < m.rides.maxIdr;
  const missing = pending || wrong ? 0 : unpriced;
  // One colour across the whole bar would read as money that is gone. Without a budget, and with
  // nothing booked, it says what the money is for.
  const parts = (
    m.budget === null && !m.paid && !m.later && m.kinds
      ? kindsOf(m.kinds).map((k) => ({ ...k, short: k.label }))
      : segmentsOf(m)
  ).filter((p) => p.value > 0);
  const Box = inside ? 'div' : 'section';
  return (
    <Box
      {...(!inside && { 'aria-label': 'Trip cost' })}
      className={cx(
        ground,
        '@container px-3.5',
        tall ? 'py-3.5' : 'py-3',
        !flush && 'rounded-xl',
        className,
      )}
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className={cx('display whitespace-nowrap', tall ? 'text-3xl leading-8' : 'text-xl')}>
          {early ? (
            <span className="shimmer-light">Estimating</span>
          ) : nothing ? (
            'No costs yet'
          ) : (
            <Rolling>{formatIdr(total)}</Rolling>
          )}
          {guess && (
            <span className="ml-1.5 text-xs font-medium tracking-normal text-white/75">
              estimate
            </span>
          )}
        </p>
        {!tall && <StripKey parts={parts} className="mr-auto @max-[40rem]:hidden" />}
        <p
          className={cx(
            'truncate text-xs font-medium transition-colors duration-280',
            // Whether it fits is only known once every day has its costs.
            pending ? 'text-white/75' : budgetTone(total, m.budget, m.rides, m.noFlight),
          )}
        >
          <span className="@max-[32rem]:hidden">
            {early
              ? m.budget !== null && `Your budget is ${formatIdr(m.budget)}`
              : // Beside a long total there is room for the larger of the two. The budget page has both.
                budgetLine(total, m.budget, m.noFlight ? null : m.rides, m.noFlight)}
          </span>
          <span className="@min-[32rem]:hidden">
            {early
              ? ''
              : total > 0 && (left > 0 || over)
                ? `${shortIdr(Math.abs(left))} ${over ? 'over' : m.rides && !tight && !guess && !m.noFlight ? 'left before rides' : 'left'}`
                : budgetLine(total, m.budget)}
          </span>
        </p>
      </div>
      <TickBar
        className="mt-2"
        height={tall ? 'h-4' : 'h-3'}
        ticks={ticks}
        max={Math.max(m.budget ?? 0, total)}
        rest="bg-white/14"
        label={spoken(m)}
        segments={parts}
        {...(over && { limit: m.budget })}
      />
      <div
        className={cx(
          'mt-2 flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-xs @max-[24rem]:text-2xs',
          !tall && !wrong && '@min-[40rem]:hidden',
          // Its line is there from the start, so the page below does not move when it fills.
          pending && 'min-h-[1lh]',
        )}
      >
        <StripKey
          parts={parts}
          short={parts.length > 2 || (missing > 0 && parts.length > 1)}
          className=""
        />
        {(tight || ((m.noFlight || (guess && m.rides)) && left > 0 && total > 0)) && (
          <p className={cx('@min-[27rem]:hidden', tight ? 'text-[#ffb35c]' : 'text-white/75')}>
            {tight
              ? `Rides up to ${shortIdr(m.rides!.maxIdr)}`
              : `before ${[m.noFlight && 'flights', m.rides && 'rides'].filter(Boolean).join(' and ')}`}
          </p>
        )}
        {wrong && <p className="font-medium text-[#ffb35c]">{wrong}</p>}
        {missing > 0 && (
          <p className="text-white/75">
            <span className="@max-[34rem]:hidden">{plural(missing, 'stop')} without a price</span>
            <span className="@min-[34rem]:hidden">{missing} without a price</span>
          </p>
        )}
      </div>
    </Box>
  );
}

/** What the trip costs, on ink. Colour stands for days everywhere else, so money has its own ground. */
export function MoneyPanel({
  id,
  paid,
  later,
  open,
  budget,
  people,
  rides,
  noFlight,
  note,
  action,
  className,
  ticks = 48,
}: Money & {
  id?: string;
  note?: ReactNode;
  action?: ReactNode;
  className?: string;
  ticks?: number;
}) {
  const total = paid + later + open;
  const over = budget !== null && total > budget;
  return (
    <section
      id={id}
      tabIndex={id ? -1 : undefined}
      aria-label="Trip cost"
      className={cx(
        ground,
        'relative flex flex-col overflow-hidden rounded-2xl p-4 focus:outline-none',
        className,
      )}
    >
      <Obj name="wallet" className="absolute top-3.5 right-3.5 size-12" />
      <p className="pr-14 text-sm text-white/75">
        {open > 0 && !paid && !later ? 'Estimate for the whole trip' : 'Whole trip'}
        {people > 1 && ` for ${people}`}
      </p>
      <p className="display mt-0.5 pr-14 text-3xl whitespace-nowrap">{formatIdr(total)}</p>
      <p className={cx('mt-0.5 text-sm font-medium', budgetTone(total, budget, rides, noFlight))}>
        {budgetLine(total, budget, rides, noFlight)}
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
      <Legend rows={segmentsOf({ paid, later, open })} />
      {note && <div className="mt-3 text-sm text-white/75">{note}</div>}
      {action && <div className="mt-3.5">{action}</div>}
    </section>
  );
}

type Category = Booking['category'];
/** One colour per category everywhere, apart from the colours that mean paid and booked. */
export const CATEGORIES: Record<Category, { label: string; object: ObjectName; fill: string }> = {
  flight: { label: 'Flights', object: 'plane', fill: 'bg-[#8fc1ff]' },
  stay: { label: 'Stay', object: 'bed', fill: 'bg-[#c9b4ff]' },
  transport: { label: 'Rides', object: 'car', fill: 'bg-[#86dfc3]' },
  activity: { label: 'Activities', object: 'ticket', fill: 'bg-[#ff9fc4]' },
  food: { label: 'Food', object: 'bowl', fill: 'bg-[#ffbb8c]' },
  other: { label: 'Other', object: 'bag', fill: 'bg-[#c3c9d4]' },
};

const kindsOf = (amounts: Partial<Record<Category, number>>) =>
  (Object.keys(CATEGORIES) as Category[]).flatMap((key) =>
    amounts[key] ? [{ key, value: amounts[key], ...CATEGORIES[key] }] : [],
  );

export type CostBasis = NonNullable<FeedEntry['costBasis']>;
/** Says how far a published amount can be trusted. */
export const COST_BASIS: Record<CostBasis, { label: string; short: string }> = {
  actual: { label: 'Paid per person', short: 'Paid' },
  estimate: { label: 'Estimate per person', short: 'Est.' },
  partial: { label: 'At least, per person', short: 'From' },
};

function Legend({
  rows,
}: {
  rows: readonly { key: string; label: string; value: number; fill: string }[];
}) {
  return (
    <dl className="mt-3 flex flex-col gap-1.5 text-sm">
      {rows.map((row) => (
        <div key={row.key} className="flex items-center gap-2">
          <span aria-hidden className={cx('size-2 rounded-[3px]', row.fill)} />
          <dt className="flex-1 text-white/75">{row.label}</dt>
          <dd className="font-medium">{formatIdr(row.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What a published trip cost one person, split by category. */
export function CostPanel({
  perPersonIdr,
  basis,
  byCategory,
  action,
  className,
  id,
}: {
  perPersonIdr: number;
  basis: CostBasis;
  byCategory: Partial<Record<Category, number>>;
  action?: ReactNode;
  className?: string;
  id?: string;
}) {
  const parts = kindsOf(byCategory);
  const without = [
    ...(byCategory.flight ? [] : ['flights']),
    ...(byCategory.transport ? [] : ['rides on the way']),
  ].join(' and ');
  return (
    <section
      {...(id && { id })}
      aria-label="Cost per person"
      className={cx(ground, 'relative rounded-2xl p-4', className)}
    >
      <Obj name="wallet" className="absolute top-3.5 right-3.5 size-12" />
      <p className="pr-14 text-sm text-white/75">{COST_BASIS[basis].label}</p>
      <p className="display mt-0.5 pr-14 text-3xl whitespace-nowrap">{formatIdr(perPersonIdr)}</p>
      {(basis === 'partial' || without) && (
        <p className="mt-0.5 pr-10 text-sm text-white/75">
          {basis === 'partial' ? 'Some prices are still missing.' : `Without ${without}.`}
        </p>
      )}
      <TickBar
        className="mt-3.5"
        ticks={44}
        max={parts.reduce((sum, p) => sum + p.value, 0)}
        rest="bg-white/14"
        label={parts.map((p) => `${p.label} ${formatIdr(p.value)}`).join(', ')}
        segments={parts}
      />
      <Legend rows={parts} />
      {action && <div className="mt-4 max-md:hidden">{action}</div>}
    </section>
  );
}

export interface Estimate {
  people: number;
  budget: number;
  costs: readonly { label: string; category: Category; idr: number }[];
}
const sumOf = (costs: Estimate['costs']) => costs.reduce((sum, c) => sum + c.idr, 0);

const rowsOf = (costs: Estimate['costs']) =>
  costs.map((c) => ({
    key: c.label,
    label: c.label,
    value: c.idr,
    fill: CATEGORIES[c.category].fill,
  }));

function EstimateTicks({
  budget,
  costs,
  ticks,
  height,
  className,
}: Estimate & { ticks: number; height?: string; className: string }) {
  const total = sumOf(costs);
  return (
    <TickBar
      className={className}
      ticks={ticks}
      {...(height && { height })}
      max={budget}
      rest="bg-white/14"
      label={`${formatIdr(total)} of ${formatIdr(budget)} used`}
      segments={rowsOf(costs)}
    />
  );
}

/** A new plan before anything is booked: every amount is an estimate against the budget. */
export function EstimatePanel({ className, ...e }: Estimate & { className?: string }) {
  const total = sumOf(e.costs);
  const shown = useCountUp(total);
  return (
    <section
      aria-label="Estimated cost"
      className={cx(ground, 'relative flex flex-col rounded-2xl p-4', className)}
    >
      <Obj name="wallet" className="absolute top-3.5 right-3.5 size-12 xl:max-[82rem]:size-9.5" />
      <p className="pr-14 text-sm text-white/75">Estimate for {e.people} people</p>
      <p className="display mt-0.5 pr-14 text-3xl whitespace-nowrap">{formatIdr(shown)}</p>
      <p className="mt-0.5 text-sm font-medium text-[#b8e86f]">{budgetLine(total, e.budget)}</p>
      <EstimateTicks {...e} ticks={36} className="mt-auto pt-3.5" />
      <Legend rows={rowsOf(e.costs)} />
    </section>
  );
}

/** The same in one strip, headed by the trip it belongs to. */
export function EstimateStrip({
  photo,
  title,
  detail,
  className,
  ...e
}: Estimate & { photo: string; title: string; detail: string; className?: string }) {
  const total = sumOf(e.costs);
  const shown = useCountUp(total);
  return (
    <section
      aria-label="Estimated cost"
      className={cx(ground, 'rounded-2xl p-2.5 pr-3.5', className)}
    >
      <div className="flex items-center gap-2.5">
        <img src={photo} alt="" className="size-11 shrink-0 rounded-md object-cover" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{title}</p>
          <p className="truncate text-xs text-white/75">{detail}</p>
        </div>
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-3 pl-0.5">
        <p className="display text-lg whitespace-nowrap">
          <span className="text-xs font-normal tracking-normal text-white/75">Est. </span>
          {formatIdr(shown)}
        </p>
        <p className="truncate text-xs font-medium text-[#b8e86f]">
          {formatIdr(e.budget - total)} left
        </p>
      </div>
      <EstimateTicks {...e} ticks={48} height="h-2.5" className="mt-1.5 pl-0.5" />
      <dl className="mt-2 grid grid-cols-2 gap-x-3.5 gap-y-1 pl-0.5 text-xs">
        {rowsOf(e.costs).map((row) => (
          <div key={row.key} className="flex items-center gap-1.5">
            <span aria-hidden className={cx('size-1.5 rounded-[2px]', row.fill)} />
            <dt className="min-w-0 flex-1 truncate text-white/75">{row.label}</dt>
            <dd className="font-medium whitespace-nowrap">{shortIdr(row.value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

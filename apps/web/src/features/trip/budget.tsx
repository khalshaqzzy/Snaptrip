import {
  lacksFlight,
  countedBookings,
  isBooked,
  itemsInDay,
  type Booking,
  type Item,
  type TransitLeg,
  type TripDocument,
  ridesCost,
} from '@snaptrip/shared';
import { ArrowsClockwiseIcon, PaperclipIcon, PlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { dayMonth, formatIdr, idrRange, plural } from '../../lib/format.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { EmptyState } from '../../ui/feedback.js';
import { CATEGORIES, MoneyPanel, type Money } from '../../ui/money.js';
import { Obj } from '../../ui/objects.js';
import { Segmented } from '../../ui/segmented.js';
import { Tag } from '../../ui/tag.js';
import { openDialog, showItem, useTrip, type Trip } from './context.js';
import { ProofList } from './proof.js';
import { DayDot } from './daydot.js';
import { isStaleFare, PriceButton, sourceText, STATUS_LABELS } from './price.js';

export function moneyOf({ doc, live, ledger }: Pick<Trip, 'doc' | 'live' | 'ledger'>): Money {
  const sum = (status: Booking['paymentStatus']) =>
    countedBookings(doc)
      .filter((b) => b.paymentStatus === status)
      .reduce((total, b) => total + (b.amountIdr ?? 0), 0);
  return {
    paid: sum('paid'),
    later: sum('booked_pay_later'),
    open: sum('unbooked'),
    budget: doc.brief.targetBudgetIdr.value,
    people: ledger.travelers,
    rides: ridesCost(doc, live, ledger.travelers),
    noFlight: lacksFlight(doc),
    kinds: countedBookings(doc).reduce<NonNullable<Money['kinds']>>(
      (all, b) => ({ ...all, [b.category]: (all[b.category] ?? 0) + (b.amountIdr ?? 0) }),
      {},
    ),
  };
}

/** Stops in the plan that the total cannot count yet. */
export const unpricedStops = (doc: TripDocument): Item[] =>
  doc.days
    .flatMap((d) => itemsInDay(doc, d.id))
    .filter((i) => i.bookingId === null && i.type !== 'note');

type Filter = 'all' | 'open' | 'later' | 'paid';
const MATCH: Record<Filter, (b: Booking) => boolean> = {
  all: () => true,
  open: (b) => b.paymentStatus === 'unbooked',
  later: (b) => b.paymentStatus === 'booked_pay_later',
  paid: (b) => b.paymentStatus === 'paid',
};

interface Owner {
  booking: Booking;
  items: Item[];
  leg: TransitLeg | null;
}
function owners(doc: TripDocument): Owner[] {
  const order = [...doc.days.map((d) => d.id), null].flatMap((id) => itemsInDay(doc, id));
  return Object.values(doc.bookings).map((booking) => ({
    booking,
    items: order.filter((i) => i.bookingId === booking.id),
    leg: Object.values(doc.legs).find((l) => l.bookingId === booking.id) ?? null,
  }));
}

const needsBooking = (i: Item) => i.type === 'flight' || i.type === 'stay';

export function BudgetView() {
  const trip = useTrip();
  const { doc, ledger } = trip;
  const [filter, setFilter] = useState<Filter>('all');
  const counted = new Set(countedBookings(doc));
  const all = owners(doc).filter((o) => counted.has(o.booking));
  const ideas = owners(doc).filter((o) => !counted.has(o.booking));
  const shown = all.filter((o) => MATCH[filter](o.booking));
  const bare = unpricedStops(doc);
  // A flight or stay without a price is still something to book.
  const unpriced = filter === 'open' ? bare.filter(needsBooking) : filter === 'all' ? bare : [];
  const count = (f: Filter) => all.filter((o) => MATCH[f](o.booking)).length;
  const money = moneyOf(trip);
  const noFlight = money.noFlight && (filter === 'all' || filter === 'open');
  return (
    // Beside Koper a laptop has the width of a tablet, so the page itself decides.
    <div className="@container">
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 @min-[50rem]:grid-cols-[22rem_minmax(0,1fr)] @min-[50rem]:gap-4">
        <div className="flex flex-col gap-2.5 @min-[50rem]:sticky @min-[50rem]:top-18">
          <MoneyPanel
            id="budget"
            {...money}
            className="rounded-2xl"
            note={
              <>
                {ledger.travelers > 1 && <p>{formatIdr(ledger.perPersonIdr)} per person</p>}
                {money.budget !== null && <p>Your budget is {formatIdr(money.budget)}</p>}
                {money.rides && (
                  <p>
                    {money.rides.maxIdr
                      ? `Rides between stops may add ${idrRange(money.rides.minIdr, money.rides.maxIdr)}, paid on the way${money.rides.unknown ? `. ${plural(money.rides.unknown, 'ride')} without a price yet` : ''}`
                      : 'Rides between stops are not included. Their prices are not known here'}
                  </p>
                )}
                {money.noFlight && <p>Flights are not in the plan yet, so they are not counted</p>}
                {ledger.unpricedBookingIds.length > 0 && (
                  <p>
                    {plural(ledger.unpricedBookingIds.length, 'booking')} without a rupiah price{' '}
                    {ledger.unpricedBookingIds.length === 1 ? 'is' : 'are'} not counted
                  </p>
                )}
              </>
            }
            action={
              <Button
                variant="onInk"
                size="sm"
                icon={<PaperclipIcon weight="bold" />}
                onClick={() => openDialog({ kind: 'proof' })}
              >
                Add a booking file
              </Button>
            }
          />
          <ProofList className="bg-paper shadow-card" />
        </div>
        <div className="@container min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="display text-2xl max-md:sr-only">Bookings and costs</h2>
            <Segmented
              label="Show"
              value={filter}
              onChange={setFilter}
              fill
              className="sm:w-104!"
              options={[
                { value: 'all', label: 'All' },
                // Few stops need a booking, so a number here would read as a list of chores.
                { value: 'open', label: 'To book' },
                { value: 'later', label: 'Pay later', count: count('later') },
                { value: 'paid', label: 'Paid', count: count('paid') },
              ]}
            />
          </div>
          {all.length + bare.length + ideas.length === 0 ? (
            <EmptyState
              art={<Obj name="wallet" className="size-16" />}
              title="No costs yet"
              action={
                <Button
                  icon={<PlusIcon weight="bold" />}
                  onClick={() => openDialog({ kind: 'add', dayId: doc.days[0]?.id ?? null })}
                >
                  Add a stop
                </Button>
              }
            >
              Prices appear here as soon as the plan has flights, a stay or stops.
            </EmptyState>
          ) : shown.length + unpriced.length === 0 && !noFlight ? (
            <p className="mt-3 rounded-2xl bg-paper p-6 text-center shadow-card">
              {filter === 'open' ? 'Everything is booked.' : 'Nothing here yet.'}
            </p>
          ) : (
            <div key={filter} className="mt-3 grid animate-view-in gap-3 @min-[38rem]:grid-cols-2">
              {filter === 'open' && (
                <p className="px-1 text-sm text-slate @min-[38rem]:col-span-2">
                  Flights and the stay need a booking. Most other stops can be paid when you are
                  there.
                </p>
              )}
              {noFlight && (
                <section
                  aria-label={CATEGORIES.flight.label}
                  className="flex min-w-0 flex-wrap items-center gap-2 rounded-2xl bg-paper px-3 py-2.5 shadow-card sm:px-4"
                >
                  <Obj name={CATEGORIES.flight.object} className="size-6" />
                  <span className="min-w-32 flex-1">
                    <h3 className="font-semibold">{CATEGORIES.flight.label}</h3>
                    <span className="block text-sm text-slate">Not in your plan yet</span>
                  </span>
                  <Button size="sm" onClick={() => openDialog({ kind: 'flights' })}>
                    Search flights
                  </Button>
                </section>
              )}
              {(Object.keys(CATEGORIES) as Booking['category'][]).map((category) => {
                const rows = shown.filter((o) => o.booking.category === category);
                if (!rows.length) return null;
                const { label, object } = CATEGORIES[category];
                return (
                  <section
                    key={category}
                    aria-label={label}
                    className="min-w-0 rounded-2xl bg-paper shadow-card"
                  >
                    <header className="flex items-center gap-2 px-3 pt-2.5 pb-1 sm:px-4">
                      <Obj name={object} className="size-6" />
                      <h3 className="flex-1 font-semibold">{label}</h3>
                      {rows.length > 1 && (
                        <span className="text-sm font-semibold text-slate">
                          {formatIdr(rows.reduce((s, o) => s + (o.booking.amountIdr ?? 0), 0))}
                        </span>
                      )}
                    </header>
                    <ul className="divide-y divide-rule px-3 sm:px-4">
                      {rows.map((o) => (
                        <CostRow key={o.booking.id} owner={o} now={trip.live.now} />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
          {filter === 'all' && ideas.length > 0 && (
            <section aria-label="In Ideas" className="mt-3 rounded-2xl bg-paper shadow-card">
              <header className="px-3 pt-3 pb-1 sm:px-4">
                <h3 className="font-semibold">In Ideas, not counted</h3>
                <p className="text-sm text-slate">They count once they have a day.</p>
              </header>
              <ul className="divide-y divide-rule px-3 sm:px-4">
                {ideas.map((o) => (
                  <CostRow key={o.booking.id} owner={o} now={trip.live.now} />
                ))}
              </ul>
            </section>
          )}
          {unpriced.length > 0 && (
            <section aria-label="Without a price" className="mt-3 rounded-2xl bg-paper shadow-card">
              <h3 className="px-3 pt-3 pb-1 font-semibold sm:px-4">Without a price</h3>
              <ul className="divide-y divide-rule px-3 sm:px-4">
                {unpriced.map((item) => (
                  <li key={item.id} className="flex min-h-11 items-center gap-2.5 py-1">
                    <DayDot doc={doc} dayId={item.dayId} />
                    <button
                      type="button"
                      className="min-w-0 flex-1 truncate text-left hover:underline"
                      onClick={() => showItem(doc, item.id)}
                    >
                      {item.label}
                    </button>
                    {needsBooking(item) && (
                      <Button
                        size="sm"
                        variant="soft"
                        onClick={() => openDialog({ kind: 'book', itemId: item.id })}
                      >
                        Book<span className="sr-only"> {item.label}</span>
                      </Button>
                    )}
                    <PriceButton
                      target={{ kind: 'item', item }}
                      booking={null}
                      className="text-signal"
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function CostRow({ owner: { booking, items, leg }, now }: { owner: Owner; now: string }) {
  const { doc } = useTrip();
  const first = items[0];
  const stale = isStaleFare(booking, now, doc);
  const open = !isBooked(booking);
  const target = first
    ? ({ kind: 'item', item: first } as const)
    : leg
      ? ({ kind: 'leg', leg, title: booking.title } as const)
      : null;
  if (!target) return null;
  // A cost is found by the name its stop has in the plan. Its own name follows when it says more.
  const stop = items.length === 1 && first?.type !== 'flight' ? first : undefined;
  const title = stop ? stop.label : booking.title;
  return (
    <li className="py-2.5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="leading-5 font-medium">{title}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate">
            {items.map((i) => (
              <button
                key={i.id}
                type="button"
                className="hit inline-flex items-center gap-1.5 hover:text-ink"
                aria-label={`Show ${i.label} in the plan`}
                onClick={() => showItem(doc, i.id)}
              >
                <DayDot doc={doc} dayId={i.dayId} />
                {items.length > 1 && i.startDate && dayMonth(i.startDate)}
              </button>
            ))}
            <span className={cx(stale && 'font-medium text-warn')}>
              {sourceText(booking, now, doc)}
              {stale && ', may have changed'}
            </span>
            {title.toLowerCase() !== booking.title.toLowerCase() && <span>{booking.title}</span>}
            {booking.confirmationMasked && <span>Code {booking.confirmationMasked}</span>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5">
          <PriceButton target={target} booking={booking} className="-mr-1.5" />
          {/* A meal is rarely booked, so only what is booked says so. */}
          {!open && (
            <Tag tone={booking.paymentStatus === 'paid' ? 'ok' : 'warn'}>
              {STATUS_LABELS[booking.paymentStatus]}
            </Tag>
          )}
        </div>
      </div>
      {booking.amountIdr === null && booking.originalAmount !== null && (
        <p className="mt-1.5 rounded-md bg-warn-wash px-2.5 py-1.5 text-sm">
          Charged as {booking.originalCurrency} {booking.originalAmount}. Add the rupiah amount from
          your statement to count it.
        </p>
      )}
      {open && first && (first.type === 'flight' || first.type === 'stay') && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant="soft"
            aria-label={
              first.type === 'stay'
                ? 'Compare stays'
                : stale
                  ? 'Check again for fares'
                  : 'Compare flights'
            }
            icon={stale ? <ArrowsClockwiseIcon weight="bold" /> : undefined}
            onClick={() =>
              openDialog(
                first.type === 'flight'
                  ? { kind: 'flights', again: stale }
                  : { kind: 'stays', itemId: first.id },
              )
            }
          >
            {first.type === 'flight' && stale ? 'Check again' : 'Compare'}
          </Button>
          <Button
            size="sm"
            variant="soft"
            onClick={() => openDialog({ kind: 'book', itemId: first.id })}
          >
            Book
          </Button>
          <Button
            size="sm"
            variant="soft"
            onClick={() => openDialog({ kind: 'booked', itemId: first.id })}
          >
            I booked it
          </Button>
        </div>
      )}
    </li>
  );
}

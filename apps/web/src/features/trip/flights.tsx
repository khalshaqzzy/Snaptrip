import {
  airportZone,
  chooseOfferOps,
  daysBetween,
  isBooked,
  bookingOf,
  isOfferStale,
  previewOps,
  sensibleOrder,
  toInstant,
  type Offer,
} from '@snaptrip/shared';
import { ArrowsClockwiseIcon, BriefcaseIcon, WarningIcon } from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { data, errorSentence, errorText, newId } from '../../lib/data/client.js';
import { ago, dayMonth, formatIdr, minutes, plural, weekday } from '../../lib/format.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { Notice, Skeleton } from '../../ui/feedback.js';
import { ChoiceCard } from '../../ui/fields.js';
import { Dialog } from '../../ui/overlay.js';
import { Tag } from '../../ui/tag.js';
import { closeDialog, openDialog, useDesk, useTrip, type Trip } from './context.js';
import { acceptTrip, savedVersion } from './edits.js';
import { Impact } from './impact.js';

export function FlightsDialog() {
  const open = useDesk((s) => s.dialog?.kind === 'flights');
  const { doc, ledger } = useTrip();
  const to = doc.brief.destinations.value[0];
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && closeDialog()}
      size="lg"
      title={to ? `Flights to ${to}` : 'Flights'}
      description={`Fares are the total for ${plural(ledger.travelers, 'traveler')}.`}
    >
      {open && <Flights />}
    </Dialog>
  );
}

/** The last search only. Older fares stay in the trip for the bookings that use them. */
function lastSearch(offers: Record<string, Offer>): Offer[] {
  const all = Object.values(offers);
  const newest = all.reduce((max, o) => (o.capturedAt > max ? o.capturedAt : max), '');
  return sensibleOrder(all.filter((o) => o.capturedAt === newest)).slice(0, 5);
}

function Flights() {
  const trip = useTrip();
  const { id, doc, live, edit } = trip;
  const { origin, dates, destinations } = doc.brief;
  const ready = Boolean(origin.value && dates.value && destinations.value.length);
  const search = useMutation({
    mutationFn: async () => {
      const before = lastSearch(doc.offers)[0]?.capturedAt;
      await savedVersion(id);
      return { ...(await data().travel.searchFlights({ tripId: id })), before };
    },
    onSuccess: ({ trip }) => acceptTrip(trip),
  });
  const offers = useMemo(() => lastSearch(doc.offers), [doc.offers]);
  const stale = offers.length > 0 && offers.every((o) => isOfferStale(o, live.now));
  // Opening the comparison is the request, so an empty one searches by itself.
  const { mutate } = search;
  const flights = Object.values(doc.items).filter((i) => i.type === 'flight');
  const booked = flights.some((i) => isBooked(bookingOf(doc, i)));
  // One way is paid and the other is not. Fares here are for the whole trip, so they do not help.
  const alone = booked ? flights.find((i) => !isBooked(bookingOf(doc, i))) : undefined;
  const nothing = offers.length === 0;
  // Fares for other dates or people answer another question.
  const other = !nothing && offers.every((o) => o.outdated);
  // "Check again" was pressed outside. The fares it is about stay on screen meanwhile.
  const [again] = useState(() => {
    const { dialog } = useDesk.getState();
    return stale && dialog?.kind === 'flights' && dialog.again === true;
  });
  useEffect(() => {
    if (ready && !alone && (nothing || other || again)) mutate();
  }, [ready, alone, nothing, other, again, mutate]);

  const current = flights.map((i) => bookingOf(doc, i)).find(Boolean) ?? null;
  const way = flights.find((i) => i.bookingId === current?.id) ?? flights[0];
  // A new search gives the same flight a new reference.
  const inPlan =
    offers.find((o) => o.offerRef === current?.offerRef)?.offerRef ??
    offers.find(
      (o) =>
        way?.flight?.number !== undefined &&
        o.outbound[0]?.number === way.flight.number &&
        o.outbound[0]?.departTime === way.startTime,
    )?.offerRef ??
    null;
  // The flight in the plan is where the comparison starts, ready to book.
  const [clicked, setPicked] = useState<string | null>(null);
  const picked = clicked ?? inPlan;
  const chosen = offers.find((o) => o.offerRef === picked);
  /** The same flight for another price, after a new search or with other people. */
  const repriced =
    chosen !== undefined &&
    chosen.offerRef === inPlan &&
    !chosen.outdated &&
    current?.amountIdr != null &&
    chosen.amountIdr !== current.amountIdr;

  if (!ready) {
    return (
      <Notice
        title="Where from, and when?"
        action={
          <Button size="sm" onClick={() => openDialog({ kind: 'brief' })}>
            Open trip details
          </Button>
        }
      >
        Fares need the city you leave from, a destination and dates.
      </Notice>
    );
  }
  if (alone) {
    return (
      <Notice
        title={`${alone.label} is still to book`}
        action={
          <>
            <Button size="sm" onClick={() => openDialog({ kind: 'book', itemId: alone.id })}>
              Look on booking sites
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openDialog({ kind: 'booked', itemId: alone.id })}
            >
              I booked it
            </Button>
          </>
        }
      >
        Your other flight is booked already. Fares here are for both ways together, so look for this
        one by itself.
      </Notice>
    );
  }
  if (search.isPending && (nothing || other)) {
    return (
      <div role="status" aria-label="Checking fares" className="flex flex-col gap-2">
        <p className="text-slate">Checking fares. This can take a few seconds.</p>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24 rounded-lg" />
        ))}
      </div>
    );
  }
  const status = search.data?.status;
  // Fares that were found minutes ago are not asked for again.
  const same =
    search.isSuccess && status === 'live' && search.data.before === offers[0]?.capturedAt;
  if (status === 'not_needed') {
    return (
      <Notice title="No flight needed">
        {origin.value} and {destinations.value[0]} are close enough to travel by train or road. Add
        it as a transfer in your plan.
      </Notice>
    );
  }
  if (nothing) {
    return (
      <Notice
        tone="warn"
        title="Live fares are not available right now"
        action={
          <>
            <Button size="sm" busy={search.isPending} onClick={() => search.mutate()}>
              Check again
            </Button>
            {flights[0] ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => openDialog({ kind: 'book', itemId: flights[0]!.id })}
              >
                Look on booking sites
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => openDialog({ kind: 'proof' })}>
                Add a booking file
              </Button>
            )}
          </>
        }
      >
        {search.isError ? `${errorSentence(search.error)} ` : ''}
        {flights[0]
          ? 'Your plan keeps its estimate.'
          : 'Your plan has no flight yet. Once you booked one elsewhere, its file puts it in your plan.'}
      </Notice>
    );
  }
  const use = () => {
    if (!chosen) return;
    const ops = chooseOfferOps(doc, chosen, () => newId('item'));
    if (!edit(ops, `Flights with ${carriersOf(chosen)}`)) return;
    const first = ops.find((op) => op.type === 'update_item' || op.type === 'add_item');
    if (first && 'itemId' in first) openDialog({ kind: 'book', itemId: first.itemId, fresh: true });
    else closeDialog();
  };
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex min-h-8 flex-wrap items-center gap-2 text-sm">
        <p className={cx('flex-1', stale ? 'font-medium text-warn' : 'text-slate')}>
          {other
            ? 'These fares are for other dates or people'
            : stale
              ? `Checked ${ago(offers[0]!.capturedAt, Date.parse(live.now))}, so they may have changed`
              : `Checked ${ago(offers[0]!.capturedAt, Date.parse(live.now))}`}
          {search.isError
            ? `. ${errorText(search.error)}`
            : status === 'unavailable' || status === 'cached'
              ? '. A new check is not possible right now'
              : same && !stale && '. No newer fares yet'}
        </p>
        <Button
          size="sm"
          variant={stale ? 'primary' : 'soft'}
          busy={search.isPending}
          icon={<ArrowsClockwiseIcon weight="bold" />}
          onClick={() => search.mutate()}
        >
          Check again
        </Button>
      </div>
      {booked && (
        <Notice title="Your flight is already booked">
          These fares are only for comparison. Your booking stays as it is.
        </Notice>
      )}
      <ul className="flex flex-col gap-2">
        {offers.map((offer) => (
          <li key={offer.offerRef}>
            <OfferRow
              offer={offer}
              inPlan={offer.offerRef === inPlan}
              checked={picked === offer.offerRef}
              disabled={stale || booked}
              problem={offer.offerRef === inPlan || booked ? null : clash(trip, offer)}
              difference={current?.amountIdr == null ? null : offer.amountIdr - current.amountIdr}
              onPick={() => setPicked(offer.offerRef)}
            />
          </li>
        ))}
      </ul>
      {chosen && !stale && !booked && (
        <div className="sticky -bottom-5 -mx-4 -mb-5 flex flex-col gap-2.5 foot bg-paper px-4 pt-3 pb-4 md:rounded-b-2xl md:-bottom-6 md:-mx-6 md:-mb-6 md:px-6">
          {chosen.offerRef === inPlan && way && !repriced ? (
            <Button onClick={() => openDialog({ kind: 'book', itemId: way.id })}>
              Book this flight
            </Button>
          ) : (
            <>
              <Impact ops={chooseOfferOps(doc, chosen, () => newId('item'))} />
              <Button onClick={use}>
                {repriced ? `Update to ${formatIdr(chosen.amountIdr)}` : 'Use this flight'}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The first thing in the plan that would no longer work with this flight. */
function clash({ doc, live }: Trip, offer: Offer): string | null {
  const preview = previewOps(
    doc,
    chooseOfferOps(doc, offer, () => newId('item')),
    { actor: 'user', baseVersion: doc.version, now: live.now },
    live,
  );
  if (preview.status !== 'ok') return null;
  return preview.receipt.live.introduced.find((d) => d.severity === 'error')?.message ?? null;
}

/** Both ways are one fare, but not always one airline. */
const carriersOf = (offer: Offer) =>
  new Intl.ListFormat('en-GB').format([
    ...new Set([...offer.outbound, ...offer.inbound].map((s) => s.carrier)),
  ]);

function OfferRow({
  offer,
  inPlan,
  checked,
  disabled,
  difference,
  problem,
  onPick,
}: {
  offer: Offer;
  inPlan: boolean;
  checked: boolean;
  disabled: boolean;
  /** Against the flight in the plan. */
  difference: number | null;
  /** What it would break in the plan. */
  problem: string | null;
  onPick: () => void;
}) {
  const carriers = carriersOf(offer);
  return (
    <ChoiceCard name="offer" checked={checked} disabled={disabled} onChange={onPick}>
      <span className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-semibold">{carriers}</span>
        {inPlan && <Tag tone="ok">In your plan</Tag>}
        <span className="display text-lg whitespace-nowrap">{formatIdr(offer.amountIdr)}</span>
      </span>
      <span className="mt-2 grid gap-x-5 gap-y-2.5 sm:grid-cols-2 sm:*:last:border-l sm:*:last:border-rule sm:*:last:pl-5">
        <Way segments={offer.outbound} />
        {offer.inbound.length > 0 && <Way segments={offer.inbound} />}
      </span>
      <span className="mt-2 flex flex-wrap items-center gap-x-3 text-xs text-slate">
        <span className="flex items-center gap-1">
          <BriefcaseIcon aria-hidden className="size-3.5" />
          {offer.checkedBags ? plural(offer.checkedBags, 'checked bag') : 'Hand luggage only'}
        </span>
        {difference !== null && difference !== 0 && (
          <span className={cx('ml-auto font-medium', difference < 0 && !problem && 'text-ok')}>
            {formatIdr(Math.abs(difference))} {difference > 0 ? 'more' : 'less'} than now
          </span>
        )}
      </span>
      {problem && (
        <span className="mt-1.5 flex items-start gap-1.5 text-sm">
          <WarningIcon weight="fill" className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden />
          {problem}
        </span>
      )}
    </ChoiceCard>
  );
}

/** One direction: when it leaves, how long it takes and when it lands. */
function Way({ segments }: { segments: Offer['outbound'] }) {
  const [first, last] = [segments[0]!, segments.at(-1)!];
  const [from, to] = [airportZone(first.from), airportZone(last.to)];
  const length =
    from && to
      ? (toInstant(last.arriveDate, last.arriveTime, to) -
          toInstant(first.departDate, first.departTime, from)) /
        60_000
      : null;
  const stops = segments.slice(0, -1).map((s) => s.to);
  const days = daysBetween(first.departDate, last.arriveDate);
  return (
    <span className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] items-center gap-x-2.5">
      <span className="col-span-3 mb-0.5 text-xs text-slate">
        {weekday(first.departDate)} {dayMonth(first.departDate)}
      </span>
      <span>
        <span className="block font-semibold">{first.departTime}</span>
        <span className="block text-xs text-slate">{first.from}</span>
      </span>
      <span className="flex flex-col items-center text-2xs whitespace-nowrap text-slate">
        <span>{length !== null && minutes(length)}</span>
        <span aria-hidden className="relative my-0.5 flex h-1.5 w-full items-center">
          <span className="h-px w-full bg-edge/60" />
          {stops.map((s, i) => (
            <span
              key={s}
              className="absolute size-1.5 -translate-x-1/2 rounded-full bg-paper ring-[1.5px] ring-edge"
              style={{ left: `${((i + 1) / (stops.length + 1)) * 100}%` }}
            />
          ))}
        </span>
        <span>{stops.length ? `via ${stops.join(', ')}` : 'Direct'}</span>
      </span>
      <span className="text-right">
        <span className="block font-semibold">
          {last.arriveTime}
          {days > 0 && (
            <span
              className={cx('ml-1 text-2xs', days > 1 ? 'font-semibold text-warn' : 'text-slate')}
            >
              {days > 1 && `${days} days later, `}
              {dayMonth(last.arriveDate)}
            </span>
          )}
        </span>
        <span className="block text-xs text-slate">{last.to}</span>
      </span>
    </span>
  );
}

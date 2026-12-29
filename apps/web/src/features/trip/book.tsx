import {
  bookingOf,
  computeLedger,
  isBooked,
  type EndpointOutput,
  type EndpointRegistry,
  type Item,
  type PaymentStatus,
  type TripDocument,
} from '@snaptrip/shared';
import { ArrowSquareOutIcon, CopyIcon, PaperclipIcon, XIcon } from '@phosphor-icons/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { data, errorText, queryClient } from '../../lib/data/client.js';
import { dateSpan, dayMonth, formatIdr, nightsOf, plural, weekday } from '../../lib/format.js';
import { Button, IconButton } from '../../ui/button.js';
import { LoadFailed, Skeleton } from '../../ui/feedback.js';
import { ChoiceCard } from '../../ui/fields.js';
import { Obj } from '../../ui/objects.js';
import { Dialog } from '../../ui/overlay.js';
import { toast } from '../../ui/toast.js';
import { closeDialog, openDialog, useDesk, useTrip } from './context.js';
import { AmountField, priceOps, STATUS_LABELS, useAmount } from './price.js';

type Check = EndpointOutput<(typeof EndpointRegistry)['handoff']['opened']>;
type Ota = Check['openedOtas'][number];
const OTA: Record<Ota, string> = {
  traveloka: 'Traveloka',
  tiket: 'tiket.com',
  booking: 'Booking.com',
};
const checksKey = (tripId: string) => ['handoff', tripId];

/** Booking sites this traveler opened and has not told us about yet. */
export function useChecks() {
  const { id } = useTrip();
  return useQuery({
    queryKey: checksKey(id),
    queryFn: () => data().handoff.pending({ tripId: id }),
  });
}
async function closeCheck(tripId: string, checkId: string, outcome: 'resolved' | 'dismissed') {
  queryClient.setQueryData<Check[]>(checksKey(tripId), (old) =>
    old?.filter((c) => c.id !== checkId),
  );
  await data()
    .handoff.close({ checkId, outcome })
    .catch(() => void queryClient.invalidateQueries({ queryKey: checksKey(tripId) }));
}
const list = new Intl.ListFormat('en-GB');

/** Dates and people, ready to compare with the search on the other site. */
function facts(item: Item, people: number): string {
  const who = plural(people, 'traveler');
  if (item.type === 'stay' && item.startDate && item.endDate) {
    return `${dateSpan(item.startDate, item.endDate)}, ${plural(nightsOf(item), 'night')}, ${who}`;
  }
  const when = item.startDate && `${weekday(item.startDate)} ${dayMonth(item.startDate)}`;
  return [when, item.startTime, who].filter(Boolean).join(', ');
}

// --- leaving for a booking site --------------------------------------------------------------------

/** The stops that one booking pays for, in the order of the trip. */
function partsOf(doc: TripDocument, item: Item): Item[] {
  const booking = bookingOf(doc, item);
  if (!booking) return [item];
  return Object.values(doc.items)
    .filter((i) => i.type === item.type && i.bookingId === booking.id)
    .sort((a, b) => ((a.startDate ?? '') < (b.startDate ?? '') ? -1 : 1));
}

export function BookDialog() {
  const dialog = useDesk((s) => s.dialog);
  const { doc } = useTrip();
  const open = dialog?.kind === 'book';
  const item = open ? doc.items[dialog.itemId] : undefined;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && closeDialog()}
      title={open && dialog.fresh ? 'It is in your plan. Book it now?' : 'Book it'}
      description="Snaptrip does not sell anything. You book and pay on the site you choose."
    >
      {item && <Book item={item} />}
    </Dialog>
  );
}

function Book({ item }: { item: Item }) {
  const { id, doc, ledger } = useTrip();
  const booking = bookingOf(doc, item);
  const links = useQuery({
    queryKey: ['handoff-links', id, item.id, doc.version],
    queryFn: () => data().handoff.links({ tripId: id, itemId: item.id }),
  });
  const opened = useMutation({
    mutationFn: (ota: Ota) => data().handoff.opened({ tripId: id, itemId: item.id, ota }),
    onSuccess: (check) =>
      queryClient.setQueryData<Check[]>(checksKey(id), (old) => [
        ...(old ?? []).filter((c) => c.id !== check.id),
        check,
      ]),
  });
  const shown = partsOf(doc, item);
  // Booking.com is for places to stay; the other two sell both.
  const sites = links.data?.filter((l) => item.type === 'stay' || l.ota !== 'booking') ?? [];
  const filled = sites.some((l) => l.prefilled);
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg bg-mist px-3 py-2.5">
        <ul className="flex flex-col gap-2">
          {shown.map((i) => (
            <li key={i.id} className="flex items-center gap-2.5">
              <Obj name={i.type === 'stay' ? 'bed' : 'plane'} className="size-7 shrink-0" />
              <span className="min-w-0">
                <span className="block font-semibold">{i.label}</span>
                <span className="block text-sm text-slate">{facts(i, ledger.travelers)}</span>
              </span>
            </li>
          ))}
        </ul>
        {booking?.amountIdr != null && (
          <p className="mt-2 border-t border-ink/8 pt-2 text-sm">
            <span className="font-semibold">{formatIdr(booking.amountIdr)}</span> in your plan. The
            price there can be different.
          </p>
        )}
      </div>
      {links.isPending ? (
        <Skeleton className="h-24 rounded-lg" />
      ) : links.isError ? (
        <LoadFailed what="The booking sites" onRetry={() => void links.refetch()} />
      ) : (
        <ul className="flex flex-col gap-1.5">
          {sites.map((l) => (
            <li key={l.ota}>
              <a
                href={l.url}
                target="_blank"
                rel="noreferrer"
                onClick={() => {
                  opened.mutate(l.ota);
                  // The way back in is the question on the trip page.
                  closeDialog();
                }}
                className="flex min-h-11 items-center gap-2 rounded-lg px-3 font-semibold ring-1 ring-edge/45 transition-[background-color,box-shadow] ring-inset hover:bg-mist hover:ring-ink"
              >
                <span className="flex-1">
                  {l.prefilled ? 'Search on' : 'Open'} {OTA[l.ota]}
                </span>
                <ArrowSquareOutIcon weight="bold" className="size-4 text-slate" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-slate">
        {filled
          ? 'Your dates and travelers are filled in. '
          : 'Fill in the dates and travelers there yourself. '}
        When you come back, tell your plan what you booked.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {!filled && (
          <Button
            variant="soft"
            icon={<CopyIcon weight="bold" />}
            onClick={() => {
              const text = shown.map((i) => `${i.label}, ${facts(i, ledger.travelers)}`).join('\n');
              navigator.clipboard.writeText(text).then(
                () => toast('Trip details copied'),
                () => toast({ tone: 'problem', message: 'Your browser did not allow copying' }),
              );
            }}
          >
            Copy details
          </Button>
        )}
        <Button variant="soft" onClick={() => openDialog({ kind: 'booked', itemId: item.id })}>
          I already booked it
        </Button>
      </div>
    </div>
  );
}

// --- coming back -----------------------------------------------------------------------------------

/**
 * Asks once per return what happened on the booking site. Opening a site never counts as a purchase.
 */
export function ReturnCheck({ check, onLater }: { check: Check; onLater: () => void }) {
  const { id, doc } = useTrip();
  const item = doc.items[check.itemId];
  // Someone coming back may be anywhere on the page.
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    // Newer browsers return a promise here, which React would take for a cleanup.
    void box.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  if (!item) return null;
  return (
    <section
      ref={box}
      aria-label="After your visit to a booking site"
      className="mt-2.5 flex scroll-mt-18 flex-wrap items-center gap-x-2.5 gap-y-2 rounded-xl bg-paper py-2 pr-2 pl-3 shadow-card"
    >
      <Obj name={item.type === 'stay' ? 'bed' : 'plane'} className="size-7 shrink-0" />
      <p className="min-w-40 flex-1">
        <span className="block font-semibold">Did you book {bookingName(doc, item).short}?</span>
        <span className="block text-sm text-slate">
          You opened {list.format(check.openedOtas.map((o) => OTA[o]))}
        </span>
      </p>
      <span className="flex items-center gap-1.5 max-sm:w-full">
        <Button
          size="sm"
          onClick={() => openDialog({ kind: 'booked', itemId: item.id, checkId: check.id })}
        >
          I booked it
        </Button>
        <Button size="sm" variant="soft" onClick={onLater}>
          Still looking
        </Button>
        <IconButton
          label="Do not ask again"
          size="sm"
          className="max-sm:ml-auto"
          onClick={() => void closeCheck(id, check.id, 'dismissed')}
        >
          <XIcon weight="bold" />
        </IconButton>
      </span>
    </section>
  );
}

/** The open check to ask about now, or null. "Still looking" is quiet until the next return. */
export function useReturnCheck(): { check: Check | null; later: () => void } {
  const { doc } = useTrip();
  // A booking file or another device can have answered it already.
  const checks = useChecks().data?.filter((c) => {
    const item = doc.items[c.itemId];
    return item && !isBooked(bookingOf(doc, item));
  });
  const [asked, setAsked] = useState(true);
  useEffect(() => {
    // Shown on coming back to the tab, and after a reload.
    const back = () => document.visibilityState === 'visible' && setAsked(false);
    addEventListener('visibilitychange', back);
    addEventListener('focus', back);
    return () => {
      removeEventListener('visibilitychange', back);
      removeEventListener('focus', back);
    };
  }, []);
  const [loaded, setLoaded] = useState(false);
  if (!loaded && checks) {
    setLoaded(true);
    if (checks.length) setAsked(false);
  }
  return { check: asked ? null : (checks?.at(-1) ?? null), later: () => setAsked(true) };
}

/** Everything one booking pays for, by name: a return ticket is two flights. */
function bookingName(doc: TripDocument, item: Item) {
  const parts = partsOf(doc, item);
  const first = parts[0] ?? item;
  const both = parts.length > 1;
  const people = plural(computeLedger(doc).travelers, 'traveler');
  const there = first.label;
  return {
    both,
    title: both ? 'Your flights' : item.label,
    short: both ? 'your flights' : item.label,
    about: both ? `${there} and back, ${people}` : facts(item, computeLedger(doc).travelers),
  };
}

export function BookedDialog() {
  const dialog = useDesk((s) => s.dialog);
  const { doc } = useTrip();
  const open = dialog?.kind === 'booked';
  const item = open ? doc.items[dialog.itemId] : undefined;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && closeDialog()}
      title={item ? bookingName(doc, item).title : 'Your booking'}
      description={
        item
          ? `${bookingName(doc, item).about}. Write down what you paid or found.`
          : 'Write down what you paid or found.'
      }
    >
      {item && open && <BookedForm key={item.id} item={item} checkId={dialog.checkId ?? null} />}
    </Dialog>
  );
}

const ANSWERS: { value: PaymentStatus; label: string; detail: string }[] = [
  { value: 'paid', label: 'Paid', detail: 'It is booked and paid' },
  { value: 'booked_pay_later', label: 'Pay later', detail: 'It is booked, you pay later' },
  { value: 'unbooked', label: 'Not booked', detail: 'Only keep the price' },
];

/** Price and status by hand, for a booking made anywhere. */
export function BookedForm({
  item,
  checkId,
  attach = true,
}: {
  item: Item;
  checkId: string | null;
  /** Offers to read a confirmation file instead. */
  attach?: boolean;
}) {
  const { id, doc, edit } = useTrip();
  const booking = bookingOf(doc, item);
  const named = bookingName(doc, item);
  const checks = useChecks().data;
  const amount = useAmount(booking?.amountIdr ?? null, nightsOf(item));
  const [status, setStatus] = useState<PaymentStatus | null>(null);
  const [tried, setTried] = useState(false);
  const check = checkId ?? checks?.find((c) => c.itemId === item.id)?.id;
  const save = () => {
    setTried(true);
    if (!status || (amount.value === null && !amount.empty)) return amount.fail();
    const priced = amount.value !== null && amount.value !== booking?.amountIdr;
    const changed = status !== (booking?.paymentStatus ?? 'unbooked');
    if (priced || changed) {
      const done = edit(
        priceOps({ kind: 'item', item }, booking, {
          ...(priced && { amountIdr: amount.value }),
          ...(changed && { paymentStatus: status }),
        }),
        `${named.both ? 'Your flights' : item.label}: ${STATUS_LABELS[status].toLowerCase()}`,
      );
      if (!done) return;
    }
    if (check) {
      closeCheck(id, check, 'resolved').catch((error: unknown) =>
        toast({ message: errorText(error), tone: 'problem' }),
      );
    }
    closeDialog();
    toast({
      message:
        status === 'unbooked'
          ? `Price of ${named.short} saved`
          : `${named.both ? 'Both flights are' : `${item.label} is`} booked and locked`,
      key: 'trip',
    });
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {attach && (
        <button
          type="button"
          onClick={() => openDialog({ kind: 'proof', itemId: item.id })}
          className="flex items-center gap-2.5 rounded-lg bg-mist px-3 py-2.5 text-left transition-colors hover:bg-well"
        >
          <PaperclipIcon weight="bold" className="size-4 shrink-0" aria-hidden />
          <span>
            <span className="block font-semibold">Add the confirmation file</span>
            <span className="block text-sm text-slate">
              Dates, times and the price are read from it. You check them first.
            </span>
          </span>
        </button>
      )}
      <AmountField label="Total price" {...amount.field} />
      <fieldset>
        <legend className="text-sm font-semibold">Is it booked?</legend>
        <div className="mt-1.5 grid gap-1.5 sm:grid-cols-3">
          {ANSWERS.map((a) => (
            <ChoiceCard
              key={a.value}
              name="status"
              className="px-2.5! py-2!"
              checked={status === a.value}
              invalid={tried && !status}
              onChange={() => setStatus(a.value)}
            >
              <span className="block font-semibold">{a.label}</span>
              <span className="block text-xs text-slate">{a.detail}</span>
            </ChoiceCard>
          ))}
        </div>
        {tried && !status && (
          <p role="alert" className="mt-1.5 text-sm text-stop">
            Choose one, so your budget is right.
          </p>
        )}
      </fieldset>
      <Button type="submit">Save</Button>
    </form>
  );
}

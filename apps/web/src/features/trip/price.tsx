import {
  computeLedger,
  countTravelers,
  isOfferStale,
  parseIdr,
  type Booking,
  type Item,
  type PaymentStatus,
  type PriceUnit,
  type TransitLeg,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { useState, type ReactNode } from 'react';
import { newId } from '../../lib/data/client.js';
import { ago, formatIdr, nightsOf, plural, priceText } from '../../lib/format.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { Field, Input } from '../../ui/fields.js';
import { Popover } from '../../ui/overlay.js';
import { Segmented } from '../../ui/segmented.js';
import { useTrip } from './context.js';

export const STATUS_LABELS: Record<PaymentStatus, string> = {
  unbooked: 'Not booked',
  booked_pay_later: 'Pay later',
  paid: 'Paid',
};
const CATEGORY_OF: Record<Item['type'], Booking['category']> = {
  flight: 'flight',
  stay: 'stay',
  activity: 'activity',
  food: 'food',
  transfer: 'transport',
  note: 'other',
};

/** Where the amount comes from, in the traveler's words. */
export function sourceText(booking: Booking, now: string, doc?: TripDocument): string {
  const wrong = doc && wrongFareOf(doc, booking);
  if (wrong) return wrong;
  switch (booking.priceSource) {
    case 'ai_estimate':
      return 'Estimate';
    case 'kiwi_quote':
      if (booking.paymentStatus !== 'unbooked') return 'Fare you picked';
      return booking.capturedAt
        ? `Live fare, ${ago(booking.capturedAt, Date.parse(now))}`
        : 'Live fare';
    case 'user_edited':
      return 'Your price';
    case 'proof_extracted':
      return 'From your booking';
  }
}
/** The search a fare came from, when it was for other dates or other people. */
const outdatedOffer = (doc: TripDocument, booking: Booking) => {
  const offer = booking.offerRef ? doc.offers[booking.offerRef] : undefined;
  return booking.paymentStatus === 'unbooked' &&
    booking.priceSource === 'kiwi_quote' &&
    offer?.outdated
    ? offer
    : null;
};
/** Why the fare in the plan is not the price of this trip any more. */
export function wrongFareOf(doc: TripDocument, booking: Booking): string | null {
  const asked = outdatedOffer(doc, booking);
  if (!asked) return null;
  return asked.travelers !== countTravelers(doc)
    ? `Fare for ${plural(asked.travelers, 'traveler')}`
    : 'Fare for other dates';
}
/** What is wrong with a total that has a fare for other people or dates in it. */
export function wrongFare(doc: TripDocument): string | null {
  const offer = Object.values(doc.bookings)
    .map((b) => outdatedOffer(doc, b))
    .find(Boolean);
  if (!offer) return null;
  return offer.travelers !== countTravelers(doc)
    ? `Flights priced for ${offer.travelers}`
    : 'Flights priced for other dates';
}
export const isStaleFare = (booking: Booking, now: string, doc?: TripDocument) =>
  (doc !== undefined && outdatedOffer(doc, booking) !== null) ||
  (booking.priceSource === 'kiwi_quote' &&
    booking.paymentStatus === 'unbooked' &&
    booking.capturedAt !== null &&
    isOfferStale({ capturedAt: booking.capturedAt, outdated: false }, now));

type Target =
  | { kind: 'item'; item: Item }
  | { kind: 'leg'; leg: Pick<TransitLeg, 'fromItemId' | 'toItemId'>; title: string };

/** Ops that give a stop or ride its price, creating the booking it needs. */
export function priceOps(
  target: Target,
  booking: Booking | null,
  patch: Pick<Extract<TripOp, { type: 'upsert_booking' }>['patch'], 'amountIdr' | 'paymentStatus'>,
): TripOp[] {
  if (booking) return [{ type: 'upsert_booking', bookingId: booking.id, patch }];
  const bookingId = newId('booking');
  const title = target.kind === 'item' ? target.item.label : target.title;
  const category = target.kind === 'item' ? CATEGORY_OF[target.item.type] : 'transport';
  return [
    { type: 'upsert_booking', bookingId, patch: { title, category, ...patch } },
    {
      type: 'link_booking',
      target:
        target.kind === 'item'
          ? { kind: 'item', itemId: target.item.id }
          : {
              kind: 'leg',
              fromItemId: target.leg.fromItemId,
              toItemId: target.leg.toItemId,
            },
      bookingId,
    },
  ];
}

const WHY: Record<Extract<ReturnType<typeof parseIdr>, { ok: false }>['reason'], string> = {
  EMPTY: 'Enter an amount',
  UNREADABLE: 'Write an amount such as 850rb or 1.250.000',
  NIGHTS_REQUIRED: 'This booking has no number of nights. Enter the total',
  TOO_LARGE: 'That amount is too large',
};

/** Reads "850rb/org" the way it was meant and says so before anything is saved. */
export function AmountField({
  label,
  text,
  onText,
  unit,
  onUnit,
  nights,
  confirmed,
  onConfirmed,
  tried,
  autoFocus,
}: {
  label: string;
  text: string;
  onText: (text: string) => void;
  unit: PriceUnit;
  onUnit: (unit: PriceUnit) => void;
  nights: number;
  confirmed: boolean;
  onConfirmed: (confirmed: boolean) => void;
  tried: boolean;
  autoFocus?: boolean;
}) {
  const { doc } = useTrip();
  const people = computeLedger(doc).travelers;
  const parsed = parseIdr(text, {
    travelers: people,
    ...(nights > 0 && { nights }),
    defaultUnit: unit,
  });
  const units: { value: PriceUnit; label: string }[] = [
    { value: 'total', label: 'Total' },
    ...(people > 1 ? [{ value: 'per_person' as const, label: 'Per person' }] : []),
    ...(nights > 0 ? [{ value: 'per_night' as const, label: 'Per night' }] : []),
  ];
  // "850rb/org" names its own unit, so the switch follows the text.
  const read: PriceUnit = !parsed.ok
    ? unit
    : parsed.perPerson
      ? 'per_person'
      : parsed.perNight
        ? 'per_night'
        : 'total';
  return (
    <div className="flex flex-col gap-2">
      <Field
        label={label}
        error={!parsed.ok && (tried || parsed.reason !== 'EMPTY') ? WHY[parsed.reason] : undefined}
        hint={
          !parsed.ok
            ? 'For example 850rb, 1,2jt or 425rb/org'
            : // An amount written out in full needs no explaining.
              read === 'total' && text.trim() === formatIdr(parsed.amountIdr)
              ? undefined
              : parsed.interpretation
        }
      >
        {(props) => (
          <Input
            {...props}
            autoFocus={autoFocus}
            inputMode="text"
            autoComplete="off"
            placeholder="Rp"
            value={text}
            onChange={(e) => {
              onText(e.target.value);
              onConfirmed(false);
            }}
          />
        )}
      </Field>
      {units.length > 1 && (
        <Segmented
          label="The amount is"
          size="sm"
          value={read}
          options={units}
          onChange={(next) => {
            onText(text.replace(/\s*(\/|per\b).*$/i, ''));
            onUnit(next);
          }}
        />
      )}
      {parsed.ok && parsed.needsConfirmation && !confirmed && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-warn-wash px-2.5 py-2 text-sm">
          <span className="w-full font-medium">Is this the full amount?</span>
          {parsed.suggestionIdr !== null && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                onUnit('total');
                onText(formatIdr(parsed.suggestionIdr!));
              }}
            >
              {formatIdr(parsed.suggestionIdr)}
            </Button>
          )}
          <Button size="sm" variant="quiet" onClick={() => onConfirmed(true)}>
            {formatIdr(parsed.amountIdr)} is right
          </Button>
        </div>
      )}
    </div>
  );
}

/** State of one amount entry, and the value once it can be trusted. */
export function useAmount(initial: number | null, nights: number) {
  const { ledger } = useTrip();
  const [text, onText] = useState(initial === null ? '' : formatIdr(initial));
  const [unit, onUnit] = useState<PriceUnit>('total');
  const [confirmed, onConfirmed] = useState(false);
  const [tried, setTried] = useState(false);
  const parsed = parseIdr(text, {
    travelers: ledger.travelers,
    ...(nights > 0 && { nights }),
    defaultUnit: unit,
  });
  const value = parsed.ok && (!parsed.needsConfirmation || confirmed) ? parsed.amountIdr : null;
  return {
    value,
    empty: text.trim() === '',
    fail: () => setTried(true),
    field: { text, onText, unit, onUnit, nights, confirmed, onConfirmed, tried },
  };
}

function PriceForm({
  target,
  booking,
  nights,
  onDone,
}: {
  target: Target;
  booking: Booking | null;
  nights: number;
  onDone: () => void;
}) {
  const { edit } = useTrip();
  const amount = useAmount(booking?.amountIdr ?? null, nights);
  const [status, setStatus] = useState<PaymentStatus>(booking?.paymentStatus ?? 'unbooked');
  const name = target.kind === 'item' ? target.item.label : target.title;
  const save = () => {
    const priceChanged = amount.value !== null && amount.value !== booking?.amountIdr;
    const statusChanged = status !== (booking?.paymentStatus ?? 'unbooked');
    // A status can change while the price is still unknown.
    if (amount.value === null && !(amount.empty && statusChanged)) return amount.fail();
    if (priceChanged || statusChanged) {
      edit(
        priceOps(target, booking, {
          ...(priceChanged && { amountIdr: amount.value }),
          ...(statusChanged && { paymentStatus: status }),
        }),
        priceChanged ? `Price of ${name}` : `${name} is ${STATUS_LABELS[status].toLowerCase()}`,
      );
    }
    onDone();
  };
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <AmountField
        label={booking?.title ?? name}
        autoFocus={!matchMedia('(pointer: coarse)').matches}
        {...amount.field}
      />
      {booking?.originalAmount != null && booking.amountIdr === null && (
        <p className="text-sm text-slate">
          The booking says {booking.originalCurrency} {booking.originalAmount}. Enter what was
          charged in rupiah.
        </p>
      )}
      <Segmented
        label="Payment"
        size="sm"
        fill
        value={status}
        options={(Object.keys(STATUS_LABELS) as PaymentStatus[]).map((value) => ({
          value,
          label: STATUS_LABELS[value],
        }))}
        onChange={setStatus}
      />
      <Button type="submit" size="sm">
        Save price
      </Button>
    </form>
  );
}

/** A price that opens its editor in place. */
export function PriceButton({
  target,
  booking,
  className,
  children,
}: {
  target: Target;
  booking: Booking | null;
  className?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const name = target.kind === 'item' ? target.item.label : target.title;
  const nights = target.kind === 'item' ? nightsOf(target.item) : 0;
  const amount = booking?.amountIdr ?? null;
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="end"
      label={`Price of ${name}`}
      trigger={
        <button
          type="button"
          aria-label={
            amount === null ? `Add a price for ${name}` : `Change price: ${priceText(amount)}`
          }
          className={cx(
            'hit rounded-sm px-1.5 py-1 font-semibold whitespace-nowrap transition-colors hover:bg-well data-[state=open]:bg-well',
            className,
          )}
        >
          {children ?? (amount === null ? 'Add price' : priceText(amount))}
        </button>
      }
    >
      <PriceForm target={target} booking={booking} nights={nights} onDone={() => setOpen(false)} />
    </Popover>
  );
}

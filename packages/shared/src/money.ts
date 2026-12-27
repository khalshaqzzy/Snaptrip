import { isBooked } from './schedule.js';
import type { Booking, TripDocument } from './trip.js';

export interface Ledger {
  projectedIdr: number;
  paidIdr: number;
  /** null when the trip has no target budget. */
  remainingIdr: number | null;
  perPersonIdr: number;
  travelers: number;
  /** Bookings left out of every total because they have no IDR amount. */
  unpricedBookingIds: string[];
  /** The unpriced bookings that carry a foreign amount waiting for the charged IDR value. */
  foreignBookingIds: string[];
  byCategory: Partial<Record<Booking['category'], number>>;
}

export function countTravelers(doc: TripDocument): number {
  const { adults, children, infants } = doc.brief.travelers.value;
  return adults + children + infants;
}

/** Rooms a group needs when two share one. */
export const roomsFor = (doc: Pick<TripDocument, 'brief'>): number => {
  const { adults, children } = doc.brief.travelers.value;
  return Math.max(1, Math.ceil((adults + children) / 2));
};

/** What a kind of place costs for the whole stay. Rounded: an estimate should not look exact. */
export const stayEstimateIdr = (
  option: { nightlyMinIdr: number; nightlyMaxIdr: number },
  nights: number,
  rooms: number,
): number =>
  Math.round((((option.nightlyMinIdr + option.nightlyMaxIdr) / 2) * nights * rooms) / 10_000) *
  10_000;

/**
 * The bookings a trip pays for. A price that only belongs to stops without a day is an idea, not a
 * cost, until it is booked.
 */
export function countedBookings(doc: TripDocument): Booking[] {
  const items = Object.values(doc.items);
  const onLeg = new Set(Object.values(doc.legs).map((l) => l.bookingId));
  return Object.values(doc.bookings).filter((b) => {
    if (isBooked(b) || onLeg.has(b.id)) return true;
    const linked = items.filter((i) => i.bookingId === b.id);
    return !linked.length || linked.some((i) => i.dayId !== null);
  });
}

export function computeLedger(doc: TripDocument): Ledger {
  const ledger: Ledger = {
    projectedIdr: 0,
    paidIdr: 0,
    remainingIdr: null,
    perPersonIdr: 0,
    travelers: countTravelers(doc),
    unpricedBookingIds: [],
    foreignBookingIds: [],
    byCategory: {},
  };
  for (const booking of countedBookings(doc)) {
    if (booking.amountIdr === null) {
      ledger.unpricedBookingIds.push(booking.id);
      if (booking.originalAmount !== null) ledger.foreignBookingIds.push(booking.id);
      continue;
    }
    ledger.projectedIdr += booking.amountIdr;
    if (booking.paymentStatus === 'paid') ledger.paidIdr += booking.amountIdr;
    ledger.byCategory[booking.category] =
      (ledger.byCategory[booking.category] ?? 0) + booking.amountIdr;
  }
  const budget = doc.brief.targetBudgetIdr.value;
  if (budget !== null) ledger.remainingIdr = budget - ledger.projectedIdr;
  ledger.perPersonIdr = Math.round(ledger.projectedIdr / ledger.travelers);
  return ledger;
}

export function formatIdr(amount: number): string {
  const digits = Math.abs(amount)
    .toString()
    .replace(/\B(?=(\d{3})+$)/g, '.');
  // The sign and the number stay on one line.
  return `${amount < 0 ? '-' : ''}Rp\u00a0${digits}`;
}

export type PriceUnit = 'total' | 'per_person' | 'per_night';
export interface IdrParseContext {
  travelers: number;
  /** Nights covered by the booking, when it is a stay. */
  nights?: number;
  /** Unit toggle value used when the text names no unit. */
  defaultUnit?: PriceUnit;
}
export type IdrParseResult =
  | {
      ok: true;
      amountIdr: number;
      perPerson: boolean;
      perNight: boolean;
      /** True when the value must be confirmed before it is committed. */
      needsConfirmation: boolean;
      /** A likelier reading of a suspiciously low number. */
      suggestionIdr: number | null;
      interpretation: string;
    }
  | { ok: false; reason: 'EMPTY' | 'UNREADABLE' | 'NIGHTS_REQUIRED' | 'TOO_LARGE' };

const SCALES: Record<string, number> = {
  rb: 1e3,
  ribu: 1e3,
  k: 1e3,
  jt: 1e6,
  juta: 1e6,
  mio: 1e6,
  miliar: 1e9,
  milyar: 1e9,
};
const PER_PERSON = /\s*(?:\/|per\s*)\s*(?:org|orang|pax|person|people|p)(?![a-z])/;
const PER_NIGHT = /\s*(?:\/|per\s*)\s*(?:malam|mlm|night|nights|n)(?![a-z])/;
const MULTIPLIER = /\s*(?:x|×|\*)\s*(\d{1,2})(?!\d)/;
const LOW_AMOUNT_IDR = 10_000;
const MAX_AMOUNT_IDR = 100_000_000_000;

function readNumber(text: string, scaled: boolean): { value: number; ambiguous: boolean } | null {
  if (/^\d+$/.test(text)) return { value: Number(text), ambiguous: false };
  // "1.250jt" can mean 1.25 or 1,250 million, so it is read as a decimal and confirmed.
  if (scaled && /^\d{1,3}[.,]\d{1,3}$/.test(text)) {
    return { value: Number(text.replace(',', '.')), ambiguous: /[.,]\d{3}$/.test(text) };
  }
  if (/^\d{1,3}(\.\d{3})+(,00?)?$/.test(text)) {
    return { value: Number(text.replace(/,00?$/, '').replaceAll('.', '')), ambiguous: false };
  }
  if (/^\d{1,3}(,\d{3})+(\.00?)?$/.test(text)) {
    return { value: Number(text.replace(/\.00?$/, '').replaceAll(',', '')), ambiguous: false };
  }
  return null;
}

/** Reads IDR shorthand such as `850rb`, `1,25jt/org`, `500rb x2` or `850rb/malam`. */
export function parseIdr(input: string, ctx: IdrParseContext): IdrParseResult {
  let text = input.trim().toLowerCase();
  if (!text) return { ok: false, reason: 'EMPTY' };

  let perPerson = PER_PERSON.test(text);
  let perNight = PER_NIGHT.test(text);
  text = text.replace(PER_PERSON, ' ').replace(PER_NIGHT, ' ');
  const multiplier = MULTIPLIER.exec(text)?.[1];
  text = text.replace(MULTIPLIER, ' ');
  if (!perPerson && !perNight && multiplier === undefined) {
    perPerson = ctx.defaultUnit === 'per_person';
    perNight = ctx.defaultUnit === 'per_night';
  }

  const match = /^(?:rp\.?|idr)?\s*([\d.,]+)\s*([a-z]*)\s*(?:rp|idr)?$/.exec(text.trim());
  if (!match) return { ok: false, reason: 'UNREADABLE' };
  const suffix = match[2]!;
  const isCurrencySuffix = suffix === 'rp' || suffix === 'idr' || suffix === '';
  const scale = isCurrencySuffix ? 1 : SCALES[suffix];
  if (scale === undefined) return { ok: false, reason: 'UNREADABLE' };
  const number = readNumber(match[1]!, scale > 1);
  if (!number) return { ok: false, reason: 'UNREADABLE' };

  if (perNight && !ctx.nights) return { ok: false, reason: 'NIGHTS_REQUIRED' };
  // An explicit multiplier states the head count, so it replaces the party size.
  const people = multiplier !== undefined ? Number(multiplier) : perPerson ? ctx.travelers : 1;
  if (people === 0) return { ok: false, reason: 'UNREADABLE' };
  const nights = perNight ? ctx.nights! : 1;
  const unit = Math.round(number.value * scale);
  const amountIdr = unit * people * nights;
  if (amountIdr > MAX_AMOUNT_IDR) return { ok: false, reason: 'TOO_LARGE' };

  const low = scale === 1 && unit < LOW_AMOUNT_IDR;
  const party = `${ctx.travelers} ${ctx.travelers === 1 ? 'person' : 'people'}`;
  const parts = [
    people > 1 ? `${people} ×` : '',
    people > 1 || nights > 1 ? formatIdr(unit) : '',
    nights > 1 ? `× ${nights} nights` : '',
  ].filter(Boolean);
  return {
    ok: true,
    amountIdr,
    perPerson: perPerson || multiplier !== undefined,
    perNight,
    needsConfirmation: low || number.ambiguous,
    suggestionIdr: low && unit > 0 ? amountIdr * 1000 : null,
    interpretation:
      `${formatIdr(amountIdr)} total for ${party}` + (parts.length ? ` (${parts.join(' ')})` : ''),
  };
}

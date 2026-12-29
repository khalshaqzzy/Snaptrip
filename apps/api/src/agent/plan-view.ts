import {
  lacksFlight,
  bookingOf,
  computeLedger,
  daysBetween,
  formatIdr,
  isOfferStale,
  itemDurationMin,
  itemsInDay,
  ridesCost,
  type BriefKey,
  type EphemeralLiveContext,
  type Item,
  type Offer,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { stateOf } from './findings.js';
import type { Names } from './names.js';

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
export const dayOfWeek = (date: string) => weekday.format(new Date(`${date}T00:00:00Z`));

/** The whole plan in short lines. It names stops by their short names and holds nothing of Google. */
export function planForModel(doc: TripDocument, names: Names, now: string): string {
  const { brief } = doc;
  const how = (key: BriefKey) => (brief[key].provenance === 'stated' ? 'stated' : 'assumed');
  const dates = brief.dates.value;
  const { adults, children, infants, partly } = brief.travelers.value;
  const party = [
    `${adults} adults`,
    ...(children ? [`${children} children`] : []),
    ...(infants ? [`${infants} infants`] : []),
    ...(partly ?? []).map(
      (p) =>
        `${p.people} of them only from Day ${p.fromDay}${p.toDay ? ` to Day ${p.toDay}` : ' on'}`,
    ),
  ].join(', ');
  const facts = [
    `title: ${quote(brief.title.value)}`,
    `from: ${brief.origin.value ? `${quote(brief.origin.value)} (${how('origin')})` : 'not known'}`,
    `to: ${brief.destinations.value.length ? `${brief.destinations.value.map(quote).join(', ')} (${how('destinations')})` : 'not known'}`,
    `dates: ${dates ? `${dates.startDate} to ${dates.endDate}, ${doc.days.length} days (${how('dates')})` : 'not known'}`,
    `travelers: ${party} (${how('travelers')})`,
    `budget: ${brief.targetBudgetIdr.value === null ? 'none' : `${formatIdr(brief.targetBudgetIdr.value)} for everyone (${how('targetBudgetIdr')})`}`,
    `pace: ${brief.pace.value} (${how('pace')})`,
    `interests: ${brief.interests.value.map(quote).join(', ') || 'none named'} (${how('interests')})`,
    `getting around: ${brief.transportPreference.value} (${how('transportPreference')})`,
    `time zone: ${brief.timeZone.value}`,
  ];
  const days = doc.days.map((day, i) => {
    const mode = day.transportMode ? `, by ${day.transportMode}` : '';
    const stops = itemsInDay(doc, day.id).map((item) => `  ${stopForModel(doc, item, names)}`);
    return [
      `Day ${i + 1}, ${dayOfWeek(day.date)} ${day.date}${mode}:`,
      ...(stops.length ? stops : ['  (empty)']),
    ].join('\n');
  });
  const ideas = itemsInDay(doc, null).map((item) => `  ${stopForModel(doc, item, names)}`);
  const rides = Object.values(doc.legs)
    .filter((leg) => doc.items[leg.fromItemId] && doc.items[leg.toItemId])
    .map((leg) => {
      const custom = leg.customDurationMin ? ` ${leg.customDurationMin} min` : '';
      const by = leg.manual ? ' (chosen by the traveler)' : '';
      return `  ${names.stop(leg.fromItemId)} to ${names.stop(leg.toItemId)}: ${leg.mode}${custom}${by}`;
    });
  const offers = Object.values(doc.offers).filter((o) => !o.outdated && !isOfferStale(o, now));
  return [
    ...facts,
    `money: ${moneyForModel(doc)}`,
    ...days,
    ...(ideas.length ? ['Ideas without a day:', ...ideas] : []),
    ...(rides.length ? ['Rides with a chosen way:', ...rides] : []),
    ...(offers.length
      ? ['Fares found lately:', ...offers.map((o) => `  ${offerForModel(o, names)}`)]
      : []),
  ].join('\n');
}

/** What the plan costs, in the words Koper may repeat. */
export function moneyForModel(doc: TripDocument): string {
  const ledger = computeLedger(doc);
  return [
    `planned ${formatIdr(ledger.projectedIdr)}`,
    `paid ${formatIdr(ledger.paidIdr)}`,
    ...(ledger.remainingIdr === null
      ? []
      : ledger.remainingIdr < 0
        ? [`${formatIdr(-ledger.remainingIdr)} over the budget`]
        : [
            `${formatIdr(ledger.remainingIdr)} left${lacksFlight(doc) ? ' before flights: none is in the plan, so never name what is left without saying that flights come on top' : ''}`,
          ]),
    `${formatIdr(ledger.perPersonIdr)} per person`,
    ...Object.entries(ledger.byCategory).map(([name, idr]) => `${name} ${formatIdr(idr)}`),
  ].join(', ');
}

/** Whether the rides still fit in what is left. Their prices follow from Google's distances, so they stay here. */
export function ridesForModel(doc: TripDocument, live: EphemeralLiveContext): string {
  const { remainingIdr } = computeLedger(doc);
  const rides = ridesCost(doc, live);
  if (!rides) return 'none that cost anything';
  const open = rides.unknown ? `; ${rides.unknown} of them have no price yet` : '';
  if (!rides.maxIdr) return 'paid on the way, not in the sums, prices not known';
  const fit =
    remainingIdr === null || remainingIdr < 0
      ? ''
      : rides.maxIdr > remainingIdr
        ? ', and they may cost more than what is left of the budget'
        : ', and they fit in what is left of the budget';
  return `paid on the way, not in the sums${fit}${open}`;
}

export function stopForModel(doc: TripDocument, item: Item, names: Names): string {
  const booking = bookingOf(doc, item);
  const length = item.type === 'stay' ? null : itemDurationMin(item);
  const when =
    item.type === 'stay'
      ? [
          item.startTime ? `check-in ${item.startTime}` : 'check-in time open',
          ...(item.startDate && item.endDate
            ? [`${daysBetween(item.startDate, item.endDate)} nights`]
            : []),
          ...(booking?.rooms ? [booking.rooms === 1 ? '1 room' : `${booking.rooms} rooms`] : []),
        ]
      : [
          item.startTime
            ? item.type === 'flight' && item.endTime
              ? `${item.startTime} to ${item.endTime} (local times)`
              : item.startTime
            : 'no time',
          ...(length !== null && item.type !== 'flight' ? [`${length} min`] : []),
        ];
  // A price on two flights is one price, so it says whose it is.
  const shared = booking
    ? Object.values(doc.items).filter((i) => i.bookingId === booking.id && i.id !== item.id)
    : [];
  const source = {
    ai_estimate: 'estimate',
    kiwi_quote: 'live fare',
    user_edited: 'typed by the traveler',
    proof_extracted: 'from a booking file',
  };
  const price = !booking
    ? 'no price'
    : booking.amountIdr === null
      ? 'price open'
      : `${formatIdr(booking.amountIdr)} ${source[booking.priceSource]}${booking.per === 'group' && booking.priceSource === 'ai_estimate' ? ' for the group' : ''}${shared.length ? `, one price with ${shared.map((i) => names.stop(i.id)).join(', ')}` : ''}`;
  const flight = item.flight
    ? [
        `${item.flight.from} to ${item.flight.to}`,
        ...(item.flight.number ? [item.flight.number] : []),
      ]
    : [];
  return [
    `${names.stop(item.id)} ${item.type} ${quote(item.label)}`,
    ...when,
    ...flight,
    price,
    ...stateOf(doc, item.id),
    ...(item.notes ? [`note: ${quote(item.notes.slice(0, 200))}`] : []),
  ].join('; ');
}

export function offerForModel(offer: Offer, names: Names): string {
  const way = (segments: Offer['outbound']) => {
    const [first, last] = [segments[0]!, segments.at(-1)!];
    const next = last.arriveDate === first.departDate ? '' : ` on ${last.arriveDate}`;
    const stops = segments.length === 1 ? 'direct' : `${segments.length - 1} stops`;
    return `${first.from} ${first.departTime} to ${last.to} ${last.arriveTime}${next}, ${quote(first.carrier)}, ${stops}`;
  };
  return [
    `${names.offer(offer)} ${formatIdr(offer.amountIdr)} for all ${offer.travelers}`,
    `out ${way(offer.outbound)}`,
    ...(offer.inbound.length ? [`back ${way(offer.inbound)}`] : []),
    offer.checkedBags ? `${offer.checkedBags} checked bags` : 'no checked bag',
  ].join('; ');
}

/** Text of the traveler or of a published trip. Quotes and line breaks could fake our own lines. */
export const quote = (text: string) => JSON.stringify(text.replace(/\s+/g, ' ').trim());

/** Operations in a few words, for a proposal that was declined or an edit made by hand. */
export function opsInWords(doc: TripDocument, ops: TripOp[], names: Names): string {
  const words = ops.map((op) => {
    const what = op.type.replace('_', ' ');
    if ('itemId' in op && doc.items[op.itemId]) {
      return `${what} (${stopForModel(doc, doc.items[op.itemId]!, names)})`;
    }
    if (op.type === 'set_meta') return `new ${Object.keys(op.patch).join(', ')}`;
    if (op.type === 'upsert_booking') {
      const item = Object.values(doc.items).find((i) => i.bookingId === op.bookingId);
      return `new price${item ? ` of ${names.stop(item.id)}` : ''}`;
    }
    return what;
  });
  return [...new Set(words)].join('; ');
}

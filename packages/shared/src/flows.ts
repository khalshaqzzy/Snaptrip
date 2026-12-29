import type { z } from 'zod';
import { SnaptripError, type ModePreference, type TravelMode } from './common.js';
import { createTrip } from './document.js';
import { applyOps } from './apply.js';
import { airportForCity, airportLocation, airportZone, isIndonesianZone } from './geography.js';
import { computeLedger, formatIdr } from './money.js';
import { countTravelers } from './party.js';
import type { TripOp } from './ops.js';
import {
  bookingOf,
  deriveLegs,
  isBooked,
  isProtected,
  itemsInDay,
  timedItems,
  type DerivedLeg,
} from './schedule.js';
import { addDays, fromInstant, itemDurationMin, itemStart, MINUTE_MS, toInstant } from './time.js';
import { AIRPORT_BUFFERS_MIN, distanceKm, resolveMode } from './transport.js';
import type {
  ExtractedBookingSchema,
  PublicStorySnapshot,
  RemixSetupSchema,
  StoryPhotoSchema,
  TripSetup,
} from './social.js';
import type { BriefKey, Item, Offer, PaymentStatus, TripDocument } from './trip.js';

// Multi-step rules shared by the mock provider and the API, so both build identical ops.

export type ExtractedBooking = z.infer<typeof ExtractedBookingSchema>;
export type StoryPhoto = z.infer<typeof StoryPhotoSchema>;
export type RemixSetup = z.infer<typeof RemixSetupSchema>;

/** From the first departure to the last landing, both ways together. */
const minutesUnderway = (offer: Offer): number =>
  [offer.outbound, offer.inbound].reduce((sum, way) => {
    const [first, last] = [way[0], way.at(-1)];
    if (!first || !last) return sum;
    const at = (date: string, time: string, code: string) =>
      toInstant(date, time, airportZone(code) ?? 'UTC');
    const ends = at(last.arriveDate, last.arriveTime, last.to);
    return sum + (ends - at(first.departDate, first.departTime, first.from)) / MINUTE_MS;
  }, 0);

/**
 * The cheapest first, but never a fare in front of one that costs nearly the same and saves half a
 * day of travel.
 */
export function sensibleOrder(offers: readonly Offer[]): Offer[] {
  const rank = new Map(
    offers.map((offer) => {
      const better = offers.filter(
        (o) =>
          o.amountIdr <= offer.amountIdr * 1.03 &&
          minutesUnderway(o) <= minutesUnderway(offer) - 6 * 60,
      );
      return [offer, Math.max(offer.amountIdr, ...better.map((o) => o.amountIdr + 1))];
    }),
  );
  return [...offers].sort((a, b) => rank.get(a)! - rank.get(b)! || a.amountIdr - b.amountIdr);
}

/** Items an extracted booking may belong to, best match first. */
export function matchProofItems(doc: TripDocument, booking: ExtractedBooking): string[] {
  const type = booking.ride
    ? 'transfer'
    : booking.category === 'flight' || booking.category === 'stay'
      ? booking.category
      : null;
  const dates = new Set([
    ...booking.segments.map((s) => s.departDate),
    booking.stay?.checkIn,
    booking.ride?.departDate,
  ]);
  const score = (item: Item) => {
    const route = booking.segments.some(
      (s) => item.flight?.from === s.from && item.flight.to === s.to,
    );
    const { stay } = booking;
    const nights =
      stay && item.startDate && item.endDate
        ? item.startDate < stay.checkOut && item.endDate > stay.checkIn
        : false;
    return (
      (route ? 2 : 0) + (nights ? 1 : 0) + (item.startDate && dates.has(item.startDate) ? 1 : 0)
    );
  };
  return Object.values(doc.items)
    .filter(
      (i) =>
        i.type !== 'note' && (type ? i.type === type : i.type !== 'flight' && i.type !== 'stay'),
    )
    .map((item) => ({ item, score: score(item) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || (a.item.id < b.item.id ? -1 : 1))
    .map((c) => c.item.id);
}

/**
 * One item per flight of the booking (or one for a stay), in order. Null when the plan has no item
 * for each of them, so the booking is added as new instead of being forced onto the wrong stops.
 */
export function proofItems(
  doc: TripDocument,
  booking: ExtractedBooking,
  candidates: readonly string[],
): string[] | null {
  const items = candidates.flatMap((id) => doc.items[id] ?? []);
  if (!booking.segments.length) return items[0] ? [items[0].id] : null;
  const taken: string[] = [];
  for (const segment of booking.segments) {
    const fits = (item: Item) =>
      item.flight
        ? item.flight.from === segment.from && item.flight.to === segment.to
        : item.startDate === segment.departDate;
    const match = items.find((item) => !taken.includes(item.id) && fits(item));
    if (!match) return null;
    taken.push(match.id);
  }
  return taken;
}

/** Ops that commit a confirmed proof. They must run as the user. */
export function proofConfirmOps(
  doc: TripDocument,
  booking: ExtractedBooking,
  input: {
    paymentStatus: Exclude<PaymentStatus, 'unbooked'>;
    itemIds: string[] | null;
    amountIdr: number | null;
    documentId: string;
    newId: () => string;
    /** The hotel of the file on the map, where it was found. */
    placeId?: string | null;
  },
): TripOp[] {
  const slots = booking.segments.length || 1;
  if (input.itemIds && input.itemIds.length !== slots) {
    throw new SnaptripError('VALIDATION', `Choose ${slots} trip item(s) for this booking`);
  }
  const title = booking.provider || 'Booking';
  const ids = input.itemIds ?? Array.from({ length: slots }, () => input.newId());
  const placed: Placed[] = Object.values(doc.items);
  const ops: TripOp[] = ids.flatMap((itemId, i): TripOp | TripOp[] => {
    const segment = booking.segments[i];
    const patch = segment ? segmentFields(segment, title) : otherFields(doc, booking);
    if (input.itemIds) {
      // The hotel on the file is where the traveler sleeps, whatever the plan called it before.
      const renamed = booking.stay && !segment && doc.items[itemId]?.label !== title;
      return [
        {
          type: 'update_item',
          itemId,
          patch: { ...patch, ...(renamed && { label: title, placeId: input.placeId ?? null }) },
        },
        ...(segment
          ? inOrder(doc, itemId, segment)
          : booking.ride
            ? inOrder(doc, itemId, booking.ride)
            : patch.startDate
              ? inOrder(doc, itemId, {
                  departDate: patch.startDate,
                  departTime: patch.startTime ?? doc.items[itemId]?.startTime ?? '14:00',
                })
              : []),
      ];
    }
    const dayId = doc.days.find((d) => d.date === patch.startDate)?.id ?? null;
    const type = segment
      ? 'flight'
      : booking.stay
        ? 'stay'
        : booking.ride
          ? 'transfer'
          : 'activity';
    const { ride } = booking;
    const label = ride ? `${title} ${ride.from} → ${ride.to}`.slice(0, 200) : title;
    const start =
      patch.startDate && patch.startTime ? `${patch.startDate}T${patch.startTime}` : null;
    const after = start && dayId ? lastBefore(placed, dayId, start) : undefined;
    placed.push({
      id: itemId,
      dayId,
      startDate: patch.startDate ?? null,
      startTime: patch.startTime ?? null,
    });
    return {
      type: 'add_item',
      itemId,
      dayId,
      ...(after !== undefined && { afterItemId: after }),
      item: {
        type,
        label,
        ...patch,
        ...(booking.stay && input.placeId && { placeId: input.placeId }),
      },
    };
  });
  const isIdr = booking.currency === 'IDR' && booking.total !== null;
  const amountIdr = input.amountIdr ?? (isIdr ? Math.round(booking.total!) : null);
  const foreign = booking.currency !== null && booking.currency !== 'IDR' && booking.total !== null;
  const { bookingId: existing, left } = coveredBooking(doc, input.itemIds ?? []);
  const bookingId = existing ?? input.newId();
  // The file says nothing about the other half of a return fare, so that is not paid by it. It comes
  // off first, or it would be locked together with what is paid.
  for (const { id: itemId } of left) {
    ops.push({ type: 'link_booking', target: { kind: 'item', itemId }, bookingId: null });
  }
  ops.push({
    type: 'upsert_booking',
    bookingId,
    fromProof: true,
    patch: {
      title,
      category: booking.category,
      paymentStatus: input.paymentStatus,
      confirmationMasked: booking.confirmationMasked,
      documentId: input.documentId,
      amountIdr,
      ...(foreign && { originalAmount: booking.total, originalCurrency: booking.currency }),
    },
  });
  for (const itemId of ids) {
    if (doc.items[itemId]?.bookingId !== bookingId) {
      ops.push({ type: 'link_booking', target: { kind: 'item', itemId }, bookingId });
    }
  }
  booking.segments.forEach((segment, i) => ops.push(...checkInOps(doc, ids[i]!, segment)));
  return ops;
}

/**
 * The booking in the plan that a file about these stops replaces, and the stops it pays for that are
 * not in the file. They lose their price: what one half of a return fare costs, nobody knows.
 */
export function coveredBooking(
  doc: TripDocument,
  itemIds: readonly string[],
): { bookingId: string | null; left: Item[] } {
  const bookingId = itemIds.map((id) => doc.items[id]?.bookingId).find((id) => id) ?? null;
  const left = Object.values(doc.items).filter(
    (i) => bookingId !== null && i.bookingId === bookingId && !itemIds.includes(i.id),
  );
  // What was booked together before stays so, and the new file gets a booking of its own.
  if (left.length && isBooked(doc.bookings[bookingId!] ?? null))
    return { bookingId: null, left: [] };
  return { bookingId, left };
}

/** The airports lie apart, but one trip can well use either of them. */
const SAME_AREA_KM = 350;
/**
 * The airport a booking flies to when that is nowhere near the trip, or null. Near means the area of
 * any of its cities, and a city whose airport is not known may be anywhere.
 */
export function flightsElsewhere(doc: TripDocument, booking: ExtractedBooking): string | null {
  const wanted = doc.brief.destinations.value.map((city) => {
    const code = airportForCity(city);
    return code ? airportLocation(code) : null;
  });
  const there = booking.segments.map((s) => airportLocation(s.to));
  // A flight home alone starts where the trip is.
  const start = booking.segments[0]?.from;
  if (!start || !wanted.length) return null;
  const ends = [airportLocation(start), ...there];
  if ([...ends, ...wanted].some((l) => !l)) return null;
  const near = ends.some((a) => wanted.some((b) => distanceKm(a!, b!) < SAME_AREA_KM));
  if (near) return null;
  const home = airportForCity(doc.brief.origin.value) ?? start;
  return booking.segments.find((s) => s.to !== home)?.to ?? null;
}

/** Who lands before this still sleeps, in the bed of the night before. */
const DAWN = '06:00';
type Landing = { arriveDate: string; arriveTime: string; international?: boolean | undefined };
/**
 * The night of the first bed after the flight there, when that is a later one than the day the flight
 * leaves, with the landing. Null for a flight that lands on the day it leaves.
 */
export function firstNight(doc: TripDocument): { night: string; landing: Landing } | null {
  const flight = itemsInDay(doc, doc.days[0]?.id ?? null).find((i) => i.type === 'flight');
  const { startDate, endDate: arriveDate, endTime: arriveTime } = flight ?? {};
  if (!startDate || !arriveDate || !arriveTime || arriveDate <= startDate) return null;
  return {
    night: arriveTime < DAWN ? addDays(arriveDate, -1) : arriveDate,
    landing: { arriveDate, arriveTime, international: flight?.flight?.international },
  };
}

/** The landing that a stay waits for after midnight. Its own hour only keeps it at the end of the day. */
export function lateCheckIn(doc: TripDocument, stay: Item): Landing | null {
  const { landing } = firstNight(doc) ?? {};
  return stay.startTime === LATE_CHECK_IN &&
    landing &&
    stay.startDate &&
    landing.arriveDate > stay.startDate &&
    stay.dayId !== null
    ? landing
    : null;
}
const LATE_CHECK_IN = '23:30';

/** The way into the city, when nothing is known about it yet. */
const FROM_AIRPORT_MIN = 45;

/** When a room can be entered on the day of a landing: from the usual time on, never before it. */
export function checkInAfter(landing: Landing, date: string, usual: string): string {
  if (landing.arriveDate > date) return LATE_CHECK_IN;
  if (landing.arriveDate < date) return usual;
  const { arrival } = AIRPORT_BUFFERS_MIN[landing.international ? 'international' : 'domestic'];
  const at =
    Date.parse(`${date}T${landing.arriveTime}:00Z`) + (arrival + FROM_AIRPORT_MIN) * MINUTE_MS;
  const step = 30 * MINUTE_MS;
  const from = fromInstant(Math.ceil(at / step) * step, 'UTC');
  if (from.date > date) return LATE_CHECK_IN;
  return from.time > usual ? from.time : usual;
}

const USUAL_CHECK_IN = '14:00';
/** The hour of a stay without the flight in the plan: one that only waited for its landing is the usual one. */
export function ownCheckIn(doc: TripDocument, stay: Item): string {
  const start = stay.startTime ?? USUAL_CHECK_IN;
  const flight = itemsInDay(doc, doc.days[0]?.id ?? null).find((i) => i.type === 'flight');
  if (!stay.startDate || !flight?.endDate || !flight.endTime) return start;
  const landing = {
    arriveDate: flight.endDate,
    arriveTime: flight.endTime,
    international: flight.flight?.international,
  };
  return checkInAfter(landing, stay.startDate, USUAL_CHECK_IN) === start ? USUAL_CHECK_IN : start;
}

/**
 * Puts the first room after the flight that leads to it, on the day it lands. A booked or locked one
 * stays.
 */
function checkInOps(
  doc: TripDocument,
  flightId: string,
  flight: {
    from: string;
    to: string;
    departDate: string;
    departTime: string;
    arriveDate: string;
    arriveTime: string;
  },
): TripOp[] {
  // The flight home has no room behind it.
  const [found] = [flight.arriveDate, flight.departDate].flatMap((date) => {
    const day = doc.days.find((d) => d.date === date);
    const stay = itemsInDay(doc, day?.id ?? null).find(
      (i) => i.type === 'stay' && i.startDate === date,
    );
    return day && stay ? [{ day, stay }] : [];
  });
  if (!found || isProtected(doc, found.stay)) return [];
  const { day, stay } = found;
  const sameDay = day.date === flight.departDate;
  const usual = ownCheckIn(doc, stay);
  const international = crossesBorder(flight.from, flight.to);
  const startTime = checkInAfter({ ...flight, international }, day.date, usual);
  const here = itemsInDay(doc, day.id).map((i) => i.id);
  // By the clock it can be right while the day still lists the room first, from an earlier flight.
  const first = here.includes(flightId) && here.indexOf(stay.id) < here.indexOf(flightId);
  if (startTime === stay.startTime && (!sameDay || startTime > flight.departTime) && !first) {
    return [];
  }
  const others: Placed[] = itemsInDay(doc, day.id).filter(
    (i) => i.id !== stay.id && i.id !== flightId,
  );
  if (sameDay) {
    others.push({
      id: flightId,
      dayId: day.id,
      startDate: flight.departDate,
      startTime: flight.departTime,
    });
  }
  return [
    ...(startTime === stay.startTime
      ? []
      : [
          {
            type: 'update_item',
            itemId: stay.id,
            patch: { startTime, flexibility: stay.flexibility },
          } as const,
        ]),
    {
      type: 'move_item',
      itemId: stay.id,
      dayId: day.id,
      afterItemId:
        lastBefore(others, day.id, `${day.date}T${startTime}`) ?? (sameDay ? flightId : null),
    },
  ];
}

/** Puts a flight that got another time where the clock has it, if it is not there already. */
function inOrder(
  doc: TripDocument,
  itemId: string,
  flight: { departDate: string; departTime: string },
): TripOp[] {
  const dayId = doc.days.find((d) => d.date === flight.departDate)?.id;
  const others = Object.values(doc.items).filter((i) => i.id !== itemId);
  const after = dayId && lastBefore(others, dayId, `${flight.departDate}T${flight.departTime}`);
  if (!dayId || after === undefined) return [];
  const day = itemsInDay(doc, dayId);
  const at = day.findIndex((i) => i.id === itemId);
  if (at >= 0 && (day[at - 1]?.id ?? null) === after) return [];
  return [{ type: 'move_item', itemId, dayId, afterItemId: after }];
}

type Placed = Pick<Item, 'id' | 'dayId' | 'startDate' | 'startTime'>;

/** The item a new one follows by the clock: null puts it first in the day. */
function lastBefore(items: readonly Placed[], dayId: string, start: string): string | null {
  const at = (i: Placed) => `${i.startDate}T${i.startTime}`;
  return (
    items
      .filter((i) => i.dayId === dayId && i.startDate && i.startTime && at(i) <= start)
      .sort((a, b) => (at(a) < at(b) ? -1 : 1))
      .at(-1)?.id ?? null
  );
}

const crossesBorder = (...codes: string[]) =>
  !codes.every((code) => isIndonesianZone(airportZone(code) ?? ''));

type ItemPatch = Extract<TripOp, { type: 'update_item' }>['patch'];

function segmentFields(segment: Offer['outbound'][number], title: string): ItemPatch {
  const startZone = airportZone(segment.from);
  const endZone = airportZone(segment.to);
  if (!startZone || !endZone) {
    const unknown = startZone ? segment.to : segment.from;
    throw new SnaptripError('VALIDATION', `Set the time zone for airport ${unknown} first`);
  }
  return {
    label: `${title} ${segment.from} → ${segment.to}`,
    startDate: segment.departDate,
    startTime: segment.departTime,
    startZone,
    endDate: segment.arriveDate,
    endTime: segment.arriveTime,
    endZone,
    flight: {
      from: segment.from,
      to: segment.to,
      number: segment.number || null,
      international: crossesBorder(segment.from, segment.to),
    },
  };
}

function otherFields(doc: TripDocument, { stay, ride }: ExtractedBooking): ItemPatch {
  if (ride) {
    const { departDate: startDate, departTime: startTime, arriveDate, arriveTime } = ride;
    const ends =
      arriveDate && arriveTime && `${arriveDate}T${arriveTime}` > `${startDate}T${startTime}`;
    return { startDate, startTime, ...(ends && { endDate: arriveDate, endTime: arriveTime }) };
  }
  if (!stay) return {};
  const { checkIn: startDate, checkOut: endDate, checkInTime: ready } = stay;
  if (!ready) return { startDate, endDate };
  // The room is ready from then on. Who lands later comes later.
  const flight = Object.values(doc.items).find(
    (i) => i.type === 'flight' && i.endDate === startDate,
  );
  const landing = flight?.endTime && {
    arriveDate: startDate,
    arriveTime: flight.endTime,
    international: flight.flight?.international,
  };
  const startTime = landing ? checkInAfter(landing, startDate, ready) : ready;
  return { startDate, endDate, startTime };
}

/**
 * Ops that put a fare into the trip: one stop per direction under one booking. Flights that are not
 * booked yet are replaced, so choosing another fare never leaves two of them.
 */
export function chooseOfferOps(doc: TripDocument, offer: Offer, newId: () => string): TripOp[] {
  const flights = Object.values(doc.items)
    .filter((i) => i.type === 'flight')
    .sort((a, b) => (itemStart(a) ?? 0) - (itemStart(b) ?? 0));
  if (flights.some((i) => isBooked(bookingOf(doc, i)))) {
    throw new SnaptripError('CONFLICT', 'A flight of this trip is already booked');
  }
  const bookingId = flights.map((i) => i.bookingId).find((id) => id) ?? newId();
  const placed: Placed[] = Object.values(doc.items);
  const free = [...flights];
  const ops: TripOp[] = [];
  const linked: string[] = [];
  for (const segments of [offer.outbound, offer.inbound]) {
    const first = segments[0];
    const last = segments.at(-1);
    if (!first || !last) continue;
    const patch = segmentFields(
      { ...first, to: last.to, arriveDate: last.arriveDate, arriveTime: last.arriveTime },
      first.carrier,
    );
    const dayId = doc.days.find((d) => d.date === first.departDate)?.id ?? null;
    const start = `${first.departDate}T${first.departTime}`;
    const same = free.findIndex((i) => i.flight?.from === first.from && i.flight.to === last.to);
    const [old] = free.splice(Math.max(0, same), 1);
    const itemId = old?.id ?? newId();
    const others = placed.filter((i) => i.id !== itemId);
    const after = dayId ? lastBefore(others, dayId, start) : null;
    if (old) {
      ops.push({ type: 'update_item', itemId, patch });
      if (dayId) ops.push(...inOrder(doc, itemId, first));
      else if (old.dayId) ops.push({ type: 'move_item', itemId, dayId, afterItemId: after });
    } else {
      ops.push({
        type: 'add_item',
        itemId,
        dayId,
        afterItemId: after,
        item: { type: 'flight', label: first.carrier, ...patch },
      });
    }
    linked.push(itemId);
    if (segments === offer.outbound)
      ops.push(
        ...checkInOps(doc, itemId, {
          ...first,
          to: last.to,
          arriveDate: last.arriveDate,
          arriveTime: last.arriveTime,
        }),
      );
  }
  ops.push(...free.map((i): TripOp => ({ type: 'remove_item', itemId: i.id })));
  const [from, to] = [offer.outbound[0]!.from, offer.outbound.at(-1)!.to];
  ops.push({
    type: 'upsert_booking',
    bookingId,
    offerRef: offer.offerRef,
    patch: {
      title: `${offer.inbound.length ? 'Round-trip flights' : 'Flight'} (${from}–${to})`,
      category: 'flight',
    },
  });
  for (const itemId of linked) {
    if (doc.items[itemId]?.bookingId !== bookingId) {
      ops.push({ type: 'link_booking', target: { kind: 'item', itemId }, bookingId });
    }
  }
  return ops;
}

const USUAL_MIN: Partial<Record<Item['type'], number>> = { activity: 90, food: 60 };

/** A new private trip from a public story: structure only, no prices, proofs or photos. */
export function forkStory(
  story: PublicStorySnapshot,
  setup: RemixSetup,
  ids: { tripId: string; mutationId: string; newId: () => string; now: string; timeZone?: string },
): TripDocument {
  const doc = createTrip({
    id: ids.tripId,
    mutationId: ids.mutationId,
    newId: ids.newId,
    brief: {
      title: story.title,
      destinations: story.destinations,
      origin: setup.origin,
      dates: {
        startDate: setup.startDate,
        endDate: addDays(setup.startDate, story.durationDays - 1),
      },
      travelers: setup.travelers,
      targetBudgetIdr: setup.targetBudgetIdr,
      transportPreference: setup.transportPreference,
      interests: story.tags,
      ...(ids.timeZone && { timeZone: ids.timeZone }),
    },
    stated: [
      'origin',
      'dates',
      'travelers',
      'targetBudgetIdr',
      'transportPreference',
      'destinations',
    ],
  });
  // Each stay lasts until the day of the next one, the last until the trip ends.
  const stayDays = story.days.filter((d) => d.stops.some((s) => s.type === 'stay'));
  const checkOut = (number: number) =>
    addDays(
      setup.startDate,
      (stayDays.find((d) => d.number > number)?.number ?? story.durationDays) - 1,
    );
  const ops = story.days.flatMap((day) => {
    const stops = day.stops.map((s) => ({ ...s, itemId: ids.newId() }));
    const added = stops.map((s): TripOp => {
      // Without a length nothing can say that a stop runs into the next one or into the flight home.
      const length = s.durationMin ?? USUAL_MIN[s.type] ?? null;
      return {
        type: 'add_item',
        itemId: s.itemId,
        dayId: doc.days[day.number - 1]?.id ?? null,
        item: {
          type: s.type,
          label: s.label,
          ...(s.startTime && { startTime: s.startTime }),
          ...(length !== null && { durationMin: length }),
          ...(s.type === 'stay' &&
            day.number < story.durationDays && {
              startDate: addDays(setup.startDate, day.number - 1),
              endDate: checkOut(day.number),
            }),
        },
      };
    });
    // Without a wish of their own, the traveler gets around the way the original did.
    const ways = setup.transportPreference === 'AUTO' ? stops.slice(1) : [];
    return [
      ...added,
      ...ways.flatMap((to, i): TripOp[] => {
        const from = stops[i]!;
        const mode = from.onward;
        // A custom ride has a length only its owner knows.
        if (!mode || mode === 'CUSTOM' || from.type === 'flight' || to.type === 'flight') return [];
        const target = {
          scope: 'leg' as const,
          fromItemId: from.itemId,
          toItemId: to.itemId,
          mode,
        };
        return [{ type: 'set_mode', target }];
      }),
    ];
  });
  if (!ops.length) return doc;
  const result = applyOps(doc, ops, {
    actor: 'system',
    mutationId: ids.newId(),
    baseVersion: doc.version,
    now: ids.now,
    newId: ids.newId,
  });
  if (result.status !== 'applied') {
    throw new SnaptripError('VALIDATION', 'This story cannot be remixed');
  }
  return result.doc;
}

/** A trip that starts from what the traveler chose. What they left open stays open for the agent. */
export function tripFromSetup(
  setup: TripSetup,
  ids: { id: string; mutationId: string; newId: () => string },
): TripDocument {
  const { startDate, days, pace } = setup;
  const stated: BriefKey[] = ['destinations', 'travelers'];
  if (startDate) stated.push('dates');
  if (setup.origin) stated.push('origin');
  if (setup.targetBudgetIdr !== null) stated.push('targetBudgetIdr');
  if (setup.interests.length) stated.push('interests');
  if (pace) stated.push('pace');
  if (setup.transportPreference !== 'AUTO') stated.push('transportPreference');
  return createTrip({
    ...ids,
    brief: {
      title: `${plural(days, 'day')} in ${setup.destination}`,
      destinations: [setup.destination],
      dates: startDate ? { startDate, endDate: addDays(startDate, days - 1) } : null,
      travelers: setup.travelers,
      origin: setup.origin,
      targetBudgetIdr: setup.targetBudgetIdr,
      interests: setup.interests,
      ...(pace && { pace }),
      transportPreference: setup.transportPreference,
    },
    stated,
  });
}

const PACE_WORDS = { relaxed: 'an easy pace', balanced: 'a balanced pace', packed: 'full days' };
const MODE_WORDS: Record<Exclude<ModePreference, 'AUTO'>, string> = {
  DRIVE: 'by car or taxi',
  TRANSIT: 'by train and bus',
  TWO_WHEELER: 'by scooter or ojek',
  WALK: 'on foot',
  BICYCLE: 'by bicycle',
};

/** The same choices as a message. It opens the conversation, and tells the agent the length. */
export function setupPrompt(setup: TripSetup): string {
  const { adults, children, infants } = setup.travelers;
  const people =
    children || infants
      ? new Intl.ListFormat('en-GB').format(
          [
            plural(adults, 'adult'),
            children && plural(children, 'child', 'children'),
            infants && plural(infants, 'infant'),
          ].filter((part): part is string => Boolean(part)),
        )
      : plural(adults, 'person', 'people');
  const facts = [
    `${plural(setup.days, 'day')} in ${setup.destination} for ${people}`,
    setup.startDate && `starting ${longDate(setup.startDate)}`,
    setup.origin && `from ${setup.origin}`,
    setup.targetBudgetIdr !== null && `budget ${formatIdr(setup.targetBudgetIdr)}`,
  ];
  const wishes = [
    setup.interests.length > 0 &&
      `We like ${new Intl.ListFormat('en-GB').format(setup.interests.map((i) => i.toLowerCase()))}`,
    setup.pace && `Plan ${PACE_WORDS[setup.pace]}`,
    setup.transportPreference !== 'AUTO' &&
      `Get around ${MODE_WORDS[setup.transportPreference]} where possible`,
    setup.note.trim(),
  ];
  return [facts.filter(Boolean).join(', '), ...wishes.filter(Boolean)].join('. ');
}

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;
const longDate = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

/** Stops of a day in the order they happen, without notes. Ones without a time come last. */
function publicStops(doc: TripDocument, dayId: string): Item[] {
  const stops = itemsInDay(doc, dayId).filter((i) => i.type !== 'note');
  return [...timedItems(doc, dayId), ...stops.filter((i) => itemStart(i) === null)];
}

/** The first and last flight would reveal where the traveler lives. */
function flightLabel(doc: TripDocument, flights: readonly Item[], item: Item): string {
  const index = flights.indexOf(item);
  const alone = flights.length === 1 && item.dayId !== doc.days[0]?.id;
  if (index === flights.length - 1 && (index > 0 || alone)) return 'Flight home';
  if (index === 0) return `Flight to ${doc.brief.destinations.value[0]}`;
  return item.flight ? `Flight ${item.flight.from} to ${item.flight.to}` : item.label;
}

/** Someone who goes by train or car would tell the same with "Train from Jakarta". */
function transferLabel(doc: TripDocument, scheduled: readonly Item[], item: Item): string {
  const origin = doc.brief.origin.value?.split(/[,(]/)[0]!.trim().toLowerCase();
  const destinations = doc.brief.destinations.value;
  if (!origin || destinations.some((d) => d.toLowerCase().includes(origin))) return item.label;
  const code = airportForCity(origin)?.toLowerCase();
  const words = item.label.toLowerCase();
  if (!words.includes(origin) && !(code && words.split(/[^a-z]+/).includes(code))) {
    return item.label;
  }
  const isStop = (i: Item) => i.type !== 'transfer' && i.type !== 'flight';
  const at = scheduled.indexOf(item);
  if (!scheduled.slice(0, at).some(isStop)) return `Way to ${destinations[0]}`;
  return scheduled.slice(at).some(isStop) ? 'Transfer' : 'Way home';
}

/** A total that covers one homestay out of six stops would look like a very cheap trip. */
function mostlyUnpriced(doc: TripDocument, scheduled: readonly Item[]): boolean {
  const priced = (i: Item) => bookingOf(doc, i)?.amountIdr != null;
  return (
    scheduled.some((i) => (i.type === 'stay' || i.type === 'flight') && !priced(i)) ||
    scheduled.filter(priced).length < scheduled.length / 2
  );
}

/** A ride nobody chose and nothing suggests is left out, instead of calling every one a car ride. */
function publicMode(
  doc: TripDocument,
  leg: DerivedLeg,
  suggested?: (legId: string) => TravelMode | null,
): TravelMode | null {
  const { mode, source } = resolveMode(doc, leg);
  const airport = leg.from.type === 'flight' || leg.to.type === 'flight';
  return source === 'auto' && !airport ? (suggested?.(leg.id) ?? null) : mode;
}

/** Builds the public snapshot field by field; anything not named here stays private. */
export function buildStorySnapshot(
  doc: TripDocument,
  input: {
    slug: string;
    title: string;
    tripState: 'planned' | 'traveled';
    includeCosts: boolean;
    includeDates: boolean;
    publishedAt: string;
    /** Photos already cleaned and stored in the public folder. */
    photos?: { itemId: string | null; isCover: boolean; photo: StoryPhoto }[];
    /** How the plan suggests to travel where the traveler left it open. Only the mode is public. */
    suggestedMode?: (legId: string) => TravelMode | null;
  },
): PublicStorySnapshot {
  const photos = input.photos ?? [];
  const cover = photos.find((p) => p.isCover) ?? photos[0];
  const flights = doc.days.flatMap((d) =>
    publicStops(doc, d.id).filter((i) => i.type === 'flight'),
  );
  const scheduled = doc.days.flatMap((d) => publicStops(doc, d.id));
  const days = doc.days.map((day, i) => {
    const stops = publicStops(doc, day.id);
    const legs = new Map(deriveLegs(doc, day).map((l) => [`${l.from.id}>${l.to.id}`, l]));
    return {
      number: i + 1,
      title: null,
      stops: stops.map((item, at) => {
        const next = stops[at + 1];
        const leg = next && legs.get(`${item.id}>${next.id}`);
        return {
          type: item.type as Exclude<Item['type'], 'note'>,
          label:
            item.type === 'flight'
              ? flightLabel(doc, flights, item)
              : item.type === 'transfer'
                ? transferLabel(doc, scheduled, item)
                : item.label,
          startTime: item.startTime,
          // The end of a stay is a date, and the length of a flight belongs to another day's fare.
          durationMin:
            item.type === 'stay' || item.type === 'flight' ? null : itemDurationMin(item),
          photos: photos.filter((p) => p.itemId === item.id).map((p) => p.photo),
          onward: leg ? publicMode(doc, leg, input.suggestedMode) : null,
        };
      }),
    };
  });
  if (!days.some((d) => d.stops.length)) {
    throw new SnaptripError('VALIDATION', 'Add at least one scheduled stop before publishing');
  }
  const destinations = doc.brief.destinations.value;
  if (!destinations.length) {
    throw new SnaptripError('VALIDATION', 'Add a destination before publishing');
  }
  const ledger = computeLedger(doc);
  return {
    slug: input.slug,
    title: input.title,
    destinations: [...destinations],
    provenance: 'community',
    tripState: input.tripState,
    durationDays: doc.days.length,
    dates: input.includeDates ? doc.brief.dates.value : null,
    tags: [...doc.brief.interests.value],
    cover: cover?.photo ?? null,
    photos: photos.filter((p) => p.itemId === null && p !== cover).map((p) => p.photo),
    // "Rp 0" would say that the trip is free, when nobody has said what it costs.
    costSummary:
      input.includeCosts && ledger.perPersonIdr > 0
        ? {
            perPersonIdr: ledger.perPersonIdr,
            basis: mostlyUnpriced(doc, scheduled)
              ? 'partial'
              : ledger.paidIdr === ledger.projectedIdr && ledger.paidIdr > 0
                ? 'actual'
                : 'estimate',
            byCategory: Object.fromEntries(
              Object.entries(ledger.byCategory).map(([category, total]) => [
                category,
                Math.round(total / countTravelers(doc)),
              ]),
            ),
          }
        : null,
    days,
    publishedAt: input.publishedAt,
  };
}

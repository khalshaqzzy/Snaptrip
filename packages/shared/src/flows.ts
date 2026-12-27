import type { z } from 'zod';
import { SnaptripError, type ModePreference, type TravelMode } from './common.js';
import { createTrip } from './document.js';
import { applyOps } from './apply.js';
import { computeLedger, countTravelers, formatIdr } from './money.js';
import type { TripOp } from './ops.js';
import {
  bookingOf,
  deriveLegs,
  isBooked,
  itemsInDay,
  timedItems,
  type DerivedLeg,
} from './schedule.js';
import { addDays, itemStart } from './time.js';
import { resolveMode } from './transport.js';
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

const AIRPORT_ZONES: Record<string, string> = {
  CGK: 'Asia/Jakarta',
  HLP: 'Asia/Jakarta',
  SUB: 'Asia/Jakarta',
  YIA: 'Asia/Jakarta',
  JOG: 'Asia/Jakarta',
  SRG: 'Asia/Jakarta',
  SOC: 'Asia/Jakarta',
  KNO: 'Asia/Jakarta',
  DTB: 'Asia/Jakarta',
  TJQ: 'Asia/Jakarta',
  BTH: 'Asia/Jakarta',
  TNJ: 'Asia/Jakarta',
  MLG: 'Asia/Jakarta',
  BDO: 'Asia/Jakarta',
  KJT: 'Asia/Jakarta',
  DPS: 'Asia/Makassar',
  LOP: 'Asia/Makassar',
  LBJ: 'Asia/Makassar',
  UPG: 'Asia/Makassar',
  MDC: 'Asia/Makassar',
  SOQ: 'Asia/Jayapura',
  RJM: 'Asia/Jayapura',
  SIN: 'Asia/Singapore',
  KUL: 'Asia/Kuala_Lumpur',
  BKK: 'Asia/Bangkok',
  DMK: 'Asia/Bangkok',
  HND: 'Asia/Tokyo',
  NRT: 'Asia/Tokyo',
  KIX: 'Asia/Tokyo',
  ICN: 'Asia/Seoul',
  GMP: 'Asia/Seoul',
  CDG: 'Europe/Paris',
  ORY: 'Europe/Paris',
  LHR: 'Europe/London',
  LGW: 'Europe/London',
  IST: 'Europe/Istanbul',
  SAW: 'Europe/Istanbul',
  ZRH: 'Europe/Zurich',
  GVA: 'Europe/Zurich',
};
const INDONESIAN_ZONES = new Set(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']);

/** null for an airport outside the table; callers must then ask instead of guessing. */
export function airportZone(iata: string): string | null {
  return AIRPORT_ZONES[iata] ?? null;
}

/** Items an extracted booking may belong to, best match first. */
export function matchProofItems(doc: TripDocument, booking: ExtractedBooking): string[] {
  const type =
    booking.category === 'flight' || booking.category === 'stay' ? booking.category : null;
  const dates = new Set([...booking.segments.map((s) => s.departDate), booking.stay?.checkIn]);
  const score = (item: Item) => {
    const route = booking.segments.some(
      (s) => item.flight?.from === s.from && item.flight.to === s.to,
    );
    return (route ? 2 : 0) + (item.startDate && dates.has(item.startDate) ? 1 : 0);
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
  },
): TripOp[] {
  const slots = booking.segments.length || 1;
  if (input.itemIds && input.itemIds.length !== slots) {
    throw new SnaptripError('VALIDATION', `Choose ${slots} trip item(s) for this booking`);
  }
  const title = booking.provider || 'Booking';
  const ids = input.itemIds ?? Array.from({ length: slots }, () => input.newId());
  const placed: Placed[] = Object.values(doc.items);
  const ops: TripOp[] = ids.map((itemId, i) => {
    const segment = booking.segments[i];
    const patch = segment ? segmentFields(segment, title) : stayFields(booking);
    if (input.itemIds) {
      // The hotel on the file is where the traveler sleeps, whatever the plan called it before.
      const renamed = booking.stay && !segment && doc.items[itemId]?.label !== title;
      return {
        type: 'update_item',
        itemId,
        patch: { ...patch, ...(renamed && { label: title, placeId: null }) },
      };
    }
    const dayId = doc.days.find((d) => d.date === patch.startDate)?.id ?? null;
    const type = segment ? 'flight' : booking.stay ? 'stay' : 'activity';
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
      item: { type, label: title, ...patch },
    };
  });
  const isIdr = booking.currency === 'IDR' && booking.total !== null;
  const amountIdr = input.amountIdr ?? (isIdr ? Math.round(booking.total!) : null);
  const foreign = booking.currency !== null && booking.currency !== 'IDR' && booking.total !== null;
  const existing = input.itemIds?.map((id) => doc.items[id]?.bookingId).find((id) => id);
  const bookingId = existing ?? input.newId();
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
  return ops;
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
      international: !(INDONESIAN_ZONES.has(startZone) && INDONESIAN_ZONES.has(endZone)),
    },
  };
}

function stayFields(booking: ExtractedBooking): ItemPatch {
  return booking.stay ? { startDate: booking.stay.checkIn, endDate: booking.stay.checkOut } : {};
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
      const day = itemsInDay(doc, dayId);
      const before = day[day.findIndex((i) => i.id === itemId) - 1]?.id ?? null;
      if (old.dayId !== dayId || (dayId && before !== after)) {
        ops.push({ type: 'move_item', itemId, dayId, afterItemId: after });
      }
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
    const added = stops.map((s): TripOp => ({
      type: 'add_item',
      itemId: s.itemId,
      dayId: doc.days[day.number - 1]?.id ?? null,
      item: {
        type: s.type,
        label: s.label,
        ...(s.startTime && { startTime: s.startTime }),
        ...(s.type === 'stay' &&
          day.number < story.durationDays && {
            startDate: addDays(setup.startDate, day.number - 1),
            endDate: checkOut(day.number),
          }),
      },
    }));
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
          label: item.type === 'flight' ? flightLabel(doc, flights, item) : item.label,
          startTime: item.startTime,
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
    costSummary: input.includeCosts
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

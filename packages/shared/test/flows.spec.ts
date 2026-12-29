import { describe, expect, it } from 'vitest';
import {
  buildStorySnapshot,
  checkInAfter,
  chooseOfferOps,
  coveredBooking,
  deriveLegs,
  diagnoseTrip,
  emptyLiveContext,
  feedNeedles,
  flightsElsewhere,
  forkStory,
  itemsInDay,
  legId,
  matchProofItems,
  proofConfirmOps,
  proofItems,
  remixDiff,
  removeOps,
  restoreStopOps,
  sensibleOrder,
  stopTimes,
  travelDay,
  type ExtractedBooking,
  type Offer,
  type TripOp,
} from '../src/index.js';
import { applied, newId, NOW, stop, trip } from './helpers.js';

const segment = (departDate: string, departTime: string, from: string, to: string) => ({
  from,
  to,
  departDate,
  departTime,
  arriveDate: departDate,
  arriveTime: `${String(Number(departTime.slice(0, 2)) + 1).padStart(2, '0')}${departTime.slice(2)}`,
  carrier: 'Nusa Air',
  number: 'NA1',
  sourcePage: 1,
});
const flights = (...segments: ReturnType<typeof segment>[]): ExtractedBooking => ({
  category: 'flight',
  provider: 'Nusa Air',
  confirmationMasked: null,
  total: 3_000_001,
  currency: 'IDR',
  paymentStatus: 'paid',
  passengers: 2,
  segments,
  stay: null,
  confidence: 0.9,
  lowConfidenceFields: [],
});
const confirm = (
  doc: ReturnType<typeof trip>,
  booking: ExtractedBooking,
  itemIds: string[] | null = null,
) =>
  applied(
    doc,
    proofConfirmOps(doc, booking, {
      paymentStatus: 'paid',
      itemIds,
      amountIdr: null,
      documentId: 'proof-1',
      newId,
    }),
  ).doc;
const withStops = () => {
  const doc = trip({ destinations: ['Bali'] });
  const dayId = doc.days[0]!.id;
  return applied(doc, [
    {
      type: 'add_item',
      itemId: 'lunch',
      dayId,
      item: { type: 'food', label: 'Lunch', startTime: '13:00' },
    },
    { type: 'add_item', itemId: 'idea', dayId, item: { type: 'activity', label: 'No time yet' } },
    {
      type: 'add_item',
      itemId: 'dinner',
      dayId,
      item: { type: 'food', label: 'Dinner', startTime: '19:00' },
    },
  ]).doc;
};

describe('proofConfirmOps', () => {
  it('places booked flights by the clock among the stops of the day', () => {
    const doc = confirm(
      withStops(),
      flights(
        segment('2027-02-12', '07:50', 'CGK', 'SUB'),
        segment('2027-02-12', '10:10', 'SUB', 'DPS'),
      ),
    );
    expect(itemsInDay(doc, doc.days[0]!.id).map((i) => i.startTime)).toEqual([
      '07:50',
      '10:10',
      '13:00',
      null,
      '19:00',
    ]);
  });

  it('puts a later flight right after the last stop before it', () => {
    const doc = confirm(withStops(), flights(segment('2027-02-12', '15:00', 'DPS', 'CGK')));
    expect(itemsInDay(doc, doc.days[0]!.id).map((i) => i.startTime)).toEqual([
      '13:00',
      '15:00',
      null,
      '19:00',
    ]);
  });
});

describe('chooseOfferOps', () => {
  const offer = (offerRef: string, depart: string, amountIdr: number): Offer => {
    const { sourcePage: _a, ...out } = segment('2027-02-12', depart, 'CGK', 'SUB');
    const { sourcePage: _b, ...on } = segment('2027-02-12', '15:00', 'SUB', 'DPS');
    const { sourcePage: _c, ...back } = segment('2027-02-15', '18:00', 'DPS', 'CGK');
    return {
      offerRef,
      amountIdr,
      travelers: 2,
      outbound: [out, on],
      inbound: [back],
      checkedBags: 0,
      bookingUrl: 'https://example.com/f',
      capturedAt: NOW,
      outdated: false,
    };
  };
  const found = (doc: ReturnType<typeof trip>, ...offers: Offer[]) =>
    applied(doc, [{ type: 'put_offers', offers }], { actor: 'system' }).doc;
  const flightsOf = (doc: ReturnType<typeof trip>) =>
    Object.values(doc.items).filter((i) => i.type === 'flight');

  it('adds one stop per direction, in order, under one price', () => {
    const base = found(withStops(), offer('o1', '09:00', 3_000_000));
    const { doc } = applied(base, chooseOfferOps(base, base.offers.o1!, newId));
    const [out, back] = flightsOf(doc);
    expect(out).toMatchObject({ startTime: '09:00', endTime: '16:00', endZone: 'Asia/Makassar' });
    expect(out!.flight).toMatchObject({ from: 'CGK', to: 'DPS' });
    expect(itemsInDay(doc, doc.days[0]!.id)[0]!.id).toBe(out!.id);
    expect(back!.bookingId).toBe(out!.bookingId);
    expect(doc.bookings[out!.bookingId!]).toMatchObject({
      amountIdr: 3_000_000,
      priceSource: 'kiwi_quote',
      offerRef: 'o1',
    });
  });

  it('replaces the fare chosen before and moves the flight to its new time', () => {
    const offers = [offer('o1', '09:00', 3_000_000), offer('o2', '14:00', 2_500_000)];
    const base = found(withStops(), ...offers);
    const first = applied(base, chooseOfferOps(base, base.offers.o1!, newId)).doc;
    const { doc } = applied(first, chooseOfferOps(first, first.offers.o2!, newId));
    expect(flightsOf(doc)).toHaveLength(2);
    expect(Object.keys(doc.bookings)).toHaveLength(1);
    expect(itemsInDay(doc, doc.days[0]!.id).map((i) => i.label)[0]).toBe('Lunch');
  });

  it('leaves a booked flight alone', () => {
    const doc = confirm(
      found(withStops(), offer('o1', '09:00', 1)),
      flights(segment('2027-02-12', '07:00', 'CGK', 'DPS')),
    );
    expect(() => chooseOfferOps(doc, doc.offers.o1!, newId)).toThrow('already booked');
  });
});

describe('buildStorySnapshot', () => {
  it('publishes both the total and the categories per person', () => {
    const doc = confirm(withStops(), flights(segment('2027-02-12', '07:50', 'CGK', 'DPS')));
    const story = buildStorySnapshot(doc, {
      slug: 'bali',
      title: 'Bali',
      tripState: 'planned',
      includeCosts: true,
      includeDates: false,
      publishedAt: NOW,
    });
    expect(story.costSummary).toEqual({
      perPersonIdr: 1_500_001,
      basis: 'partial',
      byCategory: { flight: 1_500_001 },
    });
    expect(story.dates).toBeNull();
  });

  it('says nothing of the home city for someone who goes over land', () => {
    const publicStops = (origin: string, destination: string) => {
      const doc = trip({ origin, destinations: [destination] });
      const day = (n: number) => doc.days[n]!.id;
      const ride = (id: string, dayId: string, label: string, at: string) =>
        stop(id, dayId, at, 60, { type: 'transfer', label });
      const planned = applied(doc, [
        ride('out', day(0), 'Train from Jakarta Gambir', '07:00'),
        stop('walk', day(0), '12:00'),
        ride('taxi', day(1), 'Taxi to the hills', '09:00'),
        stop('view', day(1), '11:00'),
        ride('back', day(2), 'Car to CGK area', '17:00'),
      ]).doc;
      return buildStorySnapshot(planned, {
        slug: 'x',
        title: 'x',
        tripState: 'planned',
        includeCosts: false,
        includeDates: false,
        publishedAt: NOW,
      }).days.flatMap((d) => d.stops.filter((s) => s.type === 'transfer').map((s) => s.label));
    };
    expect(publicStops('Jakarta', 'Bandung')).toEqual([
      'Way to Bandung',
      'Taxi to the hills',
      'Way home',
    ]);
    // Someone who shows their own city hides nothing by leaving its name out.
    expect(publicStops('Jakarta', 'Jakarta')).toContain('Train from Jakarta Gambir');
  });

  it('names flights without the home airport and puts stops in the order they happen', () => {
    const doc = confirm(
      withStops(),
      flights(
        segment('2027-02-12', '07:50', 'CGK', 'DPS'),
        segment('2027-02-13', '18:00', 'DPS', 'CGK'),
      ),
    );
    const story = buildStorySnapshot(doc, {
      slug: 'bali',
      title: 'Bali',
      tripState: 'planned',
      includeCosts: false,
      includeDates: false,
      publishedAt: NOW,
    });
    expect(story.days[0]!.stops[0]!.label).toBe('Flight to Bali');
    expect(story.days[1]!.stops.at(-1)!.label).toBe('Flight home');
    expect(JSON.stringify(story)).not.toContain('CGK');
    expect(story.days[0]!.stops[0]!.durationMin).toBeNull();
    expect(story.days[0]!.stops.map((s) => s.startTime)).toEqual(['07:50', '13:00', '19:00', null]);
  });
});

it('publishes the ride the plan shows, or none', () => {
  const doc = applied(withStops(), [{ type: 'remove_item', itemId: 'idea' }]).doc;
  const onward = (suggestedMode?: () => 'WALK') =>
    buildStorySnapshot(doc, {
      slug: 'bali',
      title: 'Bali',
      tripState: 'planned',
      includeCosts: false,
      includeDates: false,
      publishedAt: NOW,
      ...(suggestedMode && { suggestedMode }),
    }).days[0]!.stops[0]!.onward;
  expect(onward()).toBeNull();
  expect(onward(() => 'WALK')).toBe('WALK');
});

describe('forkStory', () => {
  const story = buildStorySnapshot(
    applied(withStops(), [
      { type: 'remove_item', itemId: 'idea' },
      {
        type: 'set_mode',
        target: { scope: 'leg', fromItemId: 'lunch', toItemId: 'dinner', mode: 'TWO_WHEELER' },
      },
    ]).doc,
    {
      slug: 'bali',
      title: 'Bali',
      tripState: 'planned',
      includeCosts: false,
      includeDates: false,
      publishedAt: NOW,
    },
  );
  const fork = (transportPreference: 'AUTO' | 'DRIVE') => {
    const doc = forkStory(
      story,
      {
        origin: 'Jakarta',
        startDate: '2027-03-01',
        travelers: { adults: 1, children: 0, infants: 0 },
        targetBudgetIdr: null,
        transportPreference,
        note: '',
      },
      { tripId: 'trip-2', mutationId: 'fork', newId, now: NOW },
    );
    const [lunch, dinner] = itemsInDay(doc, doc.days[0]!.id);
    return doc.legs[legId(lunch!.id, dinner!.id)]?.mode;
  };

  it('keeps how long a stop takes, so a copy is checked like any other plan', () => {
    const copy = (days: typeof story.days) =>
      forkStory(
        { ...story, days },
        {
          origin: 'Jakarta',
          startDate: '2027-03-01',
          travelers: { adults: 1, children: 0, infants: 0 },
          targetBudgetIdr: null,
          transportPreference: 'AUTO',
          note: '',
        },
        { tripId: 'trip-2', mutationId: 'fork', newId, now: NOW },
      );
    const lengths = (doc: ReturnType<typeof copy>) =>
      itemsInDay(doc, doc.days[0]!.id).map((i) => i.durationMin);
    const own = story.days.map((d) => ({
      ...d,
      stops: d.stops.map((s) => ({ ...s, durationMin: 45 })),
    }));
    expect(lengths(copy(own))).toEqual([45, 45]);
    // A story of before this was kept gets the usual length of a meal.
    const old = story.days.map((d) => ({
      ...d,
      stops: d.stops.map(({ durationMin: _, ...s }) => ({ ...s, type: 'food' as const })),
    }));
    expect(lengths(copy(old))).toEqual([60, 60]);
    const late = copy(old);
    const [lunch] = itemsInDay(late, late.days[0]!.id);
    const clash = applied(late, [
      { type: 'update_item', itemId: lunch!.id, patch: { startTime: '18:45' } },
    ]).doc;
    const diagnostics = diagnoseTrip(clash, emptyLiveContext(NOW));
    expect(diagnostics.map((d) => d.code)).toContain('TIME_OVERLAP');
  });

  it('gets around the way the original did, unless the traveler has a wish', () => {
    expect(fork('AUTO')).toBe('TWO_WHEELER');
    expect(fork('DRIVE')).toBeUndefined();
  });
});

it('puts a train ticket on the ride it is for, and a hotel on the hour its room is ready', () => {
  const doc = trip({ origin: 'Surabaya', destinations: ['Malang'] });
  const [first, second] = doc.days;
  const planned = applied(doc, [
    stop('there', first!.id, '08:00', 120, { type: 'transfer', label: 'Train to Malang' }),
    stop('ferry', second!.id, '08:00', 60, { type: 'transfer', label: 'Ferry' }),
    stop('inn', first!.id, '16:00', 30, { type: 'stay', label: 'Inn', endDate: '2027-02-15' }),
  ]).doc;
  const train: ExtractedBooking = {
    ...flights(),
    category: 'transport',
    provider: 'Contoh Rail',
    ride: {
      from: 'Surabaya Gubeng',
      to: 'Malang',
      departDate: '2027-02-12',
      departTime: '07:10',
      arriveDate: '2027-02-12',
      arriveTime: '09:25',
      sourcePage: 1,
    },
  };
  expect(matchProofItems(planned, train)).toEqual(['there']);
  const after = confirm(planned, train, ['there']);
  expect(after.items.there).toMatchObject({
    label: 'Train to Malang',
    startTime: '07:10',
    endTime: '09:25',
    locked: true,
  });
  const hotel: ExtractedBooking = {
    ...flights(),
    category: 'stay',
    provider: 'Inn',
    stay: { checkIn: '2027-02-12', checkOut: '2027-02-15', checkInTime: '15:00', sourcePage: 1 },
  };
  expect(confirm(planned, hotel, ['inn']).items.inn).toMatchObject({ startTime: '15:00' });

  // Listed before the flight, the stay goes behind it together with its hour.
  const flown = applied(planned, [
    stop('fly', first!.id, '17:00', 90, { type: 'flight', endTime: '18:30' }),
    { type: 'move_item', itemId: 'inn', dayId: first!.id, afterItemId: null },
  ]).doc;
  const slept = confirm(flown, hotel, ['inn']);
  expect(slept.items.inn!.startTime! > '18:30').toBe(true);
  const order = itemsInDay(slept, first!.id).map((i) => i.id);
  expect(order.indexOf('inn')).toBeGreaterThan(order.indexOf('fly'));
});

it('does not put a much longer fare first for a small difference', () => {
  const fare = (offerRef: string, amountIdr: number, arriveDate: string): Offer => ({
    offerRef,
    amountIdr,
    travelers: 2,
    outbound: [{ ...segment('2027-02-12', '07:50', 'CGK', 'HND'), arriveDate }],
    inbound: [],
    checkedBags: 0,
    bookingUrl: 'https://example.test',
    capturedAt: NOW,
    outdated: false,
  });
  const long = fare('long', 15_300_000, '2027-02-14');
  const short = fare('short', 15_320_000, '2027-02-12');
  const dear = fare('dear', 21_000_000, '2027-02-12');
  expect(sensibleOrder([dear, long, short]).map((o) => o.offerRef)).toEqual([
    'short',
    'long',
    'dear',
  ]);
  const cheap = { ...long, amountIdr: 9_000_000 };
  expect(sensibleOrder([short, cheap])[0]).toBe(cheap);
});

it('says where flights go that are not for this trip', () => {
  const file = flights(
    segment('2027-02-12', '07:50', 'CGK', 'DPS'),
    segment('2027-02-15', '18:00', 'DPS', 'CGK'),
  );
  const to = (...destinations: string[]) => trip({ origin: 'Jakarta', destinations });
  expect(flightsElsewhere(to('Singapore'), file)).toBe('DPS');
  expect(flightsElsewhere(to('Ubud'), file)).toBeNull();
  // Lombok is a boat away, and nobody knows where an unknown name is.
  expect(flightsElsewhere(to('Lombok'), file)).toBeNull();
  expect(flightsElsewhere(to('Somewhere'), file)).toBeNull();
  const back = flights(segment('2027-02-15', '18:00', 'DPS', 'CGK'));
  expect(flightsElsewhere(to('Bali'), back)).toBeNull();
});

describe('a hotel file for a stay in the plan', () => {
  const at = (provider: string) => {
    const doc = trip({ destinations: ['Bali'] });
    const planned = applied(doc, [
      {
        type: 'add_item',
        itemId: 'stay',
        dayId: doc.days[0]!.id,
        item: { type: 'stay', label: 'Guesthouse in Ubud', placeId: 'place-ubud' },
      },
    ]).doc;
    const file: ExtractedBooking = {
      ...flights(),
      category: 'stay',
      provider,
      stay: { checkIn: '2027-02-12', checkOut: '2027-02-15', sourcePage: 1 },
    };
    return applied(
      planned,
      proofConfirmOps(planned, file, {
        paymentStatus: 'paid',
        itemIds: ['stay'],
        amountIdr: null,
        documentId: 'proof-1',
        newId,
      }),
    ).doc.items.stay;
  };

  it('names the stay after the hotel that was booked and forgets the old place', () => {
    expect(at('Sanur Hotel')).toMatchObject({ label: 'Sanur Hotel', placeId: null });
  });

  it('keeps the place when the hotel is the same', () => {
    expect(at('Guesthouse in Ubud')).toMatchObject({ placeId: 'place-ubud' });
  });
});

describe('stops of a booking file', () => {
  const there = segment('2027-02-12', '08:00', 'CGK', 'DPS');
  const back = segment('2027-02-15', '18:00', 'DPS', 'CGK');
  const planned = () => {
    const doc = trip({ destinations: ['Bali'] });
    const flight = (itemId: string, day: number, from: string, to: string) => ({
      type: 'add_item' as const,
      itemId,
      dayId: doc.days[day]!.id,
      item: {
        type: 'flight' as const,
        label: `${from} to ${to}`,
        flight: { from, to, number: null, international: false },
      },
    });
    return applied(doc, [flight('out', 0, 'CGK', 'DPS'), flight('in', 3, 'DPS', 'CGK')]).doc;
  };

  it('gives every flight its own stop, in the order of the file', () => {
    expect(proofItems(planned(), flights(back, there), ['out', 'in'])).toEqual(['in', 'out']);
  });

  it('adds the booking as new when one flight has no stop', () => {
    const doc = planned();
    expect(proofItems(doc, flights(there, back), ['out'])).toBeNull();
    expect(proofItems(doc, flights(there, there), ['out', 'in'])).toBeNull();
    expect(proofItems(doc, flights(), [])).toBeNull();
  });
});

describe('the room of the first night', () => {
  const landing = (arriveTime: string, arriveDate = '2027-02-12') => ({ arriveDate, arriveTime });
  const offer: Offer = {
    offerRef: 'late',
    amountIdr: 3_000_000,
    travelers: 2,
    outbound: [
      {
        from: 'CGK',
        to: 'DPS',
        departDate: '2027-02-12',
        departTime: '16:10',
        arriveDate: '2027-02-12',
        arriveTime: '19:05',
        carrier: 'Nusa Air',
        number: 'NA1',
      },
    ],
    inbound: [],
    checkedBags: 0,
    bookingUrl: 'https://example.com/f',
    capturedAt: NOW,
    outdated: false,
  };
  /** An offer that is not in the plan can only be tried for its times. */
  const isPlan = (op: TripOp) => op.type !== 'upsert_booking' && op.type !== 'link_booking';
  const withStay = () => {
    const doc = trip({ destinations: ['Bali'] });
    return applied(
      doc,
      [
        stop('stay', doc.days[0]!.id, '14:00', 60, {
          type: 'stay',
          label: 'Guesthouse',
          endDate: '2027-02-15',
        }),
        { type: 'put_offers', offers: [offer] },
      ],
      { actor: 'system' },
    ).doc;
  };

  it('opens once the traveler can be there, never before its usual time', () => {
    expect(checkInAfter(landing('09:00'), '2027-02-12', '14:00')).toBe('14:00');
    expect(checkInAfter(landing('19:05'), '2027-02-12', '14:00')).toBe('21:00');
    // Passport control takes longer than a belt with bags.
    const abroad = { ...landing('12:20'), international: true };
    expect(checkInAfter(abroad, '2027-02-12', '14:00')).toBe('14:30');
    expect(checkInAfter(landing('22:40'), '2027-02-12', '14:00')).toBe('23:30');
    expect(checkInAfter(landing('23:30'), '2027-02-12', '14:00')).toBe('23:30');
    expect(checkInAfter(landing('00:40', '2027-02-13'), '2027-02-12', '14:00')).toBe('23:30');
  });

  it('comes after the flight that was chosen', () => {
    const doc = withStay();
    const planned = applied(doc, chooseOfferOps(doc, doc.offers.late!, newId)).doc;
    const day = itemsInDay(planned, planned.days[0]!.id);
    expect(day.map((i) => [i.type, i.startTime])).toEqual([
      ['flight', '16:10'],
      ['stay', '21:00'],
    ]);
  });

  it('comes after the flight of a booking file', () => {
    const planned = confirm(withStay(), flights(segment('2027-02-12', '16:10', 'CGK', 'DPS')));
    expect(itemsInDay(planned, planned.days[0]!.id).map((i) => i.type)).toEqual(['flight', 'stay']);
  });

  it('comes after a flight that is earlier than the one the plan had', () => {
    const late = withStay();
    const planned = applied(late, chooseOfferOps(late, late.offers.late!, newId)).doc;
    const flight = itemsInDay(planned, planned.days[0]!.id)[0]!;
    // As plans from before were left: the room first, then the flight of the evening.
    const wrong = applied(planned, [
      { type: 'move_item', itemId: 'stay', dayId: planned.days[0]!.id, afterItemId: null },
      { type: 'update_item', itemId: 'stay', patch: { startTime: '14:00' } },
    ]).doc;
    const file = flights(segment('2027-02-12', '09:10', 'CGK', 'DPS'));
    const after = applied(
      wrong,
      proofConfirmOps(wrong, file, {
        paymentStatus: 'paid',
        itemIds: [flight.id],
        amountIdr: null,
        documentId: 'proof-1',
        newId,
      }),
    ).doc;
    expect(itemsInDay(after, after.days[0]!.id).map((i) => [i.type, i.startTime])).toEqual([
      ['flight', '09:10'],
      ['stay', '14:00'],
    ]);
  });

  it('waits for a flight that lands on the next day', () => {
    const doc = trip({ destinations: ['Osaka'], timeZone: 'Asia/Tokyo' });
    const planned = applied(doc, [
      stop('stay', doc.days[1]!.id, '14:00', 60, {
        type: 'stay',
        label: 'Hotel',
        endDate: '2027-02-15',
      }),
      stop('walk', doc.days[1]!.id, '18:00'),
    ]).doc;
    const night = {
      ...segment('2027-02-12', '21:50', 'CGK', 'KIX'),
      arriveDate: '2027-02-13',
      arriveTime: '14:10',
    };
    const after = confirm(planned, flights(night));
    expect(itemsInDay(after, after.days[1]!.id).map((i) => [i.id, i.startTime])).toEqual([
      ['stay', '16:30'],
      ['walk', '18:00'],
    ]);
    expect(travelDay(after, 0)).toMatchObject({ type: 'flight' });
    expect(travelDay(after, 1)).toBeNull();
  });

  it('goes back to its usual time with an earlier flight, or without one', () => {
    const night = structuredClone(offer);
    Object.assign(night.outbound[0]!, { arriveDate: '2027-02-13', arriveTime: '10:10' });
    const doc = withStay();
    const late = applied(doc, chooseOfferOps(doc, night, newId).filter(isPlan)).doc;
    expect(late.items.stay!.startTime).toBe('23:30');

    const morning = structuredClone(offer);
    Object.assign(morning.outbound[0]!, { departTime: '06:00', arriveTime: '09:00' });
    const early = applied(late, chooseOfferOps(late, morning, newId).filter(isPlan)).doc;
    expect(early.items.stay!.startTime).toBe('14:00');

    const flight = itemsInDay(late, late.days[0]!.id).find((i) => i.type === 'flight')!;
    const without = applied(late, removeOps(late, flight.id, NOW)).doc;
    expect(without.items.stay!.startTime).toBe('14:00');
    // A time the traveler chose has nothing to do with the flight.
    const own = applied(late, [
      { type: 'update_item', itemId: 'stay', patch: { startTime: '22:15' } },
    ]).doc;
    expect(removeOps(own, flight.id, NOW)).toEqual([{ type: 'remove_item', itemId: flight.id }]);
  });

  it('stays where it is when the traveler booked or locked it', () => {
    const doc = applied(withStay(), [{ type: 'set_lock', itemId: 'stay', locked: true }]).doc;
    const planned = applied(doc, chooseOfferOps(doc, doc.offers.late!, newId)).doc;
    expect(planned.items.stay!.startTime).toBe('14:00');
  });

  it('is never driven from to the airport at home', () => {
    const planned = withStay();
    const doc = applied(planned, [
      stop('fly', planned.days[0]!.id, '16:10', 175, {
        type: 'flight',
        label: 'CGK to DPS',
        flight: { from: 'CGK', to: 'DPS', number: null, international: false },
      }),
    ]).doc;
    expect(deriveLegs(doc, doc.days[0]!).map((l) => [l.from.id, l.to.id])).not.toContainEqual([
      'stay',
      'fly',
    ]);
  });

  it('is not the only thing nobody drives from to that airport', () => {
    const base = trip({ destinations: ['Bali'] });
    const [first, last] = [base.days[0]!.id, base.days.at(-1)!.id];
    const fly = (id: string, dayId: string, from: string, to: string) =>
      stop(id, dayId, '16:10', 175, {
        type: 'flight',
        label: `${from} to ${to}`,
        flight: { from, to, number: null, international: false },
      });
    const doc = applied(base, [
      stop('lunch', first, '12:00', 60, { type: 'food' }),
      fly('there', first, 'CGK', 'DPS'),
      stop('market', last, '12:00'),
      fly('home', last, 'DPS', 'CGK'),
    ]).doc;
    expect(deriveLegs(doc, doc.days[0]!)).toEqual([]);
    expect(deriveLegs(doc, doc.days.at(-1)!).map((l) => l.id)).toEqual(['market--home']);
  });
});

describe('a file about one half of a return fare', () => {
  const planned = () => {
    const doc = trip({ destinations: ['Bali'] });
    const flight = (itemId: string, day: number, from: string, to: string) =>
      stop(itemId, doc.days[day]!.id, '08:00', 100, {
        type: 'flight',
        label: `${from} to ${to}`,
        flight: { from, to, number: null, international: false },
      });
    return applied(doc, [
      flight('out', 0, 'CGK', 'DPS'),
      flight('in', 3, 'DPS', 'CGK'),
      {
        type: 'upsert_booking',
        bookingId: 'fare',
        patch: { title: 'Fare', category: 'flight', amountIdr: 4_000_000 },
      },
      { type: 'link_booking', target: { kind: 'item', itemId: 'out' }, bookingId: 'fare' },
      { type: 'link_booking', target: { kind: 'item', itemId: 'in' }, bookingId: 'fare' },
    ]).doc;
  };
  const oneWay = flights(segment('2027-02-12', '08:00', 'CGK', 'DPS'));
  const confirmed = (doc: ReturnType<typeof trip>) =>
    applied(
      doc,
      proofConfirmOps(doc, oneWay, {
        paymentStatus: 'paid',
        itemIds: ['out'],
        amountIdr: null,
        documentId: 'proof-1',
        newId,
      }),
    ).doc;

  it('leaves the other half to book', () => {
    const doc = planned();
    expect(coveredBooking(doc, ['out'])).toMatchObject({ bookingId: 'fare', left: [{ id: 'in' }] });
    const after = confirmed(doc);
    expect(after.bookings[after.items.out!.bookingId!]).toMatchObject({
      amountIdr: 3_000_001,
      paymentStatus: 'paid',
    });
    expect(after.items.in).toMatchObject({ bookingId: null, locked: false });
    expect(after.items.out!.locked).toBe(true);
  });

  it('never takes apart what was booked together before', () => {
    const doc = applied(planned(), [
      { type: 'upsert_booking', bookingId: 'fare', patch: { paymentStatus: 'paid' } },
    ]).doc;
    expect(coveredBooking(doc, ['out'])).toEqual({ bookingId: null, left: [] });
  });
});

it('finds the stay of a hotel file by its nights', () => {
  const doc = trip({ destinations: ['Bali'] });
  const planned = applied(doc, [
    stop('stay', doc.days[0]!.id, '14:00', 60, {
      type: 'stay',
      label: 'Guesthouse',
      endDate: '2027-02-15',
    }),
  ]).doc;
  const hotel = (checkIn: string, checkOut: string): ExtractedBooking => ({
    ...flights(),
    category: 'stay',
    provider: 'Sanur Hotel',
    stay: { checkIn, checkOut, sourcePage: 1 },
  });
  expect(matchProofItems(planned, hotel('2027-02-13', '2027-02-14'))).toEqual(['stay']);
  expect(matchProofItems(planned, hotel('2027-02-15', '2027-02-17'))).toEqual([]);
});

it('says that a stop of a copy that ended up in Ideas needs a look', () => {
  const story = buildStorySnapshot(withStops(), {
    slug: 'bali',
    title: 'Bali',
    tripState: 'planned',
    includeCosts: false,
    includeDates: false,
    publishedAt: NOW,
  });
  const copy = forkStory(
    story,
    {
      origin: 'Jakarta',
      startDate: '2027-03-01',
      travelers: { adults: 1, children: 0, infants: 0 },
      targetBudgetIdr: null,
      transportPreference: 'AUTO',
      note: '',
    },
    { tripId: 'trip-2', mutationId: 'fork', newId, now: NOW },
  );
  const lunch = Object.values(copy.items).find((i) => i.label === 'Lunch')!;
  const parked = applied(copy, [
    { type: 'move_item', itemId: lunch.id, dayId: null, afterItemId: null },
  ]).doc;
  const remix = {
    originals: { [lunch.id]: 'Lunch' },
    times: stopTimes(copy),
    checked: [lunch.id],
    reasons: {},
    source: { slug: 'bali', title: 'Bali', costs: null },
  };
  expect(remixDiff(parked, remix, false).entries[0]).toMatchObject({
    state: 'needs_attention',
    reason: 'Moved to Ideas',
  });

  const retimed = applied(copy, [
    { type: 'update_item', itemId: lunch.id, patch: { startTime: '20:15' } },
  ]).doc;
  expect(remixDiff(retimed, remix, false).entries[0]).toMatchObject({
    state: 'adapted',
    originalLabel: null,
    was: { day: 1, time: '13:00' },
  });
  const back = applied(
    retimed,
    restoreStopOps(retimed, lunch.id, 'Lunch', remix.times[lunch.id]),
  ).doc;
  expect(remixDiff(back, remix, false).entries[0]).toMatchObject({ state: 'kept', was: null });
});

it('knows the names people type for a place', () => {
  expect(feedNeedles('Jogja ')).toEqual(['yogyakarta']);
  expect(feedNeedles('KL')).toEqual(['kuala lumpur']);
  expect(feedNeedles('Gunung Bromo')).toEqual(['bromo']);
  expect(feedNeedles('Danau  Toba')).toEqual(['toba']);
  expect(feedNeedles('jawa barat')).toEqual(['bandung']);
  expect(feedNeedles('kota')).toEqual(['kota']);
  expect(feedNeedles('k')).toEqual(['k']);
  expect(feedNeedles('Bali')).toEqual(['bali']);
  expect(feedNeedles(null)).toEqual([]);
  expect(feedNeedles('Bali, Indonesia')).toEqual(['bali']);
  expect(feedNeedles('liburan ke bali 3 hari')).toEqual(['bali']);
  expect(feedNeedles('Indonesia')).toContain('yogyakarta');
});

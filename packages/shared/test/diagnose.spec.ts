import { describe, expect, it } from 'vitest';
import {
  autoMode,
  deriveLegs,
  diagnoseTrip,
  directionsUrl,
  emptyLiveContext,
  estimateRideFare,
  fromInstant,
  itemStart,
  leaveBy,
  leaveFrom,
  lacksFlight,
  resolveMode,
  rippleDay,
  supportsMode,
  type BriefValues,
  type EphemeralLiveContext,
  type LiveLeg,
  type LivePlace,
  type TripDocument,
  type TripOp,
} from '../src/index.js';
import { agent, applied, booking, NOW, stop, trip } from './helpers.js';

const leg = (durationMin: number | null, status: LiveLeg['status'] = 'ok'): LiveLeg => ({
  mode: 'DRIVE',
  status,
  durationMin,
  distanceM: null,
  polyline: null,
  steps: [],
  fare: null,
  betaNotice: false,
  message: null,
});
const place = (over: Partial<LivePlace> = {}): LivePlace => ({
  displayName: null,
  location: null,
  openingPeriods: null,
  rating: null,
  attribution: 'Google',
  ...over,
});
// 12 February 2027 is a Friday.
const daily = (open: number, close: number) =>
  Array.from({ length: 7 }, (_, weekday) => ({ weekday, open: open * 60, close: close * 60 }));
const live = (over: Partial<EphemeralLiveContext> = {}): EphemeralLiveContext => ({
  ...emptyLiveContext(NOW),
  ...over,
});
const codes = (doc: TripDocument, ctx = live(), except = ['NO_LODGING_NIGHT']) =>
  diagnoseTrip(doc, ctx)
    .map((d) => d.code)
    .filter((c) => !except.includes(c));
const plan = (...ops: ((day: string) => TripOp)[]) => {
  const doc = trip();
  return applied(
    doc,
    ops.map((op) => op(doc.days[0]!.id)),
  ).doc;
};
const flight =
  (id: string, startTime: string, endTime: string, international = false) =>
  (day: string) =>
    stop(id, day, startTime, 0, {
      type: 'flight',
      durationMin: null,
      endTime,
      flight: { from: 'CGK', to: 'DPS', number: null, international },
    });

describe('schedule rules', () => {
  it('says it shorter next to the stop itself', () => {
    const doc = trip();
    const dayId = doc.days[0]!.id;
    const both = applied(doc, [stop('a', dayId, '09:00', 120), stop('b', dayId, '10:00')]).doc;
    const found = diagnoseTrip(both, emptyLiveContext(NOW)).find((d) => d.code === 'TIME_OVERLAP')!;
    expect(found.message).toBe('Stop b starts before Stop a ends');
    expect(found.onStop).toBe('Starts before Stop a ends at 11:00');
  });

  it('lets you leave a stay after check-in, not at check-out', () => {
    const doc = trip();
    const dayId = doc.days[0]!.id;
    const night = applied(doc, [
      stop('s', dayId, '14:00', 0, {
        type: 'stay',
        durationMin: 30,
        endDate: '2027-02-15',
        endTime: '11:00',
      }),
    ]).doc;
    const item = night.items.s!;
    expect(leaveFrom(item)).toBe(itemStart(item)! + 30 * 60_000);
  });

  it('finds overlaps and offers a fix that resolves them', () => {
    const doc = plan(
      (d) => stop('a', d, '10:00', 120),
      (d) => stop('b', d, '11:00'),
    );
    const [found] = diagnoseTrip(doc, live());
    expect(found).toMatchObject({ code: 'TIME_OVERLAP', severity: 'error', itemIds: ['a', 'b'] });
    const fixed = applied(doc, found!.quickFix!.ops).doc;
    expect(codes(fixed)).not.toContain('TIME_OVERLAP');
    expect(fixed.items.b).toMatchObject({ startTime: '12:00', flexibility: 'flexible' });
  });

  it('names a clash once, whichever way round the day lists its stops', () => {
    const doc = plan(
      (d) => stop('a', d, '10:00', 90),
      (d) => ({ ...stop('b', d, '09:30', 60), afterItemId: 'a' }) as TripOp,
    );
    const legs = Object.fromEntries(deriveLegs(doc, doc.days[0]!).map((l) => [l.id, leg(20)]));
    expect(codes(doc, live({ legs }))).toEqual(['TIME_OVERLAP']);
  });

  it('offers no fix that would leave the day clashing somewhere else', () => {
    const doc = plan(
      (d) => stop('a', d, '10:00', 180),
      (d) => stop('b', d, '11:00', 60),
      (d) => stop('c', d, '12:30', 60),
      () => ({ type: 'set_lock', itemId: 'c', locked: true }) as TripOp,
    );
    for (const d of diagnoseTrip(doc, live())) {
      if (!d.quickFix) continue;
      const after = applied(doc, d.quickFix.ops).doc;
      expect(diagnoseTrip(after, live()).filter((x) => x.severity === 'error')).toEqual([]);
    }
  });

  it('separates impossible, tight and comfortable transfers', () => {
    const doc = plan(
      (d) => stop('a', d, '10:00'),
      (d) => stop('b', d, '11:30'),
    );
    const at = (min: number) => codes(doc, live({ legs: { 'a--b': leg(min) } }));
    expect(at(40)).toEqual(['IMPOSSIBLE_TRANSFER']);
    expect(at(25)).toEqual(['TIGHT_CONNECTION']);
    expect(at(20)).toEqual([]);
    expect(codes(doc, live({ legs: { 'a--b': leg(null, 'unavailable') } }))).toEqual([]);
  });

  it('carries a late landing past the stay to the stop after it', () => {
    const doc = plan(
      flight('f', '13:00', '17:00'),
      (d) =>
        stop('s', d, '14:00', 60, {
          type: 'stay',
          startDate: '2027-02-12',
          endDate: '2027-02-15',
        }),
      (d) => stop('a', d, '17:45', 60),
      (d) => stop('b', d, '19:00', 60),
    );
    const day = doc.days[0]!;
    const legs = Object.fromEntries(deriveLegs(doc, day).map((l) => [l.id, leg(20)]));
    const found = diagnoseTrip(doc, live({ legs })).find((d) => d.itemIds.at(-1) === 'a');
    // Lands 17:00, 45 min to get out, 20 min on the road, an hour to check in, 20 min to the stop.
    expect(found).toMatchObject({
      code: 'IMPOSSIBLE_TRANSFER',
      onStop: 'You would arrive 1 h 40 min late',
      quickFix: { label: 'Move 2 stops later' },
    });
    const fixed = applied(doc, found!.quickFix!.ops).doc;
    expect(diagnoseTrip(fixed, live({ legs })).filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('offers a time inside the opening hours, or a little more room', () => {
    const ctx = live({ places: { p: place({ openingPeriods: daily(9, 17) }) } });
    const late = plan((d) => stop('a', d, '18:00', 60, { placeId: 'p' }));
    expect(diagnoseTrip(late, ctx)[0]).toMatchObject({
      code: 'ARRIVES_AFTER_CLOSE',
      quickFix: { label: 'Move to 16:00' },
    });
    const early = plan((d) => stop('a', d, '07:00', 60, { placeId: 'p' }));
    expect(diagnoseTrip(early, ctx)[0]!.quickFix).toMatchObject({ label: 'Move to 09:00' });
    // Another stop is in the way, so there is no fix in one press.
    const taken = plan(
      (d) => stop('x', d, '10:00', 420),
      (d) => stop('a', d, '18:00', 60, { placeId: 'p' }),
    );
    expect(diagnoseTrip(taken, ctx)[0]!.quickFix).toBeNull();

    const tight = plan(
      (d) => stop('a', d, '10:00', 60),
      (d) => stop('b', d, '11:25', 60),
    );
    const legs = Object.fromEntries(deriveLegs(tight, tight.days[0]!).map((l) => [l.id, leg(20)]));
    expect(diagnoseTrip(tight, live({ legs }))[0]).toMatchObject({
      code: 'TIGHT_CONNECTION',
      quickFix: { label: 'Start 5 min later' },
    });
  });

  it('uses custom leg durations when live routing is unavailable', () => {
    let doc = plan(
      (d) => stop('a', d, '10:00'),
      (d) => stop('b', d, '12:00'),
    );
    doc = applied(doc, [
      {
        type: 'set_mode',
        target: {
          scope: 'leg',
          fromItemId: 'a',
          toItemId: 'b',
          mode: 'CUSTOM',
          customDurationMin: 90,
        },
      },
    ]).doc;
    expect(codes(doc, live({ legs: { 'a--b': leg(null, 'unavailable') } }))).toEqual([
      'IMPOSSIBLE_TRANSFER',
    ]);
  });

  it('keeps the time at the airport when nobody knows the road there', () => {
    const doc = plan((d) => stop('dinner', d, '17:00'), flight('f', '18:30', '19:20'));
    const [found] = diagnoseTrip(doc, live()).filter((d) => d.severity === 'error');
    expect(found).toMatchObject({
      code: 'FLIGHT_BUFFER_MISSED',
      onStop: 'You would be at the airport at least 1 h 30 min late',
    });
    const early = plan((d) => stop('lunch', d, '12:00'), flight('f', '18:30', '19:20'));
    expect(codes(early, live())).not.toContain('FLIGHT_BUFFER_MISSED');
  });

  it('names the stop, not the flight, when a landing comes later than planned', () => {
    const doc = plan((d) => stop('walk', d, '15:30'), flight('f', '15:00', '18:00'));
    const [found] = diagnoseTrip(doc, live()).filter((d) => d.severity === 'error');
    expect(found!.itemIds.at(-1)).toBe('walk');
    expect(found!.message).toContain('lands');
  });

  it('warns about stops hours before the flight there and after the flight home', () => {
    const doc = trip();
    const [first, last] = [doc.days[0]!.id, doc.days.at(-1)!.id];
    const late = applied(doc, [
      stop('lunch', first, '13:15'),
      flight('there', '15:55', '17:05')(first),
      flight('home', '10:20', '11:30')(last),
      stop('temple', last, '10:45'),
      stop('dinner', last, '18:00'),
    ]).doc;
    const found = diagnoseTrip(late, live()).filter((d) => d.code === 'TIME_OVERLAP');
    // The worst first.
    expect(found.map((d) => [d.itemIds.at(-1), d.severity, d.onStop])).toEqual([
      ['temple', 'error', 'Starts after your flight leaves at 10:20'],
      ['lunch', 'warning', 'Starts before your flight lands at 17:05'],
      ['dinner', 'warning', 'Starts after your flight leaves at 10:20'],
    ]);
  });

  it('applies airport buffers on both sides', () => {
    const arriving = plan(flight('f', '08:00', '11:00'), (d) => stop('lunch', d, '12:00'));
    expect(codes(arriving, live({ legs: { 'f--lunch': leg(30) } }))).toEqual([
      'FLIGHT_BUFFER_MISSED',
    ]);
    const leaving = plan((d) => stop('a', d, '10:00'), flight('f', '14:00', '17:00'));
    const ctx = live({ legs: { 'a--f': leg(45) } });
    expect(codes(leaving, ctx)).not.toContain('FLIGHT_BUFFER_MISSED');
    const [l] = deriveLegs(leaving, leaving.days[0]!);
    expect(fromInstant(leaveBy(l!, ctx)!, 'Asia/Makassar').time).toBe('11:15');
    const abroad = plan((d) => stop('a', d, '10:00'), flight('f', '14:00', '17:00', true));
    expect(codes(abroad, ctx)).toContain('FLIGHT_BUFFER_MISSED');
  });

  it('checks opening hours and stays honest without them', () => {
    const doc = plan((d) => stop('a', d, '17:40', 60, { placeId: 'p' }));
    const with_ = (openingPeriods: LivePlace['openingPeriods']) =>
      codes(doc, live({ places: { p: place({ openingPeriods }) } }));
    expect(codes(doc)).toEqual(['UNVERIFIED_HOURS']);
    expect(with_(daily(9, 21))).toEqual([]);
    expect(with_(daily(9, 18))).toEqual(['CLOSES_SOON']);
    expect(with_(daily(9, 17))).toEqual(['ARRIVES_AFTER_CLOSE']);
    expect(with_(daily(18, 22))).toEqual(['CLOSED_AT_VISIT']);
    expect(with_(daily(17, 2))).toEqual([]);
    expect(with_(daily(9, 21).filter((p) => p.weekday !== 5))).toEqual(['CLOSED_AT_VISIT']);
  });

  it('warns about long commutes, including legs to and from the stay', () => {
    const doc = trip();
    const [d1, d2] = doc.days;
    const next = applied(doc, [
      {
        type: 'add_item',
        itemId: 'hotel',
        dayId: d1!.id,
        item: {
          type: 'stay',
          label: 'Stay',
          startTime: '15:00',
          endDate: '2027-02-15',
          endTime: '11:00',
        },
      },
      stop('a', d2!.id, '09:00', 600),
    ]).doc;
    expect(deriveLegs(next, d2!).map((l) => [l.kind, l.id])).toEqual([
      ['from_stay', 'hotel--a'],
      ['to_stay', 'a--hotel'],
    ]);
    const at = (min: number) =>
      diagnoseTrip(next, live({ legs: { 'hotel--a': leg(min), 'a--hotel': leg(min) } })).filter(
        (d) => d.code === 'HIGH_COMMUTE_LOAD',
      );
    expect(at(75)).toEqual([]);
    expect(at(80)).toMatchObject([{ critical: false }]);
    expect(at(106)).toMatchObject([{ critical: true }]);
    expect(codes(next, live(), [])).not.toContain('NO_LODGING_NIGHT');
  });

  it('leaves the ride from the airport out of the travel of a day', () => {
    const doc = trip();
    const day = doc.days[0]!.id;
    const next = applied(doc, [
      {
        type: 'add_item',
        itemId: 'landing',
        dayId: day,
        item: {
          type: 'flight',
          label: 'CGK to DPS',
          startTime: '06:00',
          durationMin: 120,
          flight: { from: 'CGK', to: 'DPS', number: null, international: false },
        },
      },
      stop('a', day, '13:00'),
      stop('b', day, '17:00'),
    ]).doc;
    const load = (toFirst: number, toSecond: number) =>
      codes(
        next,
        live({ legs: { 'landing--a': leg(toFirst), 'a--b': leg(toSecond) } }),
        [],
      ).includes('HIGH_COMMUTE_LOAD');
    expect(load(160, 20)).toBe(false);
    expect(load(20, 160)).toBe(true);
  });

  it('reports each night without a stay, except the last day', () => {
    expect(diagnoseTrip(trip(), live()).filter((d) => d.code === 'NO_LODGING_NIGHT')).toHaveLength(
      3,
    );
  });

  it('flags a stop far from the others', () => {
    const doc = plan(
      ...['a', 'b', 'c'].map((id) => (d: string) => stop(id, d, undefined, 60, { placeId: id })),
    );
    const at = (lat: number) => place({ location: { lat, lng: 115.2 } });
    const found = diagnoseTrip(doc, live({ places: { a: at(-8.5), b: at(-8.51), c: at(-8.8) } }));
    expect(found.filter((d) => d.code === 'GEOGRAPHIC_OUTLIER')).toMatchObject([
      { itemIds: ['c'] },
    ]);
  });

  it('holds back findings for a day that is still being built', () => {
    const doc = plan(
      (d) => stop('a', d, '10:00', 120),
      (d) => stop('b', d, '11:00'),
    );
    const found = diagnoseTrip(doc, live({ checkingDayIds: [doc.days[0]!.id] }));
    expect(found.some((d) => d.dayId === doc.days[0]!.id)).toBe(false);
  });
});

describe('money and booking rules', () => {
  it('limits STALE_PRICE to unbooked Kiwi quotes older than 30 minutes', () => {
    const offer: TripOp = {
      type: 'put_offers',
      offers: [
        {
          offerRef: 'o',
          amountIdr: 5,
          travelers: 2,
          outbound: [
            {
              from: 'CGK',
              to: 'DPS',
              departDate: '2027-02-12',
              departTime: '08:00',
              arriveDate: '2027-02-12',
              arriveTime: '10:55',
              carrier: 'X',
              number: '1',
            },
          ],
          inbound: [],
          checkedBags: 0,
          bookingUrl: 'https://example.com/o',
          capturedAt: NOW,
          outdated: false,
        },
      ],
    };
    let doc = applied(trip(), [offer], { actor: 'system' }).doc;
    doc = applied(doc, [
      {
        type: 'upsert_booking',
        bookingId: 'k',
        patch: { title: 'F', category: 'flight' },
        offerRef: 'o',
      },
      ...booking('u', 5, []),
    ]).doc;
    const later = live({ now: '2027-02-01T04:00:00Z' });
    expect(codes(doc)).toEqual([]);
    expect(codes(doc, later)).toEqual(['STALE_PRICE']);
    const paid = applied(doc, [
      { type: 'upsert_booking', bookingId: 'k', patch: { paymentStatus: 'paid' } },
    ]).doc;
    expect(codes(paid, later)).toEqual([]);
  });

  it('reports overspending and bookings that no longer match the plan', () => {
    let doc = trip({ targetBudgetIdr: 100 });
    doc = applied(doc, [
      stop('a', doc.days[3]!.id, '10:00'),
      ...booking('bk', 150, ['a'], { paymentStatus: 'paid' }),
    ]).doc;
    doc = applied(doc, [
      {
        type: 'set_meta',
        patch: { dates: { value: { startDate: '2027-02-12', endDate: '2027-02-13' } } },
      },
    ]).doc;
    expect(codes(doc).sort()).toEqual(['BOOKING_MISMATCH', 'OVER_BUDGET']);
  });
});

describe('one ripple rule', () => {
  const lock = (itemId: string): TripOp => ({ type: 'set_lock', itemId, locked: true });
  const base = () =>
    plan(
      (d) => stop('a', d, '10:00', 90),
      (d) => stop('b', d, '11:00'),
      (d) => stop('c', d, '12:15'),
      (d) => stop('d', d, '15:00'),
    );
  const day = (doc: TripDocument) => doc.days[0]!.id;
  const starts = (ops: TripOp[]) =>
    ops.map((o) => o.type === 'update_item' && [o.itemId, o.patch.startTime]);

  it('shifts flexible stops and stops once slack absorbs the delay', () => {
    const doc = base();
    expect(starts(rippleDay(doc, live(), day(doc)).ops)).toEqual([
      ['b', '11:30'],
      ['c', '12:30'],
    ]);
  });

  it('never moves a preferred stop without consent, and proposes the move', () => {
    let doc = base();
    doc = applied(doc, [{ type: 'update_item', itemId: 'c', patch: { startTime: '12:15' } }]).doc;
    expect(rippleDay(doc, live(), day(doc)).blockedBy).toMatchObject({
      itemId: 'c',
      reason: 'preferred',
      proposedOp: { itemId: 'c' },
    });
    expect(rippleDay(doc, live(), day(doc), new Set(['c'])).blockedBy).toBeNull();
  });

  it('stops at a locked stop and at closing time', () => {
    const doc = applied(base(), [lock('b')]).doc;
    expect(rippleDay(doc, live(), day(doc))).toMatchObject({
      ops: [],
      blockedBy: { itemId: 'b', reason: 'locked' },
    });
    expect(diagnoseTrip(doc, live()).find((d) => d.code === 'TIME_OVERLAP')!.quickFix).toBeNull();
    const closing = plan(
      (d) => stop('a', d, '10:00', 120),
      (d) => stop('b', d, '11:00', 60, { placeId: 'p' }),
    );
    const ctx = live({ places: { p: place({ openingPeriods: daily(8, 12) }) } });
    expect(rippleDay(closing, ctx, day(closing)).blockedBy).toMatchObject({
      itemId: 'b',
      reason: 'closing',
    });
  });
});

describe('transport', () => {
  it('suggests a mode by distance, city and opt-in', () => {
    const input = { distanceKm: 5, isAirportLeg: false, city: 'Bali', motorbikeOptIn: false };
    expect(autoMode({ ...input, distanceKm: 0.6 })).toBe('WALK');
    expect(autoMode({ ...input, distanceKm: 0.6, isAirportLeg: true })).toBe('DRIVE');
    expect(autoMode({ ...input, city: 'Jakarta' })).toBe('TRANSIT');
    expect(autoMode(input)).toBe('DRIVE');
    expect(autoMode({ ...input, motorbikeOptIn: true })).toBe('TWO_WHEELER');
  });

  it('resolves leg, then day, then trip, then auto', () => {
    let doc = plan(
      (d) => stop('a', d),
      (d) => stop('b', d),
    );
    const mode = () => resolveMode(doc, deriveLegs(doc, doc.days[0]!)[0]!);
    expect(mode()).toEqual({ mode: 'DRIVE', source: 'auto' });
    // What Koper assumed is a suggestion, which may give way to a mode that has routes.
    doc = applied(
      doc,
      [{ type: 'set_meta', patch: { transportPreference: { value: 'WALK' } } }],
      agent(),
    ).doc;
    expect(mode()).toEqual({ mode: 'WALK', source: 'auto' });
    doc = applied(doc, [
      { type: 'set_meta', patch: { transportPreference: { value: 'WALK' } } },
    ]).doc;
    expect(mode()).toEqual({ mode: 'WALK', source: 'trip' });
    doc = applied(doc, [
      { type: 'set_mode', target: { scope: 'day', dayId: doc.days[0]!.id, mode: 'TRANSIT' } },
    ]).doc;
    expect(mode()).toEqual({ mode: 'TRANSIT', source: 'day' });
    doc = applied(doc, [
      {
        type: 'set_mode',
        target: { scope: 'leg', fromItemId: 'a', toItemId: 'b', mode: 'BICYCLE' },
      },
    ]).doc;
    expect(mode()).toEqual({ mode: 'BICYCLE', source: 'leg' });
  });

  it('says that the days in the air cannot happen, and which nights are paid for nothing', () => {
    const doc = trip({ origin: 'Jakarta', destinations: ['Tokyo'] });
    const [first, second, third] = doc.days;
    const planned = applied(doc, [
      {
        type: 'add_item',
        itemId: 'out',
        dayId: first!.id,
        item: {
          type: 'flight',
          label: 'Long way',
          startDate: '2027-02-12',
          startTime: '19:30',
          endDate: '2027-02-14',
          endTime: '01:00',
          flight: { from: 'CGK', to: 'HND', number: null, international: true },
        },
      },
      stop('stay', first!.id, '23:30', 30, { type: 'stay', endDate: '2027-02-15' }),
      ...['09:00', '12:00', '15:00'].map((at, i) => stop(`s${i}`, second!.id, at)),
      stop('late', third!.id, '09:00'),
    ]).doc;
    const found = (d: TripDocument) => diagnoseTrip(d, emptyLiveContext(NOW));
    expect(found(planned).find((d) => d.code === 'STILL_FLYING')).toMatchObject({
      severity: 'error',
      dayId: second!.id,
      message: 'You are still on the way on Day 2, so its 3 stops cannot happen',
      onStop: 'You land on 14 Feb at 01:00, so its 3 stops cannot happen',
    });
    expect(found(planned).flatMap((d) => d.itemIds)).not.toContain('late');
    const night = found(planned).find((d) => d.code === 'NIGHT_BEFORE_LANDING')!;
    expect(night).toMatchObject({ onStop: 'Starts 1 night before you can be there' });
    // It lands before dawn, so the bed of the night before is needed.
    const moved = applied(planned, night.quickFix!.ops).doc;
    expect(moved.items.stay).toMatchObject({
      dayId: second!.id,
      startDate: '2027-02-13',
      endDate: '2027-02-15',
      startTime: '23:30',
    });
    expect(found(moved).some((d) => d.code === 'NIGHT_BEFORE_LANDING')).toBe(false);
    const few = applied(planned, [
      { type: 'remove_item', itemId: 's1' },
      { type: 'remove_item', itemId: 's2' },
    ]).doc;
    expect(found(few).find((d) => d.itemIds.at(-1) === 's0')).toMatchObject({
      severity: 'error',
      onStop: 'Starts before you land on 14 Feb at 01:00',
    });
  });

  it('knows when the flights of a trip are missing', () => {
    const between = (from: string, to: string) =>
      trip({ origin: from, destinations: [to] } as Partial<BriefValues>);
    expect(lacksFlight(between('Jakarta', 'Bali'))).toBe(true);
    expect(lacksFlight(between('Jakarta', 'Bandung'))).toBe(false);
    const doc = between('Jakarta', 'Bali');
    const first = doc.days[0]!.id;
    const by = (type: 'flight' | 'transfer', dayId: string) =>
      lacksFlight(applied(doc, [stop('x', dayId, '08:00', 60, { type })]).doc);
    expect(by('flight', first)).toBe(false);
    // Somebody who comes by train or car has the way there on the first day.
    expect(by('transfer', first)).toBe(false);
    expect(by('transfer', doc.days[1]!.id)).toBe(true);
  });

  it('counts vehicles for the whole group and knows regional gaps', () => {
    expect(
      estimateRideFare({ city: 'Bali', mode: 'TWO_WHEELER', distanceKm: 5, travelers: 3 }).vehicles,
    ).toBe(3);
    expect(
      estimateRideFare({ city: 'Bali', mode: 'DRIVE', distanceKm: 5, travelers: 3 }).vehicles,
    ).toBe(1);
    expect(supportsMode('japan', 'TRANSIT')).toBe(false);
    expect(supportsMode('south_korea', 'DRIVE')).toBe(false);
    expect(supportsMode(null, 'DRIVE')).toBeNull();
    expect(
      new URL(
        directionsUrl({ origin: 'A & B', destination: 'C', mode: 'TRANSIT' }),
      ).searchParams.get('origin'),
    ).toBe('A & B');
  });
});

it('diagnoses a busy 7-day trip well within 300 ms', () => {
  let doc = trip({ dates: { startDate: '2027-02-12', endDate: '2027-02-18' } });
  const ops = doc.days.flatMap((d, i) =>
    Array.from({ length: 10 }, (_, n) =>
      stop(`s${i}-${n}`, d.id, `${String(8 + n).padStart(2, '0')}:00`, 70, { placeId: `p${n}` }),
    ),
  );
  doc = applied(doc, ops).doc;
  // The best of a few runs measures the code and not what else the machine is doing.
  const took = Array.from({ length: 5 }, () => {
    const t0 = performance.now();
    expect(diagnoseTrip(doc, live()).length).toBeGreaterThan(0);
    return performance.now() - t0;
  });
  expect(Math.min(...took)).toBeLessThan(300);
});

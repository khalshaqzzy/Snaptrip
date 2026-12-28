import type { SnaptripDataProvider, TripDocument } from '@snaptrip/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Limits } from '../../src/core/limits.js';
import { GoogleMaps } from '../../src/maps/google-maps.js';
import { Places } from '../../src/maps/places.js';
import { createTestDatabase, type TestDatabase } from '../support/database.js';
import { fakeGoogleMaps, SENTINEL } from '../support/google-maps.js';
import { itinerary, kiwiDown, kiwiFares } from '../support/kiwi.js';
import { startServer, type TestServer } from '../support/server.js';
import { apply, plannedTrip, stop } from '../support/trips.js';

const DAY = 24 * 60 * 60_000;
const PLACES = {
  temple: { lat: -8.51, lng: 115.26 },
  cafe: { lat: -8.45, lng: 115.3 },
  beach: { lat: -8.7, lng: 115.17 },
};

let database: TestDatabase;
let server: TestServer;
let provider: SnaptripDataProvider;
let trip: TripDocument;

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.drop());
beforeEach(async () => {
  await database.empty();
  // A server per test: what it remembers of providers must not leak into the next one.
  server = await startServer(database, { env: { GOOGLE_MAPS_SERVER_API_KEY: 'a-test-key' } });
  const ana = server.browser();
  await ana.signIn('ana');
  provider = ana.provider;
  trip = await plannedTrip(provider);
  return () => server.close();
});

const search = () => provider.travel.searchFlights({ tripId: trip.id });

describe('flight search', () => {
  it('searches again when the traveler changed the trip meanwhile', async () => {
    const dates = { value: { startDate: '2027-03-12', endDate: '2027-03-15' } };
    server.web.on('kiwi', async () => {
      if (server.web.to('kiwi').length === 1) {
        await apply(provider, trip, [{ type: 'set_meta', patch: { dates } }]);
      }
      return kiwiFares(itinerary(2_000_000));
    });
    const found = await search();
    expect(found.status).toBe('live');
    const asked = server.web.to('kiwi').map(({ body }) => body.params.arguments.departureDate);
    expect(asked).toEqual(['12/02/2027', '12/03/2027']);
    expect(Object.values(found.trip.offers)).toMatchObject([{ outdated: false }]);
  });

  it('asks in rupiah for the whole party and keeps fares in the trip', async () => {
    server.web.on('kiwi', () => kiwiFares(itinerary(2_150_000.4), itinerary(1_990_000.6, 'JT18')));
    const found = await search();
    expect(server.web.calls[0]!.body.params).toEqual({
      name: 'search-flight',
      arguments: {
        flyFrom: 'CGK',
        flyTo: 'DPS',
        departureDate: '12/02/2027',
        returnDate: '15/02/2027',
        adults: 2,
        currency: 'IDR',
        allow_self_transfer: false,
      },
    });
    expect(found.status).toBe('live');
    expect(found.offers.map((o) => [o.amountIdr, o.travelers])).toEqual([
      [1_990_001, 2],
      [2_150_000, 2],
    ]);
    expect(found.offers[0]!.outbound[0]).toEqual({
      from: 'CGK',
      to: 'DPS',
      departDate: '2027-02-12',
      departTime: '07:50',
      arriveDate: '2027-02-12',
      arriveTime: '10:45',
      carrier: 'Airline JT',
      number: 'JT18',
    });
    expect(Object.keys(found.trip.offers)).toHaveLength(2);
    expect((await provider.trips.get({ tripId: trip.id })).offers).toEqual(found.trip.offers);
  });

  it('shows five different fares and always a direct one', async () => {
    const stops = itinerary(0).outbound.segments;
    const changing = Array.from({ length: 7 }, (_, i) =>
      itinerary(1_000_000 + i, `GA${i}`, { outbound: { segments: [...stops, ...stops] } }),
    );
    server.web.on('kiwi', () =>
      kiwiFares(...changing, itinerary(3_000_000), itinerary(3_100_000), { price: 'odd' }),
    );
    const { offers } = await search();
    expect(offers.map((o) => o.amountIdr)).toEqual([
      1_000_000, 1_000_001, 1_000_002, 1_000_003, 3_000_000,
    ]);
    expect(new Set(offers.map((o) => o.capturedAt)).size).toBe(1);
  });

  it('leaves out a fare that does not make sense and keeps the others', async () => {
    const odd = itinerary(1_000_000, 'XX1', { bookingUrl: 'https://' });
    const backwards = itinerary(-5, 'YY1');
    server.web.on('kiwi', () => kiwiFares(odd, backwards, itinerary(2_000_000)));
    const { offers } = await search();
    expect(offers.map((o) => [o.amountIdr, o.bookingUrl])).toEqual([
      [1_000_000, 'https://www.kiwi.com/'],
      [2_000_000, 'https://www.kiwi.com/deep?flight=QZ104'],
    ]);
  });

  it('answers the same question from memory, then from an older answer when Kiwi is down', async () => {
    server.web.on('kiwi', () => kiwiFares(itinerary(2_000_000)));
    const first = await search();
    await search();
    expect(server.web.calls).toHaveLength(1);

    server.runtime.skip(25 * 60_000);
    // Its failures come as a success with an error inside.
    server.web.on('kiwi', () => kiwiDown());
    const second = await search();
    expect(second.status).toBe('cached');
    expect(second.offers[0]!.capturedAt).toBe(first.offers[0]!.capturedAt);
  });

  it('says that fares are unavailable instead of failing, and stops asking for a while', async () => {
    server.web.on('kiwi', () => new Response('busy', { status: 429 }));
    expect(await search()).toMatchObject({ status: 'unavailable', offers: [] });
    await search();
    const asked = server.web.calls.length;
    expect(await search()).toMatchObject({ status: 'unavailable' });
    expect(server.web.calls).toHaveLength(asked);
    expect(server.logs.join()).not.toContain('busy');
  });

  it('needs no flight for a trip over land and names what is missing for the others', async () => {
    trip = await apply(provider, trip, [
      { type: 'set_meta', patch: { destinations: { value: ['Bandung'] } } },
    ]);
    expect(await search()).toMatchObject({ status: 'not_needed', offers: [] });
    trip = await apply(provider, trip, [
      { type: 'set_meta', patch: { destinations: { value: ['Bali'] }, origin: { value: null } } },
    ]);
    await expect(search()).rejects.toThrow('Add where you travel from');
    expect(server.web.calls).toHaveLength(0);
  });
});

describe('booking sites', () => {
  it('asks one question for several opened sites, and forgets it with the stop', async () => {
    trip = await apply(provider, trip, [stop(trip, 'a'), stop(trip, 'b', '13:00')]);
    const at = { tripId: trip.id, itemId: 'a' };
    const links = await provider.handoff.links(at);
    expect(links.map((l) => [l.ota, l.prefilled])).toEqual([
      ['traveloka', false],
      ['tiket', false],
    ]);
    const [one, two] = await Promise.all([
      provider.handoff.opened({ ...at, ota: 'traveloka' }),
      provider.handoff.opened({ ...at, ota: 'tiket' }),
    ]);
    expect(one.id).toBe(two.id);
    const [check] = await provider.handoff.pending({ tripId: trip.id });
    expect([...check!.openedOtas].sort()).toEqual(['tiket', 'traveloka']);

    const bob = server.browser();
    await bob.signIn('bob');
    const close = { checkId: check!.id, outcome: 'dismissed' as const };
    await expect(bob.provider.handoff.close(close)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await provider.handoff.close(close);
    expect(await provider.handoff.pending({ tripId: trip.id })).toEqual([]);

    await provider.handoff.opened({ tripId: trip.id, itemId: 'b', ota: 'tiket' });
    await apply(provider, trip, [{ type: 'remove_item', itemId: 'b' }]);
    expect(await provider.handoff.pending({ tripId: trip.id })).toEqual([]);
  });
});

describe('live context', () => {
  const live = () => provider.trips.getLiveContext({ tripId: trip.id });
  const place = (itemId: string, placeId: string) => ({
    type: 'update_item' as const,
    itemId,
    patch: { placeId },
  });
  const routes = () => server.web.to('computeRoutes');

  beforeEach(async () => {
    fakeGoogleMaps(server.web, PLACES);
    trip = await apply(provider, trip, [
      stop(trip, 'a', '09:00'),
      stop(trip, 'b', '11:00'),
      stop(trip, 'c', '14:00'),
      place('a', 'temple'),
      place('b', 'cafe'),
      place('c', 'beach'),
    ]);
  });

  it('asks for a day at once, and afterwards only for what changed', async () => {
    const first = await live();
    expect(first.legs['a--b']).toMatchObject({ status: 'ok', durationMin: 10, distanceM: 4_200 });
    expect(Object.keys(first.legs)).toEqual(['a--b', 'b--c']);
    expect(routes()).toHaveLength(1);
    expect(routes()[0]!.body.intermediates).toEqual([{ placeId: 'cafe' }]);
    expect(server.web.calls.every((c) => !c.headers.get('x-goog-fieldmask')!.includes('*'))).toBe(
      true,
    );

    await live();
    trip = await apply(provider, trip, [{ type: 'remove_item', itemId: 'b' }]);
    await live();
    expect(routes()).toHaveLength(2);
    expect(routes()[1]!.body).not.toHaveProperty('intermediates');
    expect(server.web.to('/v1/places/')).toHaveLength(3);
  });

  it('keeps nothing of Google but coordinates, and those for less than 30 days', async () => {
    await live();
    await provider.travel.lookupPlaces({ tripId: trip.id, query: 'temple' });
    const { rows: tables } = await database.client.query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
    );
    for (const { tablename } of tables) {
      const { rows } = await database.client.query(`SELECT t::text FROM "${tablename}" t`);
      expect(JSON.stringify(rows)).not.toContain(SENTINEL);
    }
    expect(server.logs.join()).not.toContain(SENTINEL);
    const spots = () => database.client.query('SELECT place_id FROM place_coords_cache');
    expect((await spots()).rowCount).toBe(3);
    server.runtime.skip(29 * DAY + 1);
    await server.get(Places).sweep();
    expect((await spots()).rowCount).toBe(0);
  });

  it('says why for a ride it cannot know, and shows the others', async () => {
    trip = await apply(provider, trip, [
      stop(trip, 'd', '16:00'),
      {
        type: 'set_mode',
        target: { scope: 'leg', fromItemId: 'a', toItemId: 'b', mode: 'BICYCLE' },
      },
    ]);
    const { legs } = await live();
    expect(legs['a--b']).toMatchObject({ status: 'unavailable', betaNotice: true });
    expect(legs['a--b']!.message).toBe('No travel time for this here. Check it in Google Maps.');
    expect(legs['b--c']).toMatchObject({ status: 'ok' });
    expect(legs['c--d']!.message).toContain('Location is not known');
  });

  it('checks each ride alone when one of them has no road', async () => {
    server.web.on('computeRoutes', ({ body }) => {
      const alone = !body.intermediates;
      const known = body.destination.placeId === 'cafe';
      return { routes: alone && known ? [{ legs: [{ duration: '61s' }] }] : [] };
    });
    const { legs } = await live();
    expect(legs['a--b']).toMatchObject({ status: 'ok', durationMin: 2 });
    expect(legs['b--c']).toMatchObject({ status: 'unavailable' });
    expect(legs['b--c']!.message).toContain('no route');
  });

  it('goes on without times and hours when the month is used up', async () => {
    const month = server.runtime.iso().slice(0, 7);
    await database.client.query(
      `INSERT INTO sku_usage_counters (sku, month, calls)
       VALUES ('routes_essentials', $1, 1000000), ('place_hours', $1, 1000000)`,
      [month],
    );
    const context = await live();
    expect(context.legs['a--b']).toMatchObject({ status: 'unavailable' });
    expect(context.legs['a--b']!.message).toContain('used up');
    expect(context.places.temple).toMatchObject({ openingPeriods: null, location: PLACES.temple });
    expect(routes()).toHaveLength(0);
  });

  it('reads timetables of a day Google knows and moves the times back', async () => {
    trip = await apply(provider, trip, [
      {
        type: 'set_meta',
        patch: {
          destinations: { value: ['Singapore'] },
          timeZone: { value: 'Asia/Singapore' },
          dates: { value: { startDate: '2027-09-03', endDate: '2027-09-06' } },
        },
      },
    ]);
    server.web.on('computeRoutes', ({ body }) => ({
      routes: [
        {
          travelAdvisory: {
            transitFare: { currencyCode: 'SGD', units: '1', nanos: 500_000_000 },
          },
          legs: [
            {
              duration: '1500s',
              distanceMeters: 9_000,
              steps: [
                { travelMode: 'WALK', staticDuration: '120s' },
                { travelMode: 'WALK', staticDuration: '180s' },
                {
                  travelMode: 'TRANSIT',
                  staticDuration: '900s',
                  transitDetails: {
                    stopDetails: {
                      departureStop: { name: 'One' },
                      arrivalStop: { name: 'Two' },
                      departureTime: body.departureTime,
                    },
                    stopCount: 4,
                    transitLine: { nameShort: 'DT', vehicle: { name: { text: 'Subway' } } },
                  },
                },
              ],
            },
          ],
        },
      ],
    }));
    const ride = (await live()).legs['a--b']!;
    const asked = new Date(routes()[0]!.body.departureTime as string);
    expect(asked.getTime() - server.runtime.now().getTime()).toBeLessThan(90 * DAY);
    const departs = new Date(ride.steps[1]!.departureTime!);
    expect(departs.getUTCDay()).toBe(asked.getUTCDay());
    expect(departs.toISOString().slice(0, 10)).toBe('2027-09-03');
    expect(ride).toMatchObject({
      mode: 'TRANSIT',
      durationMin: 25,
      fare: { amount: 1.5, currency: 'SGD' },
    });
    expect(ride.steps.map((s) => [s.kind, s.durationMin, s.line])).toEqual([
      ['walk', 5, null],
      ['ride', 15, 'DT'],
    ]);
  });

  it('takes a train that has no price', async () => {
    trip = await apply(provider, trip, [
      {
        type: 'set_meta',
        patch: { destinations: { value: ['Seoul'] } },
      },
    ]);
    // What Singapore and Seoul answer: a fare without a currency or an amount.
    server.web.on('computeRoutes', () => ({
      routes: [
        {
          travelAdvisory: { transitFare: {} },
          legs: [{ duration: '1500s', distanceMeters: 9_000 }],
        },
      ],
    }));
    const { legs } = await live();
    expect(legs['a--b']).toMatchObject({
      mode: 'TRANSIT',
      status: 'ok',
      durationMin: 25,
      fare: null,
    });
  });

  it('does not count the way of a transfer a second time as a ride', async () => {
    const drive = { type: 'transfer', label: 'Drive to the coast', startTime: '12:30' } as const;
    const { dayId } = trip.items.b!;
    trip = await apply(provider, trip, [
      { type: 'add_item', itemId: 'move', dayId, item: { ...drive, durationMin: 60 } },
      place('move', 'beach'),
    ]);
    const part = { status: 'ok', durationMin: 0, message: 'Part of “Drive to the coast”' };
    const there = await live();
    expect(there.legs['a--b']).toMatchObject({ durationMin: 10 });
    expect(there.legs['b--move']).toMatchObject(part);
    // Pinned where it starts, it is the ride away from it that is the drive.
    trip = await apply(provider, trip, [place('move', 'cafe')]);
    expect((await live()).legs['move--c']).toMatchObject(part);
  });

  it('previews one ride, and only between neighbours', async () => {
    const at = { tripId: trip.id, fromItemId: 'a' };
    expect(
      await provider.travel.routeLeg({ ...at, toItemId: 'b', mode: 'TWO_WHEELER' }),
    ).toMatchObject({ mode: 'TWO_WHEELER', status: 'ok', betaNotice: true });
    await expect(
      provider.travel.routeLeg({ ...at, toItemId: 'c', mode: 'DRIVE' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('refuses to ask for every field', async () => {
    const maps = server.get(GoogleMaps);
    await expect(
      maps.call('place_hours', 'https://places.googleapis.com/', ['*']),
    ).rejects.toThrow();
  });

  it('shows the plan when Google answers in a shape nobody expected', async () => {
    server.web.on('v1/places/', () => ({ location: 'here', regularOpeningHours: 7 }));
    server.web.on('computeRoutes', () => ({ routes: 'none' }));
    const { legs } = await live();
    expect(Object.values(legs).map((leg) => leg.status)).toEqual(['unavailable', 'unavailable']);
  });

  it('gives each traveler a share of the free calls, and shows what is known after that', async () => {
    const limits = server.get(Limits);
    const { rows } = await database.client.query<{ id: string }>('SELECT id FROM users');
    try {
      for (;;) limits.take(`google:${rows[0]!.id}`, { max: 250, perMs: DAY });
    } catch {
      // All of today's share is gone now.
    }
    const { legs } = await live();
    expect(server.web.to('googleapis')).toHaveLength(0);
    expect(legs['a--b']).toMatchObject({ status: 'unavailable' });
  });

  it('works without a key', async () => {
    const quiet = await startServer(database);
    const ana = quiet.browser();
    await ana.signIn('ana');
    const context = await ana.provider.trips.getLiveContext({ tripId: trip.id });
    expect(context.legs['a--b']!.message).toContain('could not be checked');
    await quiet.close();
  });
});

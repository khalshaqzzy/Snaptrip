import { airportLocation, distanceKm, type LatLng } from '@snaptrip/shared';
import type { ReaderQuestion } from '../../src/ai/reader.js';
import { kiwiFares } from '../support/kiwi.js';
import type { FakeWeb } from '../support/web.js';

const AIRLINES = [
  ['QZ', 'AirAsia', '07:50', '18:10'],
  ['JT', 'Lion Air', '06:20', '16:40'],
  ['GA', 'Garuda Indonesia', '09:15', '19:30'],
  ['ID', 'Batik Air', '08:30', '17:20'],
] as const;

/** Fares for whatever is asked, each airline a little dearer than the one before. */
function kiwi(web: FakeWeb): void {
  web.on('kiwi', ({ body }) => {
    const asked = body.params.arguments as Record<'flyFrom' | 'flyTo', string> & {
      departureDate: string;
      returnDate: string;
      adults: number;
    };
    const iso = (day: string) => day.split('/').reverse().join('-');
    const later = (time: string) =>
      `${String(Number(time.slice(0, 2)) + 2).padStart(2, '0')}${time.slice(2)}`;
    const way = (
      from: string,
      to: string,
      day: string,
      at: string,
      code: string,
      name: string,
    ) => ({
      segments: [
        {
          from,
          to,
          carrier: code,
          carrierName: name,
          flightNumber: at.replace(':', ''),
          departureTime: `${iso(day)}T${at}:00`,
          arrivalTime: `${iso(day)}T${later(at)}:00`,
        },
      ],
    });
    return kiwiFares(
      ...AIRLINES.map(([code, name, out, back], i) => ({
        id: `kiwi-${code}`,
        price: (950_000 + i * 180_000) * asked.adults,
        bookingUrl: `https://www.kiwi.com/deep?flight=${code}`,
        baggage: { checkedBag: 0 },
        outbound: way(asked.flyFrom, asked.flyTo, asked.departureDate, out, code, name),
        inbound: way(asked.flyTo, asked.flyFrom, asked.returnDate, back, code, name),
      })),
    );
  });
}

/** Every place that is asked for exists, close to where the trip is, and is always open. */
function maps(web: FakeWeb): void {
  const spots = new Map<string, LatLng>();
  const found = (text: string, near: LatLng) => {
    // The same name in another city is another place.
    const id = `place-${text.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Math.round(near.lat)}`;
    const mark = [...text].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
    const at = { lat: near.lat + (mark % 9) / 400, lng: near.lng + (mark % 7) / 400 };
    spots.set(id, spots.get(id) ?? at);
    return shown(id, text);
  };
  const shown = (id: string, text = id) => {
    const { lat, lng } = spots.get(id) ?? airportLocation('DPS')!;
    return {
      id,
      displayName: { text },
      formattedAddress: 'A street',
      location: { latitude: lat, longitude: lng },
      regularOpeningHours: { periods: [{ open: { day: 0, hour: 0, minute: 0 } }] },
    };
  };
  web.on('places.googleapis.com/v1/places/', ({ url }) =>
    shown(decodeURIComponent(url.split('/').at(-1)!)),
  );
  web.on('places:searchText', ({ body }) => {
    const centre = body.locationBias?.circle?.center;
    const near = centre
      ? { lat: centre.latitude as number, lng: centre.longitude as number }
      : airportLocation('DPS')!;
    return { places: [found(body.textQuery as string, near)] };
  });
  web.on('directions/v2:computeRoutes', ({ body }) => {
    const points = [body.origin, ...(body.intermediates ?? []), body.destination].map(
      ({ location, placeId }): LatLng =>
        location
          ? { lat: location.latLng.latitude, lng: location.latLng.longitude }
          : spots.get(placeId)!,
    );
    const transit = body.travelMode === 'TRANSIT';
    // Google knows no trains of Japan and no timetables of Indonesia.
    if (transit && (points[0]!.lat > 20 || points[0]!.lat < 0)) return {};
    const speed = body.travelMode === 'WALK' ? 5 : 25;
    return {
      routes: [
        {
          legs: points.slice(1).map((point, i) => {
            const km = Math.max(0.3, distanceKm(points[i]!, point) * 1.3);
            const seconds = `${Math.round((km / speed) * 3600) + 120}s`;
            const ride = {
              travelMode: 'TRANSIT',
              staticDuration: seconds,
              transitDetails: {
                stopDetails: {
                  departureStop: { name: 'One' },
                  arrivalStop: { name: 'Two' },
                  departureTime: body.departureTime,
                },
                stopCount: 4,
                transitLine: { nameShort: 'Downtown Line', vehicle: { name: { text: 'MRT' } } },
              },
            };
            return {
              duration: seconds,
              distanceMeters: Math.round(km * 1000),
              polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
              steps: transit ? [ride] : [],
            };
          }),
        },
      ],
    };
  });
}

/** The return flight of `content/samples`, and nothing wrong with any story. */
export function readsAnything({ system }: ReaderQuestion): { text: string } {
  if (!system.includes('booking confirmations')) {
    return { text: '{"problem":"none","photo":null,"part":null,"day":null}' };
  }
  const way = (
    from: string,
    to: string,
    date: string,
    out: string,
    back: string,
    page: number,
  ) => ({
    ...{ from, to, depart_date: date, depart_time: out, arrive_date: date, arrive_time: back },
    ...{ carrier: 'Example Air', number: `XA10${page}`, page },
  });
  return {
    text: JSON.stringify({
      bookings: [
        {
          category: 'flight',
          provider: 'Example Air',
          confirmation_code: 'SAMPLE',
          total: 3_450_000,
          currency: 'IDR',
          payment_status: 'paid',
          passengers: 2,
          segments: [
            way('CGK', 'DPS', '2027-02-12', '09:10', '12:05', 1),
            way('DPS', 'CGK', '2027-02-15', '18:30', '19:20', 2),
          ],
          stay: null,
          confidence: 0.96,
          unsure: [],
        },
      ],
    }),
  };
}

export function playProviders(web: FakeWeb): void {
  kiwi(web);
  maps(web);
}

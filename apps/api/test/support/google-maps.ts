import type { FakeWeb, WebCall } from './web.js';

/** Words that must never be stored: each stands for something the terms of Google protect. */
export const SENTINEL = 'GOOGLESENTINEL';

export interface FakePlace {
  lat: number;
  lng: number;
  periods?: unknown[];
}

/** A small Google Maps with invented places. Every ride takes ten minutes. */
export function fakeGoogleMaps(web: FakeWeb, places: Record<string, FakePlace>) {
  const place = (id: string, at: FakePlace) => ({
    id,
    displayName: { text: `${SENTINEL} name ${id}` },
    formattedAddress: `${SENTINEL} address`,
    rating: 4.7,
    location: { latitude: at.lat, longitude: at.lng },
    ...(at.periods && { regularOpeningHours: { periods: at.periods } }),
  });
  web.on('places.googleapis.com/v1/places/', ({ url }: WebCall) => {
    const id = decodeURIComponent(url.split('/').at(-1)!);
    return places[id] ? place(id, places[id]) : new Response('{}', { status: 404 });
  });
  web.on('places:searchText', () => ({
    places: Object.entries(places).map(([id, at]) => place(id, at)),
  }));
  web.on('directions/v2:computeRoutes', ({ body }: WebCall) => ({
    routes: [
      {
        legs: Array.from({ length: (body.intermediates?.length ?? 0) + 1 }, () => ({
          duration: '600s',
          distanceMeters: 4_200,
          polyline: { encodedPolyline: `${SENTINEL}line` },
          steps: [],
        })),
      },
    ],
  }));
}

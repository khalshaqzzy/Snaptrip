import {
  airportForCity,
  airportLocation,
  distanceKm,
  type LatLng,
  type LivePlace,
  type TripDocument,
} from '@snaptrip/shared';
import { z } from 'zod';
import type { Db } from '../core/db.js';
import { Memo } from '../core/memo.js';
import { DAY_MS, HOUR_MS, MINUTE_MS, type Runtime } from '../core/runtime.js';
import type { GoogleMaps, Refusal } from './google-maps.js';
import { isMeant } from './meant.js';

/** Hours of a week rarely change within a day, and the free calls of a month are few. */
const KEEP_MS = 6 * HOUR_MS;
const RETRY_MS = MINUTE_MS;
/** The terms allow 30 days. The sweeper runs every hour, so a day less leaves room. */
const COORDS_MS = 29 * DAY_MS;
/** Places close or move, so what a name means is asked again now and then. */
const NAMES_MS = 180 * DAY_MS;
const ATTRIBUTION = 'Google Maps';
const DETAILS = 'https://places.googleapis.com/v1/places/';

const LocationSchema = z
  .object({ latitude: z.number(), longitude: z.number() })
  .transform((l) => ({ lat: l.latitude, lng: l.longitude }));
const PointSchema = z.object({
  day: z.int().min(0).max(6),
  hour: z.int().min(0).max(23).default(0),
  minute: z.int().min(0).max(59).default(0),
});
const TextSchema = z.object({ text: z.string() });
const DetailsSchema = z.object({
  location: LocationSchema.optional(),
  displayName: TextSchema.optional(),
  rating: z.number().optional(),
  regularOpeningHours: z
    .object({ periods: z.array(z.object({ open: PointSchema, close: PointSchema.optional() })) })
    .partial()
    // Hours in a shape we do not know are hours we do not know.
    .optional()
    .catch(undefined),
});
const SearchSchema = z.object({
  places: z
    .array(
      z.object({
        id: z.string(),
        displayName: TextSchema.optional(),
        formattedAddress: z.string().optional(),
        location: LocationSchema.optional(),
        types: z.array(z.string()).default([]),
      }),
    )
    .default([]),
});

export interface FoundPlace {
  placeId: string;
  displayName: string;
  address: string | null;
  location: LatLng;
  attribution: string;
}
/** Whether one more call may be made for this person. Asked only when a call is needed. */
export type Allowed = () => boolean;
export type Found<T> = { ok: true; value: T } | { ok: false; why: Refusal };

/** Google's places. Names, addresses, hours and ratings stay in memory, and only for a while. */
export class Places {
  private readonly details: Memo<Found<LivePlace>>;
  private readonly spots: Memo<Found<LatLng>>;
  /** Ids may be kept for good. Models name the same places again and again. */
  private readonly named: Memo<Found<string | null>>;

  constructor(
    private readonly db: Db,
    private readonly runtime: Runtime,
    private readonly maps: GoogleMaps,
  ) {
    this.details = new Memo(runtime, 2_000);
    this.spots = new Memo(runtime, 5_000);
    this.named = new Memo(runtime, 20_000);
  }

  /** With opening hours, which cost more. Without them when the month is used up. */
  async withHours(placeId: string, ask: Allowed): Promise<Found<LivePlace>> {
    const known = this.details.peek(placeId);
    if (known || !ask()) return known ?? { ok: false, why: 'down' };
    return this.details.get(placeId, () => this.askDetails(placeId), keep);
  }

  /** Only where it is. Coordinates may be kept for a while, so most of these cost nothing. */
  async located(placeId: string, ask: Allowed): Promise<Found<LivePlace>> {
    const known = this.details.peek(placeId);
    if (known) return known;
    const spot = await this.spot(placeId, ask);
    return spot.ok ? { ok: true, value: bare(spot.value) } : spot;
  }

  private async spot(placeId: string, ask: Allowed): Promise<Found<LatLng>> {
    const known = this.spots.peek(placeId);
    if (known || !ask()) return known ?? { ok: false, why: 'down' };
    return this.spots.get(placeId, () => this.askSpot(placeId), keep);
  }

  private async askSpot(placeId: string): Promise<Found<LatLng>> {
    const stored = await this.db
      .selectFrom('place_coords_cache')
      .select(['lat', 'lng'])
      .where('place_id', '=', placeId)
      .where('coords_fetched_at', '>', this.runtime.after(-COORDS_MS))
      .executeTakeFirst();
    if (stored) return { ok: true, value: stored };
    const answer = await this.maps.call('place_location', DETAILS + encodeURIComponent(placeId), [
      'location',
    ]);
    if (!answer.ok) return answer;
    const location = DetailsSchema.safeParse(answer.json).data?.location;
    if (!location) return { ok: false, why: 'refused' };
    await this.keepSpots([{ placeId, location }]);
    return { ok: true, value: location };
  }

  private async askDetails(placeId: string): Promise<Found<LivePlace>> {
    const answer = await this.maps.call('place_hours', DETAILS + encodeURIComponent(placeId), [
      'location',
      'displayName',
      'rating',
      'regularOpeningHours.periods',
    ]);
    if (!answer.ok) {
      if (answer.why !== 'used_up') return answer;
      const spot = await this.spot(placeId, () => true);
      return spot.ok ? { ok: true, value: bare(spot.value) } : spot;
    }
    const place = DetailsSchema.safeParse(answer.json).data;
    if (!place) return { ok: false, why: 'down' };
    if (place.location) await this.keepSpots([{ placeId, location: place.location }]);
    const periods = place.regularOpeningHours?.periods;
    return {
      ok: true,
      value: {
        displayName: place.displayName?.text ?? null,
        location: place.location ?? null,
        openingPeriods: periods?.length ? openingPeriods(periods) : null,
        rating: place.rating ?? null,
        attribution: ATTRIBUTION,
      },
    };
  }

  /** Places by name, near the trip, which can be in more than one part of a country. */
  async search(
    query: string,
    near: LatLng[],
    max = 5,
    language = 'en',
  ): Promise<Found<FoundPlace[]>> {
    const found = await this.ask(query, near, max, language);
    return found.ok ? { ok: true, value: found.value.map(({ isArea: _, ...p }) => p) } : found;
  }

  private async ask(
    query: string,
    near: LatLng[],
    max: number,
    language = 'en',
  ): Promise<Found<(FoundPlace & { isArea: boolean })[]>> {
    const answer = await this.maps.call(
      'place_search',
      'https://places.googleapis.com/v1/places:searchText',
      [
        'places.id',
        'places.displayName',
        'places.formattedAddress',
        'places.location',
        'places.types',
      ],
      {
        textQuery: query,
        pageSize: max,
        languageCode: language,
        ...(near.length && { locationBias: biasFor(near) }),
      },
    );
    if (!answer.ok) return answer;
    const answered = SearchSchema.safeParse(answer.json).data;
    if (!answered) return { ok: false, why: 'down' };
    const found = answered.places.flatMap((place) =>
      place.location
        ? {
            placeId: place.id,
            displayName: place.displayName?.text ?? query,
            address: place.formattedAddress ?? null,
            location: place.location,
            attribution: ATTRIBUTION,
            isArea: place.types.some((type) => AREAS.has(type)),
          }
        : [],
    );
    await this.keepSpots(found);
    return { ok: true, value: found };
  }

  /**
   * The place someone means by a name, or null when Google's best answers are something else. Google
   * always answers with something, so what it found has to look like what was asked for, and it has to
   * be where the trip is.
   */
  async byName(query: string, near: LatLng[], cities: string[]): Promise<Found<string | null>> {
    return this.idOf(
      query,
      areaOf(near),
      // In English, Kawah Putih is the White Crater. A traveler may use either name.
      near[0] && isAroundIndonesia(near[0]) ? ['en', 'id'] : ['en'],
      async (language) => {
        const answer = await this.search(query, near, 3, language);
        if (!answer.ok) return answer;
        const match = answer.value.find(
          (place) =>
            isMeant(query, place.displayName, cities.join(' ')) &&
            (near.length
              ? near.some((at) => distanceKm(at, place.location) < FAR_AWAY_KM)
              : // Nobody knows where the city is, so the address has to name it.
                cities.some((city) => fold(place.address ?? '').includes(fold(city)))),
        );
        return { ok: true, value: match?.placeId ?? null };
      },
    );
  }

  /** The id for a name in an area, from memory, from the table, or from Google in each way to ask. */
  private idOf<Way>(
    query: string,
    area: string,
    ways: Way[],
    ask: (way: Way) => Promise<Found<string | null>>,
  ): Promise<Found<string | null>> {
    const name = query.toLowerCase().replace(/\s+/g, ' ').trim();
    return this.named.get(
      `${name}|${area}`,
      async () => {
        const known =
          area &&
          (await this.db
            .selectFrom('place_names')
            .select('place_id')
            .where('name', '=', name)
            .where('area', '=', area)
            .where('found_at', '>', this.runtime.after(-NAMES_MS))
            .executeTakeFirst());
        if (known) return { ok: true, value: known.place_id };
        for (const way of ways) {
          const answer = await ask(way);
          if (!answer.ok) return answer;
          if (!answer.value) continue;
          // Without an area nobody checked where it is, so it is not kept for other trips.
          if (area) await this.keepName(name, area, answer.value);
          return answer;
        }
        return { ok: true, value: null };
      },
      (found) => (found.ok ? DAY_MS : RETRY_MS),
    );
  }

  private async keepName(name: string, area: string, placeId: string): Promise<void> {
    const found = { place_id: placeId, found_at: this.runtime.now() };
    await this.db
      .insertInto('place_names')
      .values({ name, area, ...found })
      .onConflict((c) => c.columns(['name', 'area']).doUpdateSet(found))
      .execute();
  }

  /** Where a city or island is. One without an airport of its own is looked up, once for everyone. */
  async city(name: string): Promise<LatLng | null> {
    const airport = airportLocation(airportForCity(name) ?? '');
    if (airport) return airport;
    // “Nara” alone finds a coffee shop near the server, “Nara city” the town in Japan. In English,
    // Pulau Seribu are the Thousand Islands.
    const ways = [[name], [`${name} city`], [name, 'id']] as [string, string?][];
    const found = await this.idOf(name, CITIES, ways, async ([query, language]) => {
      const answer = await this.ask(query, [], 3, language);
      if (!answer.ok) return answer;
      const match = answer.value.find((p) => p.isArea && isMeant(name, p.displayName));
      return { ok: true, value: match?.placeId ?? null };
    });
    if (!found.ok || !found.value) return null;
    const spot = await this.spot(found.value, () => true);
    return spot.ok ? spot.value : null;
  }

  /** The points to look for places of a trip around: the middle of its stops, and its cities. */
  async around(doc: TripDocument): Promise<LatLng[]> {
    const cities = await Promise.all(doc.brief.destinations.value.map((name) => this.city(name)));
    const known = cities.filter((at) => at !== null);
    // The middle of stops in several cities is a place between them.
    if (known.length > 1) return known;
    const middle = await this.middle(doc);
    return middle ? [middle, ...known] : known;
  }

  private async middle(doc: TripDocument): Promise<LatLng | null> {
    const ids = Object.values(doc.items).flatMap((item) => item.placeId ?? []);
    const stored = ids.length
      ? await this.db
          .selectFrom('place_coords_cache')
          .select(['lat', 'lng'])
          .where('place_id', 'in', ids)
          .where('coords_fetched_at', '>', this.runtime.after(-COORDS_MS))
          .execute()
      : [];
    if (!stored.length) return null;
    const middle = (values: number[]) =>
      values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
    return { lat: middle(stored.map((s) => s.lat)), lng: middle(stored.map((s) => s.lng)) };
  }

  private async keepSpots(found: { placeId: string; location: LatLng }[]): Promise<void> {
    if (!found.length) return;
    const now = this.runtime.now();
    const rows = [...new Map(found.map((f) => [f.placeId, f.location]))]
      .map(([id, at]) => ({ place_id: id, ...at, coords_fetched_at: now }))
      // In one order for everyone, or two searches at the same time wait for each other for ever.
      .sort((a, b) => (a.place_id < b.place_id ? -1 : 1));
    await this.db
      .insertInto('place_coords_cache')
      .values(rows)
      .onConflict((c) =>
        c.column('place_id').doUpdateSet((eb) => ({
          lat: eb.ref('excluded.lat'),
          lng: eb.ref('excluded.lng'),
          coords_fetched_at: eb.ref('excluded.coords_fetched_at'),
        })),
      )
      .execute();
  }

  async sweep(): Promise<void> {
    await this.db
      .deleteFrom('place_coords_cache')
      .where('coords_fetched_at', '<', this.runtime.after(-COORDS_MS))
      .execute();
    await this.db
      .deleteFrom('place_names')
      .where('found_at', '<', this.runtime.after(-NAMES_MS))
      .execute();
  }
}

/** A place that Google does not know stays unknown. The rest is worth another try soon. */
const keep = (found: Found<unknown>) => (found.ok || found.why === 'refused' ? KEEP_MS : RETRY_MS);

const bare = (location: LatLng): LivePlace => ({
  displayName: null,
  location,
  openingPeriods: null,
  rating: null,
  attribution: ATTRIBUTION,
});

/** “Đà Lạt” and “Da Lat” are one city. */
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

const FAR_AWAY_KM = 200;
/** The names of cities stand beside those of stops, in an area of their own. */
const CITIES = 'cities';
/** What towns, regions and islands are to Google, unlike a shop that has the name of one. */
const AREAS = new Set(['political', 'natural_feature', 'colloquial_area', 'archipelago', 'island']);

/** Points this close are one part of the country, and the first one stands for all. */
const ONE_AREA_KM = 100;
const isOneArea = ([first, ...others]: LatLng[]) =>
  others.every((at) => distanceKm(first!, at) < ONE_AREA_KM);
const areaOf = (near: LatLng[]) =>
  (isOneArea(near) ? near.slice(0, 1) : near)
    .map(({ lat, lng }) => `${lat.toFixed(0)},${lng.toFixed(0)}`)
    .join(';');

/** Google prefers what lies in here. Around one point a circle does, cities apart need a frame. */
function biasFor(near: LatLng[]) {
  const point = (lat: number, lng: number) => ({ latitude: lat, longitude: lng });
  const { lat, lng } = near[0]!;
  if (isOneArea(near)) return { circle: { center: point(lat, lng), radius: 50_000 } };
  const [lats, lngs] = [near.map((at) => at.lat), near.map((at) => at.lng)];
  const margin = 0.4;
  return {
    rectangle: {
      low: point(Math.min(...lats) - margin, Math.min(...lngs) - margin),
      high: point(Math.max(...lats) + margin, Math.max(...lngs) + margin),
    },
  };
}
const isAroundIndonesia = ({ lat, lng }: LatLng) => lat > -11 && lat < 6 && lng > 95 && lng < 141;
const DAY_MIN = 1440;

/** Google counts from the opening to the closing; ours are per day, up to the next one. */
function openingPeriods(
  periods: { open: z.infer<typeof PointSchema>; close?: z.infer<typeof PointSchema> | undefined }[],
): NonNullable<LivePlace['openingPeriods']> {
  const at = (p: z.infer<typeof PointSchema>) => p.day * DAY_MIN + p.hour * 60 + p.minute;
  return periods.flatMap(({ open, close }) => {
    let from = at(open);
    // Without a closing time the place never closes.
    let to = close ? at(close) : from + 7 * DAY_MIN;
    if (to <= from) to += 7 * DAY_MIN;
    const days = [];
    while (from < to) {
      const [day, minute] = [Math.floor(from / DAY_MIN), from % DAY_MIN];
      const whole = to - from <= DAY_MIN;
      const end = whole ? to : (day + 1) * DAY_MIN;
      const close = end % DAY_MIN;
      days.push({ weekday: day % 7, open: minute, close: close === 0 ? DAY_MIN : close });
      from = end;
    }
    return days;
  });
}

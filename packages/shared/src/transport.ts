import type { LatLng, ModePreference, TravelMode } from './common.js';
import { isIndonesianZone } from './geography.js';
import { peopleOn } from './party.js';
import type { EphemeralLiveContext, LiveLeg } from './live.js';
import { deriveLegs, itemsInDay, leaveFrom, type DerivedLeg } from './schedule.js';
import { fromInstant, itemEnd, itemStart, MINUTE_MS } from './time.js';
import type { Item, TripDocument } from './trip.js';

export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type RoutedMode = Exclude<TravelMode, 'CUSTOM'>;

/**
 * Modes for which Google Routes returned a route in the provider check of 27 December 2026
 * (one city-centre pair per city). See docs/spikes/provider-findings.md.
 */
export const REGION_MODES = {
  indonesia: ['DRIVE', 'TRANSIT', 'TWO_WHEELER', 'WALK'],
  singapore: ['DRIVE', 'TRANSIT', 'TWO_WHEELER', 'WALK', 'BICYCLE'],
  japan: ['DRIVE', 'WALK', 'BICYCLE'],
  south_korea: ['TRANSIT'],
  france: ['DRIVE', 'TRANSIT', 'WALK', 'BICYCLE'],
} as const satisfies Record<string, readonly RoutedMode[]>;
export type KnownRegion = keyof typeof REGION_MODES;

/** false when live routing is known to be missing; true or null (not checked) otherwise. */
export function supportsMode(region: KnownRegion | null, mode: RoutedMode): boolean | null {
  return region ? (REGION_MODES[region] as readonly RoutedMode[]).includes(mode) : null;
}

const TRANSIT_CITIES = new Set(['jakarta', 'singapore', 'london', 'paris', 'seoul']);

export interface AutoModeInput {
  distanceKm: number | null;
  isAirportLeg: boolean;
  city: string | null;
  motorbikeOptIn: boolean;
}

export function autoMode(input: AutoModeInput): RoutedMode {
  if (input.isAirportLeg) return 'DRIVE';
  if (input.distanceKm !== null && input.distanceKm < 1) return 'WALK';
  if (input.city && TRANSIT_CITIES.has(input.city.trim().toLowerCase())) return 'TRANSIT';
  return input.motorbikeOptIn ? 'TWO_WHEELER' : 'DRIVE';
}

export interface ResolvedMode {
  mode: TravelMode;
  source: 'leg' | 'day' | 'trip' | 'auto';
}

/** Leg > Day > Trip > Auto. */
export function resolveMode(
  doc: TripDocument,
  leg: DerivedLeg,
  hints: Partial<AutoModeInput> = {},
): ResolvedMode {
  if (leg.override) return { mode: leg.override.mode, source: 'leg' };
  const day: ModePreference | null | undefined = doc.days.find(
    (d) => d.id === leg.dayId,
  )?.transportMode;
  if (day && day !== 'AUTO') return { mode: day, source: 'day' };
  const { value: trip, provenance } = doc.brief.transportPreference;
  // An explicit AUTO on a day opts that day out of the trip-wide mode.
  if (day !== 'AUTO' && trip !== 'AUTO') {
    // What Koper assumed is a suggestion, which gives way where there are no such routes.
    return { mode: trip, source: provenance === 'stated' ? 'trip' : 'auto' };
  }
  const isAirportLeg = leg.from.type === 'flight' || leg.to.type === 'flight';
  return {
    mode: autoMode({
      distanceKm: null,
      city: doc.brief.destinations.value[0] ?? null,
      motorbikeOptIn: false,
      ...hints,
      isAirportLeg,
    }),
    source: 'auto',
  };
}

export const AIRPORT_BUFFERS_MIN = {
  domestic: { arrival: 45, departure: 120 },
  international: { arrival: 75, departure: 180 },
} as const;

export function airportBuffer(flight: Item, side: 'arrival' | 'departure'): number {
  return AIRPORT_BUFFERS_MIN[flight.flight?.international ? 'international' : 'domestic'][side];
}

/** Landing at this hour or later leaves time for the bed only, after bags, border and the ride. */
export const LATE_LANDING = { domestic: '18:00', international: '16:30' } as const;
/** The local time of a landing that leaves nothing of the day, or null. */
export function lateLanding(flight: Item): string | null {
  const end = itemEnd(flight);
  if (flight.type !== 'flight' || end === null) return null;
  const { time } = fromInstant(end, flight.endZone);
  return time >= LATE_LANDING[flight.flight?.international ? 'international' : 'domestic']
    ? time
    : null;
}

/** Before this hour a flight home leaves no time on its day, after the way there and check-in. */
export const EARLY_FLIGHT = { domestic: '12:00', international: '14:00' } as const;
/**
 * The flight that takes a whole day for itself, or null: a late landing or a night on the plane on
 * the first day, an early flight home on the last.
 */
export function travelDay(doc: TripDocument, index: number): Item | null {
  const day = doc.days[index];
  if (!day) return null;
  const flights = itemsInDay(doc, day.id).filter((i) => i.type === 'flight' && i.startTime);
  const [first, last] = [flights[0], flights.at(-1)];
  if (index === 0 && first) {
    const overnight = first.startDate && first.endDate && first.endDate > first.startDate;
    if (overnight || lateLanding(first)) return first;
  }
  if (index > 0 && index === doc.days.length - 1 && last) {
    const latest = EARLY_FLIGHT[last.flight?.international ? 'international' : 'domestic'];
    if (last.startTime! < latest) return last;
  }
  return null;
}

export interface LegTiming {
  /** null when neither live routing nor a custom duration is available. */
  travelMin: number | null;
  /** Fixed time around the trip: the stored buffer plus airport time. */
  bufferMin: number;
}

export function legTiming(leg: DerivedLeg, live: EphemeralLiveContext): LegTiming {
  const stored = leg.override;
  const liveLeg = live.legs[leg.id];
  const usable = liveLeg && liveLeg.status !== 'unavailable' ? liveLeg.durationMin : null;
  const travelMin = stored?.mode === 'CUSTOM' ? stored.customDurationMin : usable;
  let bufferMin = stored?.bufferMin ?? 0;
  if (leg.from.type === 'flight') bufferMin += airportBuffer(leg.from, 'arrival');
  if (leg.to.type === 'flight') bufferMin += airportBuffer(leg.to, 'departure');
  return { travelMin, bufferMin };
}

/**
 * When you can really leave each stop. A stay waits for whoever arrives late, so a late landing
 * reaches the stop after check-in; every other stop counts from its own plan.
 */
export function departures(
  legs: readonly DerivedLeg[],
  live: EphemeralLiveContext,
): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const leg of legs) {
    if (leg.kind === 'from_stay') continue;
    if (!out.has(leg.from.id)) out.set(leg.from.id, leaveFrom(leg.from));
    if (leg.kind !== 'stop' || leg.to.type !== 'stay') continue;
    const [left, planned] = [out.get(leg.from.id) ?? null, leaveFrom(leg.to)];
    const { travelMin } = legTiming(leg, live);
    const arrival =
      left === null || travelMin === null
        ? null
        : left + (travelMin + legTiming(leg, live).bufferMin) * MINUTE_MS;
    const checkedIn = arrival === null ? null : arrival + (leg.to.durationMin ?? 0) * MINUTE_MS;
    out.set(
      leg.to.id,
      planned === null || checkedIn === null ? planned : Math.max(planned, checkedIn),
    );
  }
  return out;
}

/** Latest instant to leave for a leg's destination, or null when it cannot be known. */
export function leaveBy(leg: DerivedLeg, live: EphemeralLiveContext): number | null {
  const arrive = itemStart(leg.to);
  const { travelMin } = legTiming(leg, live);
  if (arrive === null || travelMin === null) return null;
  const airport = leg.to.type === 'flight' ? airportBuffer(leg.to, 'departure') : 0;
  return arrive - (travelMin + airport + (leg.override?.bufferMin ?? 0)) * MINUTE_MS;
}

interface FareRate {
  baseIdr: number;
  perKmIdr: number;
}
/** Team-authored planning estimates, never live prices. Bump the version when editing rates. */
export const RIDE_FARES = {
  version: '2026-12-27',
  cities: {
    jakarta: {
      car: { baseIdr: 12_000, perKmIdr: 5_500 },
      motorbike: { baseIdr: 9_000, perKmIdr: 2_700 },
    },
    bali: {
      car: { baseIdr: 14_000, perKmIdr: 6_000 },
      motorbike: { baseIdr: 9_000, perKmIdr: 2_600 },
    },
    yogyakarta: {
      car: { baseIdr: 11_000, perKmIdr: 4_800 },
      motorbike: { baseIdr: 8_000, perKmIdr: 2_300 },
    },
    default: {
      car: { baseIdr: 13_000, perKmIdr: 5_500 },
      motorbike: { baseIdr: 9_000, perKmIdr: 2_600 },
    },
  } as Record<string, { car: FareRate; motorbike: FareRate }>,
} as const;

/** Whole-group ride-hailing range. A car seats 4 and a motorbike carries 1 passenger. */
export function estimateRideFare(input: {
  city: string;
  mode: 'DRIVE' | 'TWO_WHEELER';
  distanceKm: number;
  travelers: number;
}): { minIdr: number; maxIdr: number; vehicles: number } {
  const rates = RIDE_FARES.cities[input.city.trim().toLowerCase()] ?? RIDE_FARES.cities.default!;
  const rate = input.mode === 'DRIVE' ? rates.car : rates.motorbike;
  const vehicles = Math.ceil(input.travelers / (input.mode === 'DRIVE' ? 4 : 1));
  const fare = (rate.baseIdr + rate.perKmIdr * input.distanceKm) * vehicles;
  const round = (n: number) => Math.round(n / 1000) * 1000;
  return { minIdr: round(fare * 0.9), maxIdr: round(fare * 1.3), vehicles };
}

/** What a car or motorbike costs the whole group. null outside Indonesia, which the table covers. */
export function rideFare(
  doc: TripDocument,
  mode: TravelMode,
  route: LiveLeg | undefined,
  travelers: number,
): { minIdr: number; maxIdr: number } | null {
  if ((mode !== 'DRIVE' && mode !== 'TWO_WHEELER') || !route?.distanceM) return null;
  if (!isIndonesianZone(doc.brief.timeZone.value)) return null;
  return estimateRideFare({
    city: doc.brief.destinations.value[0] ?? '',
    mode,
    distanceKm: route.distanceM / 1000,
    travelers,
  });
}

/**
 * What all rides of the trip cost together, and how many of them have no price yet. null without a
 * paid ride.
 */
export function ridesCost(
  doc: TripDocument,
  live: EphemeralLiveContext,
): { minIdr: number; maxIdr: number; unknown: number } | null {
  const sum = { minIdr: 0, maxIdr: 0, unknown: 0 };
  let paid = false;
  for (const leg of doc.days.flatMap((day) =>
    deriveLegs(doc, day).map((l) => ({ ...l, people: peopleOn(doc, day.id) })),
  )) {
    const route = live.legs[leg.id];
    const wanted = resolveMode(doc, leg);
    const mode = wanted.source === 'auto' ? (route?.mode ?? wanted.mode) : wanted.mode;
    if (mode !== 'DRIVE' && mode !== 'TWO_WHEELER' && mode !== 'TRANSIT') continue;
    if (route?.status === 'ok' && route.distanceM === 0) continue;
    paid = true;
    const fare = rideFare(doc, mode, route, leg.people);
    if (!fare) sum.unknown += 1;
    sum.minIdr += fare?.minIdr ?? 0;
    sum.maxIdr += fare?.maxIdr ?? 0;
  }
  return paid ? sum : null;
}

/** Keyless Google Maps directions link. */
export function directionsUrl(input: {
  origin: string;
  destination: string;
  originPlaceId?: string | null;
  destinationPlaceId?: string | null;
  mode: TravelMode;
}): string {
  const travelmode = {
    DRIVE: 'driving',
    TRANSIT: 'transit',
    TWO_WHEELER: 'two-wheeler',
    WALK: 'walking',
    BICYCLE: 'bicycling',
    CUSTOM: null,
  }[input.mode];
  const url = new URL('https://www.google.com/maps/dir/?api=1');
  url.searchParams.set('origin', input.origin);
  url.searchParams.set('destination', input.destination);
  if (input.originPlaceId) url.searchParams.set('origin_place_id', input.originPlaceId);
  if (input.destinationPlaceId)
    url.searchParams.set('destination_place_id', input.destinationPlaceId);
  if (travelmode) url.searchParams.set('travelmode', travelmode);
  return url.toString();
}

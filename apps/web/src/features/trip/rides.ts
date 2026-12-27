import {
  deriveLegs,
  directionsUrl,
  estimateRideFare,
  itemsInDay,
  leaveBy,
  leaveFrom,
  legTiming,
  resolveMode,
  type DerivedLeg,
  type EphemeralLiveContext,
  type LiveLeg,
  type TravelMode,
  type TripDocument,
} from '@snaptrip/shared';
import { clock, idrRange } from '../../lib/format.js';

export interface Ride {
  leg: DerivedLeg;
  mode: TravelMode;
  /** Chosen for this ride, its day or the trip; otherwise a suggestion. */
  chosen: boolean;
  route: LiveLeg | undefined;
  minutes: number | null;
  /** The time shown belongs to the previous plan and is being checked again. */
  updating: boolean;
  /** Why there is no time, in the traveler's words. */
  problem: string | null;
  leaveAt: string | null;
  /** When you get there, if leaving on time is no longer possible. */
  lateAt: string | null;
}

export function rideOf(
  doc: TripDocument,
  live: EphemeralLiveContext,
  leg: DerivedLeg,
  checking: boolean,
): Ride {
  const route = live.legs[leg.id];
  const wanted = resolveMode(doc, leg);
  const mode = wanted.source === 'auto' ? (route?.mode ?? wanted.mode) : wanted.mode;
  const outdated = mode !== 'CUSTOM' && route?.mode !== mode;
  const known = legTiming(leg, live).travelMin;
  const updating = checking && (outdated || !route || route.status === 'updating');
  const leave = outdated ? null : leaveBy(leg, live);
  const from = leg.from;
  const over = leg.kind === 'stop' ? leaveFrom(from) : null;
  const late = leave !== null && over !== null && leave < over && known !== null;
  return {
    leg,
    mode,
    chosen: wanted.source !== 'auto',
    route,
    minutes: outdated && !updating ? null : known,
    updating,
    problem:
      updating || mode === 'CUSTOM' || (known !== null && !outdated)
        ? null
        : (route?.message ?? 'No route found for this ride'),
    leaveAt:
      leave === null || late
        ? null
        : clock(leave, from.type === 'flight' ? from.endZone : from.startZone),
    lateAt: late
      ? clock(over + (known + legTiming(leg, live).bufferMin) * 60_000, leg.to.startZone)
      : null,
  };
}

export const ridesOfDay = (
  doc: TripDocument,
  live: EphemeralLiveContext,
  dayId: string,
  checking: boolean,
): Ride[] => {
  const day = doc.days.find((d) => d.id === dayId);
  return day ? deriveLegs(doc, day).map((leg) => rideOf(doc, live, leg, checking)) : [];
};

/** What the ride costs the whole group. Never part of the trip total. */
export function rideCost(
  doc: TripDocument,
  mode: TravelMode,
  route: LiveLeg | undefined,
  travelers: number,
): string | null {
  if (route?.fare) {
    const fare = new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: route.fare.currency,
      maximumFractionDigits: route.fare.amount % 1 ? 2 : 0,
    }).format(route.fare.amount);
    return `${fare} per person`;
  }
  const fare = localFare(doc, mode, route, travelers);
  return fare && idrRange(fare.minIdr, fare.maxIdr);
}

function localFare(
  doc: TripDocument,
  mode: TravelMode,
  route: LiveLeg | undefined,
  travelers: number,
): { minIdr: number; maxIdr: number } | null {
  if ((mode !== 'DRIVE' && mode !== 'TWO_WHEELER') || !route?.distanceM) return null;
  // The fare table covers Indonesian ride-hailing only.
  if (!/^Asia\/(Jakarta|Pontianak|Makassar|Jayapura)$/.test(doc.brief.timeZone.value)) return null;
  return estimateRideFare({
    city: doc.brief.destinations.value[0] ?? '',
    mode,
    distanceKm: route.distanceM / 1000,
    travelers,
  });
}

/** What the rides of some days cost together, as far as it is known. */
export function ridesCost(doc: TripDocument, rides: readonly Ride[], travelers: number) {
  const fares = rides.flatMap((r) => localFare(doc, r.mode, r.route, travelers) ?? []);
  if (!fares.length) return null;
  const sum = (key: 'minIdr' | 'maxIdr') => fares.reduce((all, f) => all + f[key], 0);
  return idrRange(sum('minIdr'), sum('maxIdr'));
}

export function mapsLink(doc: TripDocument, leg: DerivedLeg, mode: TravelMode): string {
  const place = doc.brief.destinations.value[0];
  const name = (label: string) => (place ? `${label}, ${place}` : label);
  const real = (id: string | null) => (id?.startsWith('mock-') ? null : id);
  return directionsUrl({
    origin: name(leg.from.label),
    destination: name(leg.to.label),
    originPlaceId: real(leg.from.placeId),
    destinationPlaceId: real(leg.to.placeId),
    mode,
  });
}

/** Time on the road in one day, and whether every ride is known. */
export function roadTime(rides: readonly Ride[]) {
  return {
    minutes: rides.reduce((sum, r) => sum + (r.minutes ?? 0), 0),
    complete: rides.every((r) => r.minutes !== null),
  };
}

export const hasStops = (doc: TripDocument, dayId: string) =>
  itemsInDay(doc, dayId).some((i) => i.type !== 'note');

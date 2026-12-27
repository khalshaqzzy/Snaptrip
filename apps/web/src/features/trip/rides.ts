import {
  deriveLegs,
  directionsUrl,
  estimateRideFare,
  itemsInDay,
  leaveBy,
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
      leave === null ? null : clock(leave, from.type === 'flight' ? from.endZone : from.startZone),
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
  if ((mode !== 'DRIVE' && mode !== 'TWO_WHEELER') || !route?.distanceM) return null;
  // The fare table covers Indonesian ride-hailing only.
  if (!/^Asia\/(Jakarta|Pontianak|Makassar|Jayapura)$/.test(doc.brief.timeZone.value)) return null;
  const fare = estimateRideFare({
    city: doc.brief.destinations.value[0] ?? '',
    mode,
    distanceKm: route.distanceM / 1000,
    travelers,
  });
  return idrRange(fare.minIdr, fare.maxIdr);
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

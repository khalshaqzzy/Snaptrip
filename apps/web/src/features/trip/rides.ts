import {
  deriveLegs,
  directionsUrl,
  estimateRideFare,
  itemsInDay,
  departures,
  leaveBy,
  legTiming,
  resolveMode,
  type DerivedLeg,
  type EphemeralLiveContext,
  type Item,
  type LiveLeg,
  type TravelMode,
  type TripDocument,
} from '@snaptrip/shared';
import { clock, idrRange, shortIdr } from '../../lib/format.js';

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

const legsOf = (doc: TripDocument, dayId: string): DerivedLeg[] => {
  const day = doc.days.find((d) => d.id === dayId);
  return day ? deriveLegs(doc, day) : [];
};

export function rideOf(
  doc: TripDocument,
  live: EphemeralLiveContext,
  leg: DerivedLeg,
  checking: boolean,
  /** When you can leave its first stop, knowing how the day went so far. */
  free: number | null = departures(legsOf(doc, leg.dayId), live).get(leg.from.id) ?? null,
): Ride {
  const route = live.legs[leg.id];
  const wanted = resolveMode(doc, leg);
  const mode = wanted.source === 'auto' ? (route?.mode ?? wanted.mode) : wanted.mode;
  const outdated = mode !== 'CUSTOM' && route?.mode !== mode;
  const known = legTiming(leg, live).travelMin;
  const updating = checking && (outdated || !route || route.status === 'updating');
  const leave = outdated ? null : leaveBy(leg, live);
  const from = leg.from;
  const over = leg.kind === 'stop' ? free : null;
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
  const legs = legsOf(doc, dayId);
  const free = departures(legs, live);
  return legs.map((leg) => rideOf(doc, live, leg, checking, free.get(leg.from.id) ?? null));
};

/** What the ride costs the whole group. Never part of the trip total. */
export function rideCost(
  doc: TripDocument,
  mode: TravelMode,
  route: LiveLeg | undefined,
  travelers: number,
  /** The middle of the range, for a line without room for both ends. */
  short = false,
): string | null {
  if (route?.fare) {
    const fare = new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: route.fare.currency,
      maximumFractionDigits: route.fare.amount % 1 ? 2 : 0,
    }).format(route.fare.amount);
    return short ? fare : `${fare} per person`;
  }
  const fare = localFare(doc, mode, route, travelers);
  if (fare && short) return `~${shortIdr((fare.minIdr + fare.maxIdr) / 2)}`;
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

/** What all rides of the trip cost together, as far as it is known. */
export function ridesCost(doc: TripDocument, live: EphemeralLiveContext, travelers: number) {
  const paid = doc.days
    .flatMap((d) => ridesOfDay(doc, live, d.id, false))
    .filter((r) => r.mode === 'DRIVE' || r.mode === 'TWO_WHEELER' || r.mode === 'TRANSIT');
  if (!paid.length) return null;
  const fares = paid.flatMap((r) => localFare(doc, r.mode, r.route, travelers) ?? []);
  const sum = (key: 'minIdr' | 'maxIdr') => fares.reduce((all, f) => all + f[key], 0);
  return { minIdr: sum('minIdr'), maxIdr: sum('maxIdr') };
}

export function mapsLink(doc: TripDocument, leg: DerivedLeg, mode: TravelMode): string {
  const place = doc.brief.destinations.value[0];
  // A flight is not a place. Its airport is.
  const name = (item: Item, side: 'from' | 'to') =>
    item.type === 'flight' && item.flight
      ? `${item.flight[side]} airport`
      : place
        ? `${item.label}, ${place}`
        : item.label;
  const real = (id: string | null) => (id?.startsWith('mock-') ? null : id);
  return directionsUrl({
    origin: name(leg.from, 'to'),
    destination: name(leg.to, 'from'),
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

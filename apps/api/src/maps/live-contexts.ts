import {
  airportLocation,
  allLegIds,
  deriveLegs,
  distanceKm,
  itemStart,
  leaveFrom,
  legId,
  regionForCity,
  REGION_MODES,
  resolveMode,
  SnaptripError,
  supportsMode,
  toInstant,
  type DerivedLeg,
  type EphemeralLiveContext,
  type Item,
  type KnownRegion,
  type LatLng,
  type LiveLeg,
  type LivePlace,
  type RoutedMode,
  type TravelMode,
  type TripDocument,
} from '@snaptrip/shared';
import { notFound } from '../core/errors.js';
import type { Limits } from '../core/limits.js';
import { DAY_MS, MINUTE_MS, type Runtime } from '../core/runtime.js';
import type { Refusal } from './google-maps.js';
import type { Allowed, Places } from './places.js';
import { isBeta, pointAt, type Point, type Ride, type Routes } from './routes.js';

export interface LiveOptions {
  /** Days a run is still building. */
  checkingDayIds?: string[];
  /** Whose calls these are. Without anyone, only what is in memory is used and nobody is called. */
  for?: string | undefined;
}

const REASONS: Record<Refusal, string> = {
  off: 'Travel times are not available right now.',
  used_up: 'Travel times are used up for now. Check this ride in Google Maps.',
  refused: 'Google Maps found no route for this ride.',
  down: 'Travel times could not be checked just now.',
};
/** Places and requests for routes. A long trip needs about a hundred, and most edits one. */
const DAILY = { max: 250, perMs: DAY_MS };
const NOT_HERE = 'No travel time for this here. Check it in Google Maps.';
const NO_PLACE = 'Location is not known for one of these stops yet.';
/** Without a time in the plan, a ride is looked up for the morning. */
const MORNING = '09:00';

/** What Google knows about a trip. Computed when asked for, never stored (ADR 0006). */
export class LiveContexts {
  constructor(
    private readonly runtime: Runtime,
    private readonly limits: Limits,
    private readonly places: Places,
    private readonly routes: Routes,
  ) {}

  async of(doc: TripDocument, options: LiveOptions = {}): Promise<EphemeralLiveContext> {
    const { checkingDayIds = [] } = options;
    const ask = this.allowance(options.for);
    const places = await this.placesOf(doc, ask);
    const days = await Promise.all(
      doc.days.map((day) => this.rides(doc, deriveLegs(doc, day), places, ask)),
    );
    return {
      now: this.runtime.iso(),
      places: Object.fromEntries(places),
      legs: Object.fromEntries(days.flat()),
      checkingDayIds,
    };
  }

  /** One ride with a mode of choice, before switching to it. */
  async leg(
    doc: TripDocument,
    fromItemId: string,
    toItemId: string,
    mode: RoutedMode,
    userId: string,
  ): Promise<LiveLeg> {
    if (!doc.items[fromItemId] || !doc.items[toItemId]) throw notFound('This stop');
    const id = legId(fromItemId, toItemId);
    const leg = allLegIds(doc).has(id)
      ? doc.days.flatMap((day) => deriveLegs(doc, day)).find((l) => l.id === id)
      : undefined;
    if (!leg) throw new SnaptripError('VALIDATION', 'These stops are not next to each other');
    const ends = { ...doc, items: { [fromItemId]: leg.from, [toItemId]: leg.to } };
    const ask = this.allowance(userId);
    const places = await this.placesOf(ends, ask);
    return (await this.rides(doc, [leg], places, ask, mode))[0]![1];
  }

  /**
   * The rides of some days, as planned or all by one way to travel. Rides that follow each other are
   * one request, so comparing ways costs one request for each day and way.
   */
  async ways(
    doc: TripDocument,
    dayIds: readonly string[],
    mode: RoutedMode | null,
    userId: string,
  ): Promise<Record<string, LiveLeg>> {
    const days = doc.days.filter((day) => dayIds.includes(day.id));
    const legs = days.map((day) => deriveLegs(doc, day));
    const ends = legs.flat().flatMap((leg) => [leg.from, leg.to]);
    const items = Object.fromEntries(ends.map((item) => [item.id, item]));
    const ask = this.allowance(userId);
    const places = await this.placesOf({ ...doc, items }, ask);
    const found = await Promise.all(
      legs.map((all) => this.rides(doc, all, places, ask, mode ?? undefined)),
    );
    return Object.fromEntries(found.flat());
  }

  /** The free calls of a month are for everyone, so nobody can use them all up in a day. */
  private allowance(userId: string | undefined): Allowed {
    return () => {
      if (!userId) return false;
      try {
        this.limits.take(`google:${userId}`, DAILY);
        return true;
      } catch {
        return false;
      }
    };
  }

  private async placesOf(doc: TripDocument, ask: Allowed): Promise<Map<string, LivePlace>> {
    // Opening hours cost more, so only stops that have them are asked for them.
    const wanted = new Map<string, boolean>();
    for (const item of Object.values(doc.items)) {
      if (!item.placeId) continue;
      const visit = item.type === 'activity' || item.type === 'food';
      wanted.set(item.placeId, visit || (wanted.get(item.placeId) ?? false));
    }
    const found = await Promise.all(
      [...wanted].map(async ([placeId, hours]) => {
        const place = await this.places[hours ? 'withHours' : 'located'](placeId, ask);
        return place.ok ? ([placeId, place.value] as const) : null;
      }),
    );
    return new Map(found.filter((f) => f !== null));
  }

  private async rides(
    doc: TripDocument,
    legs: DerivedLeg[],
    places: Map<string, LivePlace>,
    ask: Allowed,
    only?: RoutedMode,
  ): Promise<[string, LiveLeg][]> {
    const region = regionOf(doc);
    const rides: Ride[] = [];
    const out = legs.map((leg, i): [string, LiveLeg] | [string, number] => {
      const [from, to] = [locate(leg.from, 'from', places), locate(leg.to, 'to', places)];
      const mode = only ?? this.mode(doc, leg, region, from, to);
      if (mode === 'CUSTOM') return [leg.id, missing(mode, null)];
      if (supportsMode(region, mode) === false) {
        return [leg.id, missing(mode, NOT_HERE)];
      }
      const part = this.partOf(legs, i, places);
      if (part)
        return [leg.id, { ...missing(mode, part), status: 'ok', durationMin: 0, distanceM: 0 }];
      if (!from || !to) {
        // A stop with a place that Google could not be asked about has one all the same.
        const open = [from ? null : leg.from, to ? null : leg.to].some((i) => i && !i.placeId);
        return [leg.id, missing(mode, open ? NO_PLACE : REASONS.down)];
      }
      const departs = leg.kind === 'from_stay' ? null : leaveFrom(leg.from);
      const arrives = itemStart(leg.to);
      const day = doc.days.find((d) => d.id === leg.dayId)!;
      rides.push({
        from: from.point,
        to: to.point,
        mode,
        departs:
          departs ??
          (arrives === null
            ? toInstant(day.date, MORNING, leg.to.startZone)
            : arrives - 45 * MINUTE_MS),
      });
      return [leg.id, rides.length - 1];
    });
    const routes = await this.routes.day(rides, ask);
    return out.map(([id, leg]) => {
      if (typeof leg !== 'number') return [id, leg];
      const route = routes[leg]!;
      return [id, route.ok ? route.leg : missing(rides[leg]!.mode, REASONS[route.why])];
    });
  }

  /**
   * A train, ferry or drive has one place on the map: where it starts, or where it ends. The ride to its
   * end, or from its start, is the transfer itself, and would count the way twice.
   */
  private partOf(legs: DerivedLeg[], i: number, places: Map<string, LivePlace>): string | null {
    const [before, leg, after] = [legs[i - 1], legs[i]!, legs[i + 1]];
    const km = (l: DerivedLeg | undefined) => {
      const [from, to] = l ? [locate(l.from, 'from', places), locate(l.to, 'to', places)] : [];
      return from && to ? distanceKm(from.location, to.location) : null;
    };
    const own = km(leg);
    if (own === null || own < NEARBY_KM) return null;
    const included = (transfer: Item, other: number | null) =>
      own > (other ?? FAR_KM) ? `Part of “${transfer.label}”` : null;
    if (leg.to.type === 'transfer') {
      return included(leg.to, after?.from.id === leg.to.id ? km(after) : null);
    }
    if (leg.from.type === 'transfer') {
      return included(leg.from, before?.to.id === leg.from.id ? km(before) : null);
    }
    return null;
  }

  private mode(
    doc: TripDocument,
    leg: DerivedLeg,
    region: KnownRegion | null,
    from: End | null,
    to: End | null,
  ): TravelMode {
    const km = from && to ? distanceKm(from.location, to.location) : null;
    const { mode, source } = resolveMode(doc, leg, { distanceKm: km });
    if (source !== 'auto' || mode === 'CUSTOM' || supportsMode(region, mode) !== false) return mode;
    // Nobody chose this one, so it may be one that works here.
    return REGION_MODES[region!][0];
  }
}

/** Below this a ride to a station is a ride to a station. */
const NEARBY_KM = 3;
/** Above this nobody takes a taxi to a train, when the other side of it is not known. */
const FAR_KM = 50;

interface End {
  point: Point;
  location: LatLng;
}

function locate(item: Item, side: 'from' | 'to', places: Map<string, LivePlace>): End | null {
  if (item.type === 'flight' && item.flight) {
    const iata = side === 'from' ? item.flight.to : item.flight.from;
    const location = airportLocation(iata);
    return location ? { point: pointAt(iata, location), location } : null;
  }
  const location = item.placeId ? places.get(item.placeId)?.location : null;
  if (!item.placeId || !location) return null;
  return { point: { key: item.placeId, waypoint: { placeId: item.placeId } }, location };
}

/** The region all destinations share, or null when nothing can be said about its modes. */
function regionOf(doc: TripDocument): KnownRegion | null {
  const regions = new Set(doc.brief.destinations.value.map(regionForCity));
  return regions.size === 1 ? [...regions][0]! : null;
}

const missing = (mode: TravelMode, message: string | null): LiveLeg => ({
  mode,
  status: 'unavailable',
  durationMin: null,
  distanceM: null,
  polyline: null,
  steps: [],
  fare: null,
  betaNotice: mode !== 'CUSTOM' && isBeta(mode),
  message,
});

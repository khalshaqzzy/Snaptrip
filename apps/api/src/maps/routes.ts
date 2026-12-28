import type { LatLng, LiveLeg, RoutedMode } from '@snaptrip/shared';
import { z } from 'zod';
import type { Log } from '../core/log.js';
import { Memo } from '../core/memo.js';
import { DAY_MS, MINUTE_MS, type Runtime } from '../core/runtime.js';
import type { GoogleMaps, Refusal } from './google-maps.js';
import type { Allowed } from './places.js';

export interface Point {
  /** Same place, same key. */
  key: string;
  waypoint: { placeId: string } | { location: { latLng: { latitude: number; longitude: number } } };
}
export interface Ride {
  from: Point;
  to: Point;
  mode: RoutedMode;
  /** When it starts; public transit depends on it. */
  departs: number;
}
type TransitStep = LiveLeg['steps'][number];
export type Route = { ok: true; leg: LiveLeg } | { ok: false; why: Refusal };

export const pointAt = (key: string, { lat, lng }: LatLng): Point => ({
  key,
  waypoint: { location: { latLng: { latitude: lat, longitude: lng } } },
});

const URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const KEEP_MS = 30 * MINUTE_MS;
const RETRY_MS = MINUTE_MS;
const QUARTER_MS = 15 * MINUTE_MS;
const WEEK_MS = 7 * DAY_MS;
/** Google knows timetables for the next 100 days. Later trips use the same weekday before that. */
const TIMETABLE_MS = 90 * DAY_MS;
/** Rides in one request: ten stops in between is the limit of the cheapest price. */
const MAX_RIDES = 11;

const BASE = [
  'routes.legs.duration',
  'routes.legs.distanceMeters',
  'routes.legs.polyline.encodedPolyline',
];
const TRANSIT = [
  ...BASE,
  'routes.legs.steps.travelMode',
  'routes.legs.steps.staticDuration',
  'routes.legs.steps.transitDetails.stopDetails.departureStop.name',
  'routes.legs.steps.transitDetails.stopDetails.arrivalStop.name',
  'routes.legs.steps.transitDetails.stopDetails.departureTime',
  'routes.legs.steps.transitDetails.stopDetails.arrivalTime',
  'routes.legs.steps.transitDetails.headsign',
  'routes.legs.steps.transitDetails.stopCount',
  'routes.legs.steps.transitDetails.transitLine.name',
  'routes.legs.steps.transitDetails.transitLine.nameShort',
  'routes.legs.steps.transitDetails.transitLine.vehicle.name.text',
  'routes.travelAdvisory.transitFare',
];

const Seconds = z
  .string()
  .regex(/^\d+(\.\d+)?s$/)
  .transform((s) => Number(s.slice(0, -1)));
const StopSchema = z.object({ name: z.string().optional() }).optional();
const StepSchema = z.object({
  travelMode: z.string().optional(),
  staticDuration: Seconds.optional(),
  transitDetails: z
    .object({
      stopDetails: z
        .object({
          departureStop: StopSchema,
          arrivalStop: StopSchema,
          departureTime: z.string().optional(),
          arrivalTime: z.string().optional(),
        })
        .optional(),
      headsign: z.string().optional(),
      stopCount: z.int().optional(),
      transitLine: z
        .object({
          name: z.string().optional(),
          nameShort: z.string().optional(),
          vehicle: z.object({ name: z.object({ text: z.string() }).optional() }).optional(),
        })
        .optional(),
    })
    .optional(),
});
const LegSchema = z.object({
  duration: Seconds.optional(),
  distanceMeters: z.number().default(0),
  polyline: z.object({ encodedPolyline: z.string() }).optional(),
  steps: z.array(StepSchema).default([]),
});
const AnswerSchema = z.object({
  routes: z
    .array(
      z.object({
        legs: z.array(LegSchema).default([]),
        travelAdvisory: z
          .object({
            transitFare: z
              .object({
                // Singapore and Seoul answer with an empty fare.
                currencyCode: z.string().optional(),
                units: z.string().default('0'),
                nanos: z.number().default(0),
              })
              .optional(),
          })
          .optional(),
      }),
    )
    .default([]),
});

export const isBeta = (mode: RoutedMode) =>
  mode === 'WALK' || mode === 'BICYCLE' || mode === 'TWO_WHEELER';

/** Travel times of Google, kept in memory per ride, so that an edit asks only for what it changed. */
export class Routes {
  private readonly known: Memo<Route>;

  constructor(
    private readonly runtime: Runtime,
    private readonly maps: GoogleMaps,
    private readonly log: Log,
  ) {
    this.known = new Memo(runtime, 5_000);
  }

  /** The rides of one day in order. Rides that follow each other go out as one request. */
  async day(rides: Ride[], ask: Allowed): Promise<Route[]> {
    const answers = new Array<Promise<Route>>(rides.length);
    let chain: number[] = [];
    const send = () => {
      if (chain.length) this.request(rides, chain, answers);
      chain = [];
    };
    rides.forEach((ride, i) => {
      if (ride.from.key === ride.to.key) {
        answers[i] = Promise.resolve({ ok: true, leg: measured(ride.mode, { duration: 0 }) });
        return;
      }
      const known = this.known.peek(this.key(ride));
      if (known) {
        answers[i] = known;
        return;
      }
      const last = chain.length ? rides[chain.at(-1)!]! : null;
      const follows =
        last !== null &&
        ride.mode !== 'TRANSIT' &&
        ride.mode === last.mode &&
        ride.from.key === last.to.key &&
        chain.length < MAX_RIDES;
      if (!follows) {
        send();
        if (!ask()) {
          answers[i] = Promise.resolve({ ok: false, why: 'down' });
          return;
        }
      }
      chain.push(i);
    });
    send();
    return Promise.all(answers);
  }

  private request(rides: Ride[], chain: number[], answers: Promise<Route>[]): void {
    const wanted = chain.map((i) => rides[i]!);
    const all = this.ask(wanted);
    chain.forEach((i, n) => {
      answers[i] = this.known.get(
        this.key(rides[i]!),
        () => all.then((routes) => routes[n]!),
        (route) => (route.ok || route.why === 'refused' ? KEEP_MS : RETRY_MS),
      );
    });
  }

  private async ask(rides: Ride[]): Promise<Route[]> {
    const { mode } = rides[0]!;
    const times = this.timetable(rides[0]!.departs);
    const answer = await this.maps.call(
      mode === 'TWO_WHEELER' ? 'routes_two_wheeler' : 'routes_essentials',
      URL,
      mode === 'TRANSIT' ? TRANSIT : BASE,
      {
        origin: rides[0]!.from.waypoint,
        destination: rides.at(-1)!.to.waypoint,
        ...(rides.length > 1 && { intermediates: rides.slice(1).map((r) => r.from.waypoint) }),
        travelMode: mode,
        ...(mode === 'TRANSIT' && { departureTime: new Date(times.departs).toISOString() }),
        languageCode: 'en',
        units: 'METRIC',
      },
    );
    const parsed = answer.ok ? AnswerSchema.safeParse(answer.json) : null;
    if (parsed && !parsed.success) {
      // Where it does not fit, never what Google said.
      const fields = parsed.error.issues.map((issue) => issue.path.join('.')).slice(0, 5);
      this.log.warn('google routes answered in another form', { mode, fields: fields.join(' ') });
      return rides.map(() => ({ ok: false, why: 'down' }));
    }
    const route = parsed?.data.routes[0];
    if (route?.legs.length === rides.length && route.legs.every((l) => l.duration !== undefined)) {
      const { transitFare } = route.travelAdvisory ?? {};
      return route.legs.map((leg) => ({
        ok: true,
        leg: measured(mode, leg, times.shift, transitFare),
      }));
    }
    const why = answer.ok ? 'refused' : answer.why;
    // One stop without a road must not hide the rides of the whole day.
    if (why === 'refused' && rides.length > 1) {
      return (await Promise.all(rides.map((ride) => this.ask([ride])))).flat();
    }
    return rides.map(() => ({ ok: false, why }));
  }

  private key({ from, to, mode, departs }: Ride): string {
    const when = mode === 'TRANSIT' ? `|${this.timetable(departs).departs}` : '';
    return `${mode}|${from.key}|${to.key}${when}`;
  }

  /** A moment Google has a timetable for, and how far it is from the one that was asked for. */
  private timetable(wanted: number): { departs: number; shift: number } {
    const now = this.runtime.now().getTime();
    const quarter = Math.floor(wanted / QUARTER_MS) * QUARTER_MS;
    const weeks =
      quarter < now
        ? -Math.ceil((now - quarter) / WEEK_MS)
        : Math.max(0, Math.ceil((quarter - now - TIMETABLE_MS) / WEEK_MS));
    return { departs: quarter - weeks * WEEK_MS, shift: weeks * WEEK_MS };
  }
}

function measured(
  mode: RoutedMode,
  leg: Partial<z.infer<typeof LegSchema>>,
  shift = 0,
  fare?: { currencyCode?: string | undefined; units: string; nanos: number },
): LiveLeg {
  return {
    mode,
    status: 'ok',
    durationMin: Math.ceil((leg.duration ?? 0) / 60),
    distanceM: leg.distanceMeters ?? 0,
    polyline: leg.polyline?.encodedPolyline ?? null,
    steps: mode === 'TRANSIT' ? steps(leg.steps ?? [], shift) : [],
    fare: fare?.currencyCode
      ? { amount: Number(fare.units) + fare.nanos / 1e9, currency: fare.currencyCode }
      : null,
    betaNotice: isBeta(mode),
    message: null,
  };
}

/** Rides by line, and the walking between them as one step each. */
function steps(raw: z.infer<typeof StepSchema>[], shift: number): TransitStep[] {
  const out: TransitStep[] = [];
  const at = (time: string | undefined) => {
    const instant = time === undefined ? NaN : Date.parse(time);
    return Number.isNaN(instant) ? null : new Date(instant + shift).toISOString();
  };
  for (const step of raw) {
    const min = (step.staticDuration ?? 0) / 60;
    const last = out.at(-1);
    const ride = step.transitDetails;
    if (!ride && last?.kind === 'walk') last.durationMin += min;
    else {
      const stops = ride?.stopDetails;
      out.push({
        kind: ride ? 'ride' : 'walk',
        durationMin: min,
        line: ride?.transitLine?.nameShort ?? ride?.transitLine?.name ?? null,
        vehicle: ride?.transitLine?.vehicle?.name?.text ?? null,
        fromStop: stops?.departureStop?.name ?? null,
        toStop: stops?.arrivalStop?.name ?? null,
        headsign: ride?.headsign ?? null,
        stopCount: ride?.stopCount ?? null,
        departureTime: at(stops?.departureTime),
        arrivalTime: at(stops?.arrivalTime),
      });
    }
  }
  return out
    .map((step) => ({ ...step, durationMin: Math.round(step.durationMin) }))
    .filter((step) => step.kind === 'ride' || step.durationMin > 0);
}

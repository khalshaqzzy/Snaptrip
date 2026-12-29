import {
  airportZone,
  fromInstant,
  OfferSchema,
  toInstant,
  type FlightSegmentSchema,
  type Travelers,
} from '@snaptrip/shared';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { Web } from '../core/web.js';

export interface FareQuery {
  /** Airport code, or the name of a city whose airport is not in our table. */
  from: string;
  to: string;
  startDate: string;
  endDate: string;
  travelers: Travelers;
}

export interface Fare {
  /** For everyone together. */
  amountIdr: number;
  outbound: z.infer<typeof FlightSegmentSchema>[];
  inbound: z.infer<typeof FlightSegmentSchema>[];
  checkedBags: number;
  bookingUrl: string;
}

const FareSchema = OfferSchema.pick({
  amountIdr: true,
  outbound: true,
  inbound: true,
  checkedBags: true,
  bookingUrl: true,
});
const TIMEOUT_MS = 10_000;
const MAX_FARES = 5;

// Only what we use, and loosely: the format is not ours and is not documented.
const Moment = z
  .union([z.string(), z.object({ local: z.string() }).transform((t) => t.local)])
  .pipe(z.string().regex(/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/));
const SegmentSchema = z.object({
  from: z.string().regex(/^[A-Z]{3}$/),
  to: z.string().regex(/^[A-Z]{3}$/),
  carrier: z.string().catch(''),
  carrierName: z.string().nullish().catch(null),
  flightNumber: z.union([z.string(), z.number()]).transform(String),
  departureTime: Moment,
  arrivalTime: Moment,
  durationSeconds: z.number().nullish().catch(null),
});
const DirectionSchema = z.object({ segments: z.array(SegmentSchema).min(1) });
const ItinerarySchema = z.object({
  price: z.number().positive(),
  bookingUrl: z.string().nullish().catch(null),
  baggage: z.object({ checkedBag: z.unknown() }).nullish().catch(null),
  outbound: DirectionSchema,
  inbound: DirectionSchema.nullish(),
});
const BodySchema = z.object({
  error: z.unknown(),
  currency: z.string().nullish(),
  itineraries: z.array(z.unknown()).nullish(),
});
const RpcSchema = z.object({
  error: z.unknown().optional(),
  result: z
    .object({
      isError: z.boolean().optional(),
      structuredContent: z.unknown().optional(),
      content: z.array(z.object({ text: z.string().optional() })).optional(),
    })
    .optional(),
});

/** Live fares of Kiwi. Its own instructions and its other tool stay in here. */
export class Kiwi {
  constructor(
    private readonly web: Web,
    private readonly config: Config,
  ) {}

  /** Up to five different fares, cheapest first. An outage throws; an empty list means none. */
  async search(query: FareQuery): Promise<Fare[]> {
    const { adults, children, infants } = query.travelers;
    const answer = await this.web.fetch(this.config.kiwiUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'search-flight',
          arguments: {
            flyFrom: query.from,
            flyTo: query.to,
            departureDate: dayFirst(query.startDate),
            returnDate: dayFirst(query.endDate),
            adults,
            ...(children && { children }),
            ...(infants && { infants }),
            currency: 'IDR',
            allow_self_transfer: false,
          },
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!answer.ok) throw new Error(`Kiwi answered with ${answer.status}`);
    const text = await answer.text();
    // The answer comes last. Notices about its progress may come before it.
    const said = [...text.matchAll(/^data: ?(.+)$/gm)].at(-1)?.[1] ?? text;
    const rpc = RpcSchema.parse(JSON.parse(said));
    const { result } = rpc;
    if (rpc.error || !result || result.isError) throw new Error('Kiwi reported an error');
    const body = BodySchema.parse(
      result.structuredContent ?? JSON.parse(result.content?.[0]?.text ?? 'null'),
    );
    // A failure comes as a success with a word in this field and no results.
    if (body.error) throw new Error('Kiwi reported an outage');
    if (body.currency && body.currency !== 'IDR')
      throw new Error('Kiwi priced in another currency');
    const found = body.itineraries ?? [];
    const fares = found.flatMap((itinerary) => toFare(itinerary) ?? []);
    // "No flights" must not hide that the format changed.
    if (found.length && !fares.length) throw new Error('Kiwi sent fares we cannot read');
    return distinct(fares);
  }
}

const dayFirst = (date: string) => date.split('-').reverse().join('/');

function toFare(raw: unknown): Fare | null {
  const parsed = ItinerarySchema.safeParse(raw);
  if (!parsed.success) return null;
  const { price, bookingUrl, baggage, outbound, inbound } = parsed.data;
  const bags = baggage?.checkedBag;
  const fare = {
    amountIdr: Math.round(price),
    outbound: outbound.segments.map(toSegment),
    inbound: inbound?.segments.map(toSegment) ?? [],
    checkedBags: typeof bags === 'number' ? Math.max(0, Math.trunc(bags)) : bags === true ? 1 : 0,
    bookingUrl: OfferSchema.shape.bookingUrl.safeParse(bookingUrl).data ?? 'https://www.kiwi.com/',
  };
  // Our own schema has the last word: one odd fare must not spoil the others, or stay in the cache.
  return FareSchema.safeParse(fare).success ? fare : null;
}

function toSegment(raw: z.infer<typeof SegmentSchema>): Fare['outbound'][number] {
  let [departs, arrives] = [wallClock(raw.departureTime), wallClock(raw.arrivalTime)];
  const [from, to] = [airportZone(raw.from), airportZone(raw.to)];
  // Local times fit the duration of the flight. If they do not, they were given in UTC.
  if (from && to && raw.durationSeconds && raw.departureTime.endsWith('Z')) {
    const [start, end] = [
      toInstant(departs.date, departs.time, from),
      toInstant(arrives.date, arrives.time, to),
    ];
    const isLocal = Math.abs(end - start - raw.durationSeconds * 1000) < 5 * 60_000;
    if (!isLocal) {
      departs = fromInstant(Date.parse(raw.departureTime), from);
      arrives = fromInstant(Date.parse(raw.arrivalTime), to);
    }
  }
  const number = raw.flightNumber.replace(/\s/g, '');
  return {
    from: raw.from,
    to: raw.to,
    departDate: departs.date,
    departTime: departs.time,
    arriveDate: arrives.date,
    arriveTime: arrives.time,
    carrier: (raw.carrierName ?? raw.carrier).slice(0, 80),
    number: (/^\d+$/.test(number) ? raw.carrier + number : number).slice(0, 12),
  };
}

const wallClock = (moment: string) => ({ date: moment.slice(0, 10), time: moment.slice(11, 16) });

/** The same flights sold twice count once, at the lower price. A direct flight is always shown. */
function distinct(fares: Fare[]): Fare[] {
  const seen = new Set<string>();
  const all = fares
    .sort((a, b) => a.amountIdr - b.amountIdr)
    .filter((fare) => {
      const key = [...fare.outbound, ...fare.inbound]
        .map((s) => `${s.number}@${s.departDate}T${s.departTime}`)
        .join();
      return !seen.has(key) && seen.add(key);
    });
  const top = all.slice(0, MAX_FARES);
  const isDirect = (fare: Fare) => fare.outbound.length === 1 && fare.inbound.length <= 1;
  const direct = all.find(isDirect);
  if (direct && !top.some(isDirect)) top[MAX_FARES - 1] = direct;
  return top;
}

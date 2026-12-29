import {
  airportForCity,
  isGroundOnlyPair,
  SnaptripError,
  type Offer,
  type TripDocument,
  type TripOp,
  flyersOf,
} from '@snaptrip/shared';
import { json, type Db } from '../core/db.js';
import type { Log } from '../core/log.js';
import { Lane } from '../core/memo.js';
import { DAY_MS, MINUTE_MS, type Runtime } from '../core/runtime.js';
import type { Units } from '../core/unit.js';
import type { TripStore } from '../trips/trip-store.js';
import type { FareQuery, Kiwi } from './kiwi.js';

export interface FlightSearch {
  /** `cached` means that Kiwi did not answer and these are older. */
  status: 'live' | 'cached' | 'unavailable' | 'not_needed';
  offers: Offer[];
}

const FRESH_MS = 20 * MINUTE_MS;
const PAUSE_MS = 700;
/** After this many failures in a row Kiwi gets a break, and nobody waits for it. */
const FAILURES_BEFORE_BREAK = 4;
const BREAK_MS = 45_000;

export class Flights {
  private readonly lane = new Lane(3);
  private readonly asking = new Map<string, Promise<Offer[]>>();
  private failures = 0;
  private breakUntil = 0;

  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly log: Log,
    private readonly store: TripStore,
    private readonly kiwi: Kiwi,
  ) {}

  /** For the page: searches and keeps the fares in the trip. */
  async search(
    userId: string,
    tripId: string,
    again = false,
  ): Promise<FlightSearch & { trip: TripDocument }> {
    const { doc } = await this.store.owned(userId, tripId);
    const found = await this.find(doc);
    const ops = this.keep(found);
    if (!ops.length) return { ...found, trip: doc };
    const { trip, kept } = await this.units.run(async ({ tx }) => {
      const locked = await this.store.lock(tx, userId, tripId);
      // The traveler changed dates or people while Kiwi was asked: these fares are for the old ones.
      if (!isFor(locked.doc, doc)) return { trip: locked.doc, kept: false };
      const { result } = await this.store.apply(tx, locked, ops, {
        actor: 'system',
        mutationId: this.runtime.id('fares'),
        baseVersion: locked.doc.version,
      });
      if (result.status !== 'applied') throw new Error(`Fares not kept: ${result.status}`);
      return { trip: locked.doc, kept: true };
    });
    if (kept) return { ...found, trip };
    // Once more with what the trip says now. Whoever keeps changing it searches again themselves.
    return again ? { status: 'unavailable', offers: [], trip } : this.search(userId, tripId, true);
  }

  /** The operation that records fares in a trip, so that a price can only come from them. */
  keep({ offers }: FlightSearch): TripOp[] {
    return offers.length ? [{ type: 'put_offers', offers }] : [];
  }

  /** Asks Kiwi, or what is left of earlier answers when it is down. Changes nothing. */
  async find(doc: TripDocument): Promise<FlightSearch> {
    const { origin, destinations, dates } = doc.brief;
    if (isGroundOnlyPair(origin.value, destinations.value[0] ?? null)) {
      return { status: 'not_needed', offers: [] };
    }
    if (!destinations.value[0]) {
      throw new SnaptripError('VALIDATION', 'Choose where to go before searching for flights');
    }
    if (!origin.value) {
      throw new SnaptripError('VALIDATION', 'Add where you travel from to search for flights');
    }
    if (!dates.value) {
      throw new SnaptripError('VALIDATION', 'Choose dates before searching for flights');
    }
    const query = queryOf(doc)!;
    if (query.from === query.to) return { status: 'not_needed', offers: [] };
    const key = JSON.stringify(query);
    const known = await this.known(key);
    if (known && known.age < FRESH_MS) return { status: 'live', offers: known.offers };
    try {
      return { status: 'live', offers: await this.ask(key, query) };
    } catch (error) {
      this.log.error('kiwi failed', error);
      if (known?.offers.length) return { status: 'cached', offers: known.offers };
      return { status: 'unavailable', offers: [] };
    }
  }

  private async known(key: string): Promise<{ offers: Offer[]; age: number } | null> {
    const row = await this.db
      .selectFrom('kiwi_cache')
      .select(['offers', 'captured_at'])
      .where('query_key', '=', key)
      .executeTakeFirst();
    return (
      (row && {
        offers: row.offers,
        age: this.runtime.now().getTime() - row.captured_at.getTime(),
      }) ??
      null
    );
  }

  private ask(key: string, query: FareQuery): Promise<Offer[]> {
    const running = this.asking.get(key);
    if (running) return running;
    const asked = this.lane
      .run(() => this.askTwice(query))
      .then((offers) => this.remember(key, offers))
      .finally(() => this.asking.delete(key));
    this.asking.set(key, asked);
    return asked;
  }

  private async askTwice(query: FareQuery): Promise<Offer[]> {
    for (let attempt = 1; ; attempt++) {
      if (this.runtime.now().getTime() < this.breakUntil) throw new Error('Kiwi gets a break');
      try {
        const fares = await this.kiwi.search(query);
        this.failures = 0;
        // One moment for the whole search: the page recognises the newest search by it.
        const capturedAt = this.runtime.iso();
        const { adults, children, infants } = query.travelers;
        return fares.map((fare) => ({
          offerRef: this.runtime.id('offer'),
          ...fare,
          travelers: adults + children + infants,
          capturedAt,
          outdated: false,
        }));
      } catch (error) {
        if (++this.failures >= FAILURES_BEFORE_BREAK) {
          this.failures = 0;
          this.breakUntil = this.runtime.now().getTime() + BREAK_MS;
        }
        if (attempt === 2) throw error;
        await this.runtime.pause(PAUSE_MS);
      }
    }
  }

  private async remember(key: string, offers: Offer[]): Promise<Offer[]> {
    const row = { offers: json(offers), captured_at: this.runtime.now() };
    await this.db
      .insertInto('kiwi_cache')
      .values({ query_key: key, ...row })
      .onConflict((c) => c.column('query_key').doUpdateSet(row))
      .execute();
    return offers;
  }

  async sweep(): Promise<void> {
    await this.db
      .deleteFrom('kiwi_cache')
      .where('captured_at', '<', this.runtime.after(-DAY_MS))
      .execute();
  }
}

function queryOf(doc: TripDocument): FareQuery | null {
  const { brief } = doc;
  const [origin, destination] = [brief.origin.value, brief.destinations.value[0]];
  const dates = brief.dates.value;
  if (!origin || !destination || !dates) return null;
  return {
    from: airportForCity(origin) ?? origin.trim(),
    to: airportForCity(destination) ?? destination.trim(),
    ...dates,
    travelers: flyersOf(doc),
  };
}
/** The fares found for `asked` are still the right ones for the trip as it is now. */
export const isFor = (now: TripDocument, asked: TripDocument) =>
  JSON.stringify(queryOf(now)) === JSON.stringify(queryOf(asked));

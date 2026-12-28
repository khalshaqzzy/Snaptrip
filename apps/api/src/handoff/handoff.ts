import type { EndpointOutput, EndpointRegistry } from '@snaptrip/shared';
import type { Selectable } from 'kysely';
import type { Config } from '../config.js';
import type { Db } from '../core/db.js';
import { notFound } from '../core/errors.js';
import type { Runtime } from '../core/runtime.js';
import type { Database } from '../core/schema.js';
import type { Units } from '../core/unit.js';
import type { TripStore } from '../trips/trip-store.js';
import { bookingLinks } from './links.js';

type Registry = (typeof EndpointRegistry)['handoff'];
type Check = EndpointOutput<Registry['opened']>;

/** Leaving for a booking site, and the question on the way back. */
export class Handoff {
  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly config: Config,
    private readonly store: TripStore,
  ) {}

  async links(
    userId: string,
    tripId: string,
    itemId: string,
  ): Promise<EndpointOutput<Registry['links']>> {
    const { doc } = await this.store.owned(userId, tripId);
    const item = doc.items[itemId];
    if (!item) throw notFound('This stop');
    return bookingLinks(doc, item, this.config.prefilledOtaLinks);
  }

  /** Several sites opened for one stop share one question. */
  async opened(
    userId: string,
    tripId: string,
    itemId: string,
    ota: Check['openedOtas'][number],
  ): Promise<Check> {
    return this.units.run(async ({ tx }) => {
      const { doc } = await this.store.lock(tx, userId, tripId);
      if (!doc.items[itemId]) throw notFound('This stop');
      const open = await tx
        .selectFrom('handoff_checks')
        .selectAll()
        .where('trip_id', '=', tripId)
        .where('item_id', '=', itemId)
        .where('status', '=', 'open')
        .executeTakeFirst();
      if (open) {
        const sites = [...new Set([...open.opened_otas, ota])];
        await tx
          .updateTable('handoff_checks')
          .set({ opened_otas: sites })
          .where('id', '=', open.id)
          .execute();
        return toCheck({ ...open, opened_otas: sites });
      }
      const row = await tx
        .insertInto('handoff_checks')
        .values({
          id: this.runtime.id('check'),
          trip_id: tripId,
          item_id: itemId,
          opened_otas: [ota],
          status: 'open',
          created_at: this.runtime.now(),
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      return toCheck(row);
    });
  }

  async pending(userId: string, tripId: string): Promise<Check[]> {
    const { doc } = await this.store.owned(userId, tripId);
    const rows = await this.db
      .selectFrom('handoff_checks')
      .selectAll()
      .where('trip_id', '=', tripId)
      .where('status', '=', 'open')
      .orderBy('created_at')
      .orderBy('id')
      .execute();
    // A stop that is gone needs no answer.
    return rows.filter((row) => doc.items[row.item_id]).map(toCheck);
  }

  async close(userId: string, checkId: string, status: 'resolved' | 'dismissed'): Promise<Check> {
    const row = await this.db
      .updateTable('handoff_checks')
      .set({ status })
      .where('id', '=', checkId)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('trips')
            .select('trips.id')
            .whereRef('trips.id', '=', 'handoff_checks.trip_id')
            .where('trips.owner_id', '=', userId),
        ),
      )
      .returningAll()
      .executeTakeFirst();
    if (!row) throw notFound('This question');
    return toCheck(row);
  }
}

const toCheck = (row: Selectable<Database['handoff_checks']>): Check => ({
  id: row.id,
  tripId: row.trip_id,
  itemId: row.item_id,
  openedOtas: row.opened_otas,
  status: row.status,
});

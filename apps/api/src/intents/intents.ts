import { SnaptripError, type IntentActionSchema, type PendingIntent } from '@snaptrip/shared';
import type { Selectable } from 'kysely';
import type { z } from 'zod';
import { json, type Db } from '../core/db.js';
import { notFound } from '../core/errors.js';
import { DAY_MS, type Runtime } from '../core/runtime.js';
import type { Database } from '../core/schema.js';
import type { Unit, Units } from '../core/unit.js';
import type { Remixes } from '../remix/remixes.js';
import type { Runs } from '../runs/runs.js';
import type { Stories } from '../stories/stories.js';
import type { Trips } from '../trips/trips.js';

type Action = z.infer<typeof IntentActionSchema>;
type Row = Selectable<Database['pending_intents']>;

/** What a guest wanted to do when signing in came in between. */
export class Intents {
  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly trips: Trips,
    private readonly runs: Runs,
    private readonly stories: Stories,
    private readonly remixes: Remixes,
  ) {}

  async create(action: Action): Promise<PendingIntent> {
    if (action.kind !== 'plan_prompt') await this.stories.published(action.slug);
    const row = await this.db
      .insertInto('pending_intents')
      .values({
        id: this.runtime.id('intent'),
        action: json(action),
        created_at: this.runtime.now(),
        expires_at: this.runtime.after(DAY_MS),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    return this.toIntent(row);
  }

  /**
   * Readable with its id alone, because it may be opened in another browser than the one it was made
   * in. Once claimed, only the person who claimed it sees it.
   */
  async get(intentId: string, userId: string | null): Promise<PendingIntent> {
    const row = await this.db
      .selectFrom('pending_intents')
      .selectAll()
      .where('id', '=', intentId)
      .executeTakeFirst();
    if (!row || (row.claimed_by && row.claimed_by !== userId)) throw notFound('This request');
    return this.toIntent(row);
  }

  /** The same, for one that is about to be carried out. */
  async open(intentId: string): Promise<void> {
    const { status } = await this.get(intentId, null);
    if (status === 'expired') throw expired();
  }

  /** Carries the request out once. Asked again, the same person gets the same result. */
  async claim(intentId: string, userId: string): Promise<PendingIntent> {
    return this.units.run(async (unit) => {
      const row = await unit.tx
        .selectFrom('pending_intents')
        .selectAll()
        .where('id', '=', intentId)
        .forUpdate()
        .executeTakeFirst();
      if (!row || (row.claimed_by && row.claimed_by !== userId)) throw notFound('This request');
      if (row.claimed_by) return this.toIntent(row);
      if (row.expires_at <= this.runtime.now()) throw expired();
      const done = {
        claimed_by: userId,
        result_trip_id: await this.carryOut(unit, userId, row.id, row.action),
      };
      await unit.tx.updateTable('pending_intents').set(done).where('id', '=', intentId).execute();
      return this.toIntent({ ...row, ...done });
    });
  }

  private async carryOut(
    unit: Unit,
    userId: string,
    intentId: string,
    action: Action,
  ): Promise<string | null> {
    switch (action.kind) {
      case 'plan_prompt': {
        const trip = await this.trips.add(unit.tx, userId, intentId, action.setup);
        await this.runs.begin(unit, trip, { requestId: intentId, prompt: action.prompt });
        return trip.id;
      }
      case 'remix': {
        const { trip } = await this.remixes.begin(unit, userId, intentId, action);
        return trip.id;
      }
      case 'save':
        await this.stories.save(userId, action.slug, unit.tx);
        return null;
    }
  }

  private toIntent(row: Row): PendingIntent {
    const open = row.expires_at > this.runtime.now();
    return {
      intentId: row.id,
      action: row.action,
      status: row.claimed_by ? 'claimed_and_consumed' : open ? 'created' : 'expired',
      resultTripId: row.result_trip_id,
      expiresAt: row.expires_at.toISOString(),
    };
  }

  async sweep(): Promise<void> {
    await this.db
      .deleteFrom('pending_intents')
      .where('expires_at', '<=', this.runtime.after(-DAY_MS))
      .execute();
  }
}

const expired = () => new SnaptripError('GONE', 'This request has expired. Start again');

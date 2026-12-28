import { SnaptripError, type PublicStorySnapshot } from '@snaptrip/shared';
import type { Db, Tx } from '../core/db.js';
import type { Unit } from '../core/unit.js';
import type { Runtime } from '../core/runtime.js';

export interface PublishedStory {
  story: PublicStorySnapshot;
  ownerId: string | null;
}

/** Public trips as visitors see them. Nothing here asks Google or a model. */
export class Stories {
  constructor(
    private readonly db: Db,
    private readonly runtime: Runtime,
  ) {}

  /** Refuses with `GONE` once a story was taken down, by its owner or by an operator. */
  async published(slug: string, db: Db | Tx = this.db): Promise<PublishedStory> {
    const row = await db
      .selectFrom('stories')
      .select(['story', 'owner_id'])
      .where('slug', '=', slug)
      .executeTakeFirst();
    if (!row) throw new SnaptripError('NOT_FOUND', 'There is no trip at this address');
    if (!row.story) throw new SnaptripError('GONE', 'This trip is no longer public');
    return { story: row.story, ownerId: row.owner_id };
  }

  /** Takes the public page of a trip offline. Its address keeps answering that it is gone. */
  async withdrawOf({ tx }: Unit, tripId: string): Promise<void> {
    const rows = await tx
      .updateTable('stories')
      .set({ status: 'unpublished', story: null, trip_id: null, gone_at: this.runtime.now() })
      .where('trip_id', '=', tripId)
      .where('status', '=', 'public')
      .returning('slug')
      .execute();
    for (const { slug } of rows) {
      await tx.deleteFrom('feed_entries').where('slug', '=', slug).execute();
    }
    await tx.updateTable('stories').set({ trip_id: null }).where('trip_id', '=', tripId).execute();
  }

  async save(userId: string, slug: string, db: Db | Tx = this.db): Promise<void> {
    await this.published(slug, db);
    await db
      .insertInto('saves')
      .values({ user_id: userId, slug, created_at: this.runtime.now() })
      .onConflict((c) => c.doNothing())
      .execute();
  }

  async unsave(userId: string, slug: string): Promise<void> {
    await this.db
      .deleteFrom('saves')
      .where('user_id', '=', userId)
      .where('slug', '=', slug)
      .execute();
  }
}

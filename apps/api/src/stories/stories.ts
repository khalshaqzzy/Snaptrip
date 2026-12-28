import { SnaptripError, type PublicStorySnapshot } from '@snaptrip/shared';
import type { Db, Tx } from '../core/db.js';
import type { Log } from '../core/log.js';
import type { Runtime } from '../core/runtime.js';
import type { Unit, Units } from '../core/unit.js';
import type { PublicFiles } from '../media/public-files.js';
import type { TripStore } from '../trips/trip-store.js';

export interface PublishedStory {
  story: PublicStorySnapshot;
  ownerId: string | null;
}

/** Public trips as visitors see them. Nothing here asks Google or a model. */
export class Stories {
  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly log: Log,
    private readonly store: TripStore,
    private readonly files: PublicFiles,
  ) {}

  /** Refuses with `GONE` once a story was taken down, by its owner or by an operator. */
  async published(slug: string, db: Db | Tx = this.db): Promise<PublishedStory> {
    const row = await db
      .selectFrom('stories')
      .select(['story', 'owner_id'])
      .where('slug', '=', slug)
      .executeTakeFirst();
    if (!row) throw unknown();
    if (!row.story) throw gone();
    return { story: row.story, ownerId: row.owner_id };
  }

  /** Takes the public page of a trip offline, before the trip itself is deleted. */
  async withdrawOf(unit: Unit, tripId: string): Promise<void> {
    const { tx } = unit;
    const rows = await tx
      .selectFrom('stories')
      .select('slug')
      .where('trip_id', '=', tripId)
      .where('status', '=', 'public')
      .execute();
    for (const { slug } of rows) await this.withdraw(unit, slug, 'unpublished');
    await tx.updateTable('stories').set({ trip_id: null }).where('trip_id', '=', tripId).execute();
  }

  /** By its owner. The trip can be published again, under another address. */
  async unpublish(userId: string, slug: string): Promise<void> {
    await this.takeDown(slug, 'unpublished', (ownerId) => ownerId === userId);
  }

  /** By an operator. The trip behind it can then not be published again. */
  async hide(slug: string): Promise<void> {
    await this.takeDown(slug, 'hidden', () => true);
  }

  async report(slug: string, reason: string): Promise<void> {
    await this.published(slug);
    const row = { id: this.runtime.id('report'), slug, reason, created_at: this.runtime.now() };
    await this.db.insertInto('story_reports').values(row).execute();
    this.log.warn('story reported', { slug });
  }

  private async takeDown(
    slug: string,
    status: 'unpublished' | 'hidden',
    allowed: (ownerId: string | null) => boolean,
  ): Promise<void> {
    await this.units.run(async (unit) => {
      const { tx } = unit;
      const find = () =>
        tx
          .selectFrom('stories')
          .select(['owner_id', 'trip_id', 'status'])
          .where('slug', '=', slug)
          .executeTakeFirst();
      const first = await find();
      if (!first || !allowed(first.owner_id)) throw unknown();
      // The trip first, like everything that touches it. What was read before the lock can be old.
      if (first.trip_id) await this.store.lockAny(tx, first.trip_id);
      const row = (await find())!;
      const hides = status === 'hidden';
      // An owner who was faster than the operator does not get around the decision.
      const isLate = hides && row.status === 'unpublished' && row.trip_id !== null;
      if (row.status !== 'public' && !isLate) throw gone();
      await this.withdraw(unit, slug, status);
      if (!row.trip_id) return;
      await tx
        .updateTable('publications')
        .set({
          state: hides ? 'hidden_by_operator' : 'unpublished',
          slug: null,
          reason: hides ? 'Removed by a moderator.' : null,
          pending: null,
          updated_at: this.runtime.now(),
        })
        .where('trip_id', '=', row.trip_id)
        // It can have another public page by now. That one has to be hidden by its own address.
        .where((eb) => eb.or([eb('slug', '=', slug), eb('state', '<>', 'published_public')]))
        .execute();
    });
  }

  /** The address keeps answering that the trip is gone. Its cards and photos are deleted. */
  private async withdraw(
    { tx, onCommit }: Unit,
    slug: string,
    status: 'unpublished' | 'hidden',
  ): Promise<void> {
    const { provenance } = await tx
      .updateTable('stories')
      .set({ status, story: null, gone_at: this.runtime.now() })
      .where('slug', '=', slug)
      .returning('provenance')
      .executeTakeFirstOrThrow();
    await tx.deleteFrom('feed_entries').where('slug', '=', slug).execute();
    onCommit(() => {
      // What the disk does not delete now, the sweeper finds later.
      const removed =
        provenance === 'curated' ? this.files.removeSeed(slug) : this.files.removeStory(slug);
      removed.catch((error: unknown) => {
        this.log.error('photos of a withdrawn story left', error, { slug });
      });
    });
  }

  /** Which of these addresses are open. */
  async open(slugs: string[]): Promise<Set<string>> {
    const rows = await this.db
      .selectFrom('stories')
      .select('slug')
      .where('slug', 'in', slugs)
      .where('status', '=', 'public')
      .execute();
    return new Set(rows.map((row) => row.slug));
  }

  /** A finished copy by someone else. The story can be offline by now, and then counts as well. */
  async countCopy(tx: Tx, slug: string, userId: string): Promise<void> {
    await tx
      .updateTable('stories')
      .set((eb) => ({ remix_count: eb('remix_count', '+', 1) }))
      .where('slug', '=', slug)
      .where('owner_id', 'is distinct from', userId)
      .execute();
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

const unknown = () => new SnaptripError('NOT_FOUND', 'There is no trip at this address');
const gone = () => new SnaptripError('GONE', 'This trip is no longer public');

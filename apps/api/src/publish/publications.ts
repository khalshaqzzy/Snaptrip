import type { BeforeApplicationShutdown } from '@nestjs/common';
import {
  buildStorySnapshot,
  keptPrivate,
  SnaptripError,
  storyCards,
  type EndpointInput,
  type EndpointOutput,
  type EndpointRegistry,
  type Publication,
  type PublicStorySnapshot,
  type TripDocument,
} from '@snaptrip/shared';
import { randomInt } from 'node:crypto';
import { ModelRefused } from '../ai/chat-model.js';
import type { Reader } from '../ai/reader.js';
import type { Spend } from '../ai/spend.js';
import type { Config } from '../config.js';
import { Keyed } from '../core/crypto.js';
import { json, type Db } from '../core/db.js';
import type { Log } from '../core/log.js';
import { DAY_MS, MINUTE_MS, type Runtime } from '../core/runtime.js';
import type { PendingStory } from '../core/schema.js';
import type { Units } from '../core/unit.js';
import { toRow } from '../feed/feed.js';
import type { LiveContexts } from '../maps/live-contexts.js';
import type { PrivateFiles } from '../media/files.js';
import type { Photos } from '../media/photos.js';
import type { PublicFiles } from '../media/public-files.js';
import type { TripStore } from '../trips/trip-store.js';
import { judge, refusePersonalData, type DraftPicture, type Verdict } from './safety.js';
import { photosOf, withAddresses } from './story-photos.js';

type Endpoints = (typeof EndpointRegistry)['stories'];
type Input = EndpointInput<Endpoints['preview']>;

/** The page finds the drafts by this address. Nothing is ever stored under it. */
const PREVIEW = '/uploads/stories/preview/';
/** Between two tries of a check that did not come to an end. The last one repeats. */
const PAUSES_MS = [3_000, 15_000, MINUTE_MS, 5 * MINUTE_MS];
/** Then the trip is private again, and the traveler can start anew. */
const GIVE_UP_MS = DAY_MS;
/** Trips of travelers come after the curated ones, the newest first. */
const rankOf = (publishedAt: Date) => 1e15 - publishedAt.getTime();

const PRIVATE: Publication = {
  state: 'private',
  slug: null,
  reason: null,
  about: null,
  photoId: null,
};
const NOBODY =
  'Trips cannot be checked for publishing right now. Yours stays private. Try again later';
const UNFINISHED = {
  reason: 'The check did not come to an end. Publish again to start a new one',
  about: 'other' as const,
  photoId: null,
};

/**
 * The way of a private trip to its public page. What is checked is what the traveler saw when they
 * pressed Publish; edits after that do not reach the page. The check goes on without the browser,
 * and after a restart.
 */
export class Publications implements BeforeApplicationShutdown {
  private readonly atWork = new Map<string, Promise<void>>();
  private readonly closing = new AbortController();
  private readonly keyed: Keyed;

  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly log: Log,
    private readonly store: TripStore,
    private readonly photos: Photos,
    private readonly live: LiveContexts,
    private readonly drafts: PrivateFiles,
    private readonly files: PublicFiles,
    private readonly reader: Reader,
    private readonly spend: Spend,
    config: Config,
  ) {
    this.keyed = new Keyed(config.sessionSecret);
  }

  /** The story as it would be published, built field by field from what may be public. */
  async preview(userId: string, input: Input): Promise<EndpointOutput<Endpoints['preview']>> {
    const { doc } = await this.store.owned(userId, input.tripId);
    const photos = await this.photos.of(this.db, input.tripId);
    return {
      story: await this.snapshot(doc, input, photos),
      leftOut: {
        ...keptPrivate(doc),
        photosWithMetadata: photos.filter((photo) => photo.had_metadata).length,
      },
    };
  }

  async state(userId: string, tripId: string): Promise<Publication> {
    const { updatedAt } = await this.store.owned(userId, tripId);
    const row = await this.db
      .selectFrom('publications')
      .select(['state', 'slug', 'reason', 'about', 'photo_id', 'updated_at'])
      .where('trip_id', '=', tripId)
      .executeTakeFirst();
    if (!row) return PRIVATE;
    // A refusal about the words says nothing anymore once the plan was changed.
    const isOld =
      row.state === 'rejected' && !row.photo_id && Date.parse(updatedAt) > +row.updated_at;
    if (isOld) return PRIVATE;
    const { state, slug, reason, about, photo_id: photoId } = row;
    return { state, slug, reason, about, photoId };
  }

  async publish(userId: string, input: Input): Promise<EndpointOutput<Endpoints['publish']>> {
    const { tripId } = input;
    const { doc } = await this.store.owned(userId, tripId);
    const photos = await this.photos.of(this.db, tripId);
    const now = await this.state(userId, tripId);
    if (now.state === 'published_public') return { status: 'published_public', slug: now.slug };
    if (now.state !== 'checking') {
      if (!input.title.trim()) throw new SnaptripError('VALIDATION', 'Give your trip a title');
      await this.canCheck(userId);
    }
    const story = await this.snapshot(doc, input, photos);
    refusePersonalData(story);
    // A photo of a stop that is not on the page anymore does not go public either.
    const shown = new Set(photosOf(story).map((photo) => photo.url));
    const pending: PendingStory = {
      id: this.runtime.id('check'),
      story,
      photos: photos
        .filter(({ id }) => shown.has(`${PREVIEW}${id}.webp`))
        .map(({ id, caption }) => ({ id, caption })),
    };
    return this.units.run(async (unit) => {
      const { tx } = unit;
      await this.store.lock(tx, userId, tripId);
      const row = await tx
        .selectFrom('publications')
        .select(['state', 'slug'])
        .where('trip_id', '=', tripId)
        .executeTakeFirst();
      if (row?.state === 'hidden_by_operator') {
        throw new SnaptripError(
          'CONFLICT',
          'A moderator took this trip offline, so it cannot be published again',
        );
      }
      if (row?.state === 'published_public') return { status: row.state, slug: row.slug };
      if (row?.state !== 'checking') {
        const values = {
          state: 'checking' as const,
          slug: null,
          reason: null,
          about: null,
          photo_id: null,
          pending: json(pending),
          updated_at: this.runtime.now(),
        };
        await tx
          .insertInto('publications')
          .values({ trip_id: tripId, ...values })
          .onConflict((c) => c.column('trip_id').doUpdateSet(values))
          .execute();
      }
      // Also when one is under way: it does nothing twice, and goes on if it had stopped.
      unit.onCommit(() => this.launch(tripId));
      return { status: 'checking' as const, slug: null };
    });
  }

  /** Better to say so at once than to let the traveler wait for a check that cannot happen. */
  private async canCheck(userId: string): Promise<void> {
    if (!this.reader.ready) {
      throw new SnaptripError('UPSTREAM_DEGRADED', NOBODY);
    }
    await this.spend.check(this.keyed.hash('model', userId)).catch((error: unknown) => {
      if (!(error instanceof SnaptripError)) throw error;
      throw new SnaptripError(
        'RATE_LIMITED',
        'No more trips can be checked for publishing today. Yours stays private. Try again tomorrow',
      );
    });
  }

  private async snapshot(
    doc: TripDocument,
    input: Input,
    photos: Awaited<ReturnType<Photos['of']>>,
  ): Promise<PublicStorySnapshot> {
    // Only what is in memory: this is asked again with every letter of the title.
    const { legs } = await this.live.of(doc);
    return buildStorySnapshot(doc, {
      title: input.title.trim() || 'Untitled trip',
      tripState: input.tripState,
      includeCosts: input.includeCosts,
      includeDates: input.includeDates,
      slug: 'preview',
      publishedAt: this.runtime.iso(),
      suggestedMode: (legId) => legs[legId]?.mode ?? null,
      photos: photos.map(({ id, item_id: itemId, is_cover: isCover, caption }) => ({
        itemId,
        isCover,
        photo: { url: `${PREVIEW}${id}.webp`, caption, credit: null, aiIllustration: false },
      })),
    });
  }

  // --- the check -----------------------------------------------------------------------------------

  /** Takes up what a restart cut off. */
  async resume(): Promise<void> {
    const rows = await this.db
      .selectFrom('publications')
      .select('trip_id')
      .where('state', '=', 'checking')
      .execute();
    for (const { trip_id: tripId } of rows) this.launch(tripId);
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.closing.abort();
    await Promise.all(this.atWork.values());
  }

  private launch(tripId: string): void {
    if (this.atWork.has(tripId) || this.closing.signal.aborted) return;
    const work = this.untilDone(tripId).finally(() => this.atWork.delete(tripId));
    this.atWork.set(tripId, work);
  }

  /**
   * Whatever fails, a model, the disk or the database, the trip waits in `checking` and is tried
   * again. Nothing goes public that nobody looked at, and a verdict is not paid for twice.
   */
  private async untilDone(tripId: string): Promise<void> {
    const { signal } = this.closing;
    const known = new Map<string, Verdict>();
    for (let attempt = 0; !signal.aborted; attempt++) {
      try {
        return await this.check(tripId, known);
      } catch (error) {
        if (signal.aborted) return;
        // Nobody can look at the trip until the owner does something, so it is not kept waiting.
        if (error instanceof ModelRefused && (await this.giveUp(tripId))) return;
        this.log.error('publishing not finished yet', error, { trip: tripId, attempt });
      }
      const pause = PAUSES_MS[Math.min(attempt, PAUSES_MS.length - 1)]!;
      await this.runtime.pause(pause, signal).catch(() => undefined);
    }
  }

  private async giveUp(tripId: string): Promise<boolean> {
    try {
      const row = await this.db
        .selectFrom('publications')
        .select('pending')
        .where('trip_id', '=', tripId)
        .where('state', '=', 'checking')
        .executeTakeFirst();
      const verdict = { ok: false, reason: NOBODY, about: 'other', photoId: null } as const;
      if (row?.pending) await this.refuse(tripId, row.pending.id, verdict);
      return true;
    } catch (error) {
      this.log.error('a trip could not be made private', error, { trip: tripId });
      return false;
    }
  }

  private async check(tripId: string, known: Map<string, Verdict>): Promise<void> {
    const row = await this.db
      .selectFrom('publications')
      .innerJoin('trips', 'trips.id', 'publications.trip_id')
      .select(['publications.pending', 'publications.updated_at', 'trips.owner_id'])
      .where('publications.trip_id', '=', tripId)
      .where('publications.state', '=', 'checking')
      .executeTakeFirst();
    if (!row?.pending) return;
    const { pending } = row;
    if (row.updated_at < this.runtime.after(-GIVE_UP_MS)) {
      return this.refuse(tripId, pending.id, null);
    }
    const pictures = await this.pictures(tripId, pending);
    // Without its photos it is another page than the one the traveler agreed to.
    if (!pictures) return this.refuse(tripId, pending.id, null);
    const verdict =
      known.get(pending.id) ??
      (await judge(this.reader, pending.story, pictures, {
        userId: row.owner_id,
        signal: this.closing.signal,
      }));
    known.set(pending.id, verdict);
    if (!verdict.ok) return this.refuse(tripId, pending.id, verdict);
    await this.open(tripId, pending, pictures);
  }

  private async pictures(tripId: string, { photos }: PendingStory): Promise<DraftPicture[] | null> {
    const found = await Promise.all(
      photos.map(async (photo) => ({
        ...photo,
        bytes: await this.drafts.read('story-drafts', tripId, photo.id),
      })),
    );
    const there = found.filter((photo): photo is DraftPicture => photo.bytes !== null);
    if (there.length === found.length) return there;
    this.log.warn('photos of a story are missing', { trip: tripId });
    return null;
  }

  /** The trip is private as before, and the traveler reads why. */
  private async refuse(
    tripId: string,
    checkId: string,
    verdict: Extract<Verdict, { ok: false }> | null,
  ): Promise<void> {
    const { reason, about, photoId } = verdict ?? UNFINISHED;
    await this.settle(tripId, checkId, async (tx) => {
      await tx
        .updateTable('publications')
        .set({
          state: 'rejected',
          reason,
          about,
          photo_id: photoId,
          pending: null,
          updated_at: this.runtime.now(),
        })
        .where('trip_id', '=', tripId)
        .execute();
    });
    this.log.info('story not published', { trip: tripId, checked: verdict !== null });
  }

  private async open(
    tripId: string,
    pending: PendingStory,
    pictures: DraftPicture[],
  ): Promise<void> {
    const slug = slugFor(pending.story.title);
    const now = this.runtime.now();
    const story = withAddresses(
      { ...pending.story, slug, publishedAt: now.toISOString() },
      (url) => `/uploads/stories/${slug}/${url.slice(PREVIEW.length)}`,
    );
    // First the photos, so the page never points to one that is not there. When something fails, they
    // are left to the sweeper: it asks the database whether the story is public after all.
    for (const { id, bytes } of pictures) await this.files.writeStory(slug, id, bytes);
    const isOpen = await this.settle(tripId, pending.id, async (tx, ownerId) => {
      await tx
        .insertInto('stories')
        .values({
          slug,
          owner_id: ownerId,
          trip_id: tripId,
          provenance: 'community',
          status: 'public',
          story: json(story),
          published_at: now,
        })
        .execute();
      const { trip: card } = storyCards(story, 0);
      await tx
        .insertInto('feed_entries')
        .values({ ...toRow(card, rankOf(now)), entry: json(card) })
        .execute();
      await tx
        .updateTable('publications')
        .set({ state: 'published_public', slug, pending: null, updated_at: now })
        .where('trip_id', '=', tripId)
        .execute();
    });
    if (!isOpen) return this.files.removeStory(slug);
    this.log.info('story published', { trip: tripId, photos: pictures.length });
  }

  /** Only while this very check is still wanted: the trip can be gone, or another server was faster. */
  private settle(
    tripId: string,
    checkId: string,
    work: (tx: Parameters<TripStore['lockAny']>[0], ownerId: string) => Promise<void>,
  ): Promise<boolean> {
    return this.units.run(async ({ tx }) => {
      const trip = await this.store.lockAny(tx, tripId);
      const row = await tx
        .selectFrom('publications')
        .select('pending')
        .where('trip_id', '=', tripId)
        .where('state', '=', 'checking')
        .executeTakeFirst();
      if (!trip || row?.pending?.id !== checkId) return false;
      await work(tx, trip.ownerId);
      return true;
    });
  }
}

const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';

/** Readable, and with an end that cannot be guessed, since each publication gets a new one. */
function slugFor(title: string): string {
  const words = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '');
  const end = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  return `${words || 'trip'}-${end}`;
}

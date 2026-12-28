import {
  FEED_BUDGETS,
  FEED_DAYS,
  FeedFiltersSchema,
  feedNeedles,
  SnaptripError,
  type EndpointOutput,
  type EndpointRegistry,
  type FeedEntry,
  type FeedFilters,
} from '@snaptrip/shared';
import { sql, type RawBuilder, type SelectQueryBuilder } from 'kysely';
import { z } from 'zod';
import type { Db } from '../core/db.js';
import type { Database } from '../core/schema.js';

type Page = EndpointOutput<(typeof EndpointRegistry)['feed']['list']>;
type Saved = EndpointOutput<(typeof EndpointRegistry)['feed']['saved']>;
type Sort = z.output<typeof FeedFiltersSchema>['sort'];

const PAGE = 12;

/** One rising number per order, so the next page can start after any entry, whatever came in since. */
const SORT_KEY: Record<Sort, RawBuilder<number>> = {
  featured: sql<number>`feed_entries.rank`,
  recent: sql<number>`-extract(epoch FROM feed_entries.published_at)::float8`,
  budget: sql<number>`coalesce(feed_entries.per_person_idr, 1e15)::float8`,
  remixed: sql<number>`-stories.remix_count::float8`,
};
const ID = sql<string>`feed_entries.id COLLATE "C"`;

const CursorSchema = z.tuple([
  z.enum(['featured', 'recent', 'budget', 'remixed']),
  z.number(),
  z.string().max(200),
]);

/** What Explore shows. It is read from the database alone: no provider and no model is asked. */
export class Feed {
  constructor(private readonly db: Db) {}

  async list(filters: FeedFilters, cursor: string | null, userId: string | null): Promise<Page> {
    const sort: Sort = filters.sort ?? 'featured';
    const key = SORT_KEY[sort];
    let query = filtered(this.entries(userId), filters);
    const after = cursor === null ? null : readCursor(cursor, sort);
    if (after) query = query.where(sql<boolean>`(${key}, ${ID}) > (${after.key}, ${after.id})`);
    const rows = await query
      .select(key.as('sort_key'))
      .orderBy(key)
      .orderBy(ID)
      .limit(PAGE + 1)
      .execute();
    const page = rows.slice(0, PAGE);
    const last = page.at(-1);
    return {
      entries: page.map(toEntry),
      nextCursor: rows.length > PAGE && last ? writeCursor(sort, last.sort_key, last.id) : null,
    };
  }

  /** In the order they were saved. A trip that went offline since stays in the list without a card. */
  async saved(userId: string): Promise<Saved> {
    const saves = await this.db
      .selectFrom('saves')
      .select('slug')
      .where('user_id', '=', userId)
      .orderBy('created_at')
      .orderBy('slug')
      .execute();
    if (!saves.length) return [];
    const rows = await this.entries(userId)
      .where('feed_entries.kind', '=', 'trip')
      .where(
        'feed_entries.slug',
        'in',
        saves.map((save) => save.slug),
      )
      .execute();
    const entries = new Map(rows.map((row) => [row.entry.slug, toEntry(row)]));
    return saves.map(({ slug }) => ({ slug, entry: entries.get(slug) ?? null }));
  }

  private entries(userId: string | null) {
    return this.db
      .selectFrom('feed_entries')
      .innerJoin('stories', 'stories.slug', 'feed_entries.slug')
      .leftJoin('saves', (join) =>
        join.onRef('saves.slug', '=', 'feed_entries.slug').on('saves.user_id', '=', userId ?? ''),
      )
      .select([
        'feed_entries.id',
        'feed_entries.entry',
        'stories.remix_count',
        'saves.user_id as saved_by',
      ]);
  }
}

type Tables = Database & { saves: Database['saves'] | never };

/** The same rules as `matchesFeedFilters`, which the page uses on the mock. */
function filtered<O>(
  query: SelectQueryBuilder<Tables, 'feed_entries' | 'stories' | 'saves', O>,
  { destination, duration, budget, tag }: FeedFilters,
) {
  const needles = feedNeedles(destination);
  let q = query;
  // Days and routes are for browsing. A search lists each trip once.
  if (needles.length || duration || budget || tag) q = q.where('feed_entries.kind', '=', 'trip');
  if (needles.length) {
    q = q.where((eb) =>
      eb.or(needles.map((needle) => sql<boolean>`strpos(feed_entries.search, ${needle}) > 0`)),
    );
  }
  if (duration) {
    const [least, most] = FEED_DAYS[duration];
    q = q.where('feed_entries.duration_days', '>=', least);
    q = q.where('feed_entries.duration_days', '<=', most);
  }
  if (budget) {
    const [least, most] = FEED_BUDGETS[budget];
    q = q.where('feed_entries.per_person_idr', '>=', least);
    q = q.where('feed_entries.per_person_idr', '<=', most);
  }
  if (tag) q = q.where(sql<boolean>`${tag} = ANY (feed_entries.tags)`);
  return q;
}

const toEntry = (row: {
  entry: FeedEntry;
  remix_count: number;
  saved_by: string | null;
}): FeedEntry => ({ ...row.entry, remixCount: row.remix_count, saved: row.saved_by !== null });

/** The row of one card. What can change without the story, such as copies, is joined when read. */
export const toRow = (entry: FeedEntry, rank: number) => ({
  id: entry.id,
  slug: entry.slug,
  kind: entry.kind,
  rank,
  duration_days: entry.durationDays,
  per_person_idr: entry.perPersonIdr,
  tags: entry.tags,
  search: [entry.title, ...entry.destinations].join('\n').toLowerCase(),
  published_at: new Date(entry.publishedAt),
});

const writeCursor = (sort: Sort, key: number, id: string): string =>
  Buffer.from(JSON.stringify([sort, key, id])).toString('base64url');

function readCursor(cursor: string, sort: Sort): { key: number; id: string } {
  try {
    const text = Buffer.from(cursor, 'base64url').toString();
    const [as, key, id] = CursorSchema.parse(JSON.parse(text));
    if (as === sort) return { key, id };
  } catch {
    // Not one of ours.
  }
  throw new SnaptripError('VALIDATION', 'Start again from the top of the list');
}

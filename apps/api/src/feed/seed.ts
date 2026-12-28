import {
  BlueprintSchema,
  curatedStories,
  storyCards,
  weaveFeed,
  type Blueprint,
  type PhotoCredits,
  type PublicStorySnapshot,
} from '@snaptrip/shared';
import { sql } from 'kysely';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { json, type Db } from '../core/db.js';
import type { PublicFiles } from '../media/public-files.js';
import { photosOf } from '../publish/story-photos.js';
import { toRow } from './feed.js';

const CreditsSchema = z.record(z.string(), z.looseObject({ credit: z.string() }));

export interface Imported {
  stories: number;
  entries: number;
  photos: number;
  withdrawn: number;
}

/**
 * Brings the curated trips of `content` into the database and their photos into the public folder.
 * Running it again changes only what is different: counts of copies, saves and a trip that an
 * operator took down stay as they are.
 */
export async function importSeed(
  db: Db,
  files: PublicFiles,
  contentDir: string,
): Promise<Imported> {
  const { blueprints, credits } = await readBlueprints(join(contentDir, 'blueprints'));
  const stories = curatedStories(blueprints, credits);
  const off = await db
    .selectFrom('stories')
    .select('slug')
    .where('status', '=', 'hidden')
    .execute();
  const visible = stories.filter((story) => !off.some(({ slug }) => slug === story.slug));
  const photos = await copyPhotos(visible, files, contentDir);
  const slugs = stories.map((story) => story.slug);
  const { withdrawn, ...done } = await db.transaction().execute(async (tx) => {
    // Two imports at once would each remove what the other one adds.
    await sql`SELECT pg_advisory_xact_lock(hashtext('snaptrip seed import'))`.execute(tx);
    const known = await tx
      .selectFrom('stories')
      .select(['slug', 'provenance', 'status'])
      .where((eb) => eb.or([eb('provenance', '=', 'curated'), eb('slug', 'in', slugs)]))
      .orderBy('slug')
      .forUpdate()
      .execute();
    const taken = known.find((row) => row.provenance !== 'curated');
    if (taken) throw new Error(`The address ${taken.slug} belongs to a traveler`);
    const hidden = new Set(known.filter((r) => r.status === 'hidden').map((r) => r.slug));
    const shown = stories.filter((story) => !hidden.has(story.slug));
    for (const story of shown) {
      const row = {
        status: 'public' as const,
        story: json(story),
        published_at: new Date(story.publishedAt),
        gone_at: null,
      };
      await tx
        .insertInto('stories')
        .values({ slug: story.slug, provenance: 'curated', ...row })
        .onConflict((c) => c.column('slug').doUpdateSet(row))
        .execute();
    }
    const old = known.filter((row) => row.status === 'public' && !slugs.includes(row.slug));
    for (const { slug } of old) {
      await tx
        .updateTable('stories')
        .set({ status: 'unpublished', story: null, gone_at: sql<Date>`now()` })
        .where('slug', '=', slug)
        .execute();
    }
    await tx
      .deleteFrom('feed_entries')
      .where('slug', 'in', [...known.map((row) => row.slug), ...slugs])
      .execute();
    const entries = weaveFeed(shown.map((story) => storyCards(story, 0)));
    if (entries.length) {
      await tx
        .insertInto('feed_entries')
        .values(entries.map((entry, i) => ({ ...toRow(entry, i), entry: json(entry) })))
        .execute();
    }
    return {
      stories: shown.length,
      entries: entries.length,
      withdrawn: old.map((row) => row.slug),
    };
  });
  for (const slug of withdrawn) await files.removeSeed(slug);
  return { ...done, photos, withdrawn: withdrawn.length };
}

async function readBlueprints(
  directory: string,
): Promise<{ blueprints: Blueprint[]; credits: PhotoCredits }> {
  const blueprints: Blueprint[] = [];
  let credits: PhotoCredits = {};
  for (const name of (await readdir(directory)).sort()) {
    if (!name.endsWith('.json')) continue;
    const content: unknown = JSON.parse(await readFile(join(directory, name), 'utf8'));
    if (name === 'credits.json') {
      credits = CreditsSchema.parse(content);
      continue;
    }
    const parsed = BlueprintSchema.safeParse(content);
    if (!parsed.success) throw new Error(`${name}: ${z.prettifyError(parsed.error)}`);
    if (name !== `${parsed.data.slug}.json`) throw new Error(`${name} has another slug inside`);
    blueprints.push(parsed.data);
  }
  if (!blueprints.length) throw new Error(`No curated trips in ${directory}`);
  return { blueprints, credits };
}

/** Before the database, so no page ever points to a photo that is not there. */
async function copyPhotos(
  stories: PublicStorySnapshot[],
  files: PublicFiles,
  contentDir: string,
): Promise<number> {
  const urls = new Set(stories.flatMap((story) => photosOf(story).map((photo) => photo.url)));
  let copied = 0;
  for (const url of urls) {
    const path = url.replace('/uploads/seed/', '');
    const bytes = await readFile(join(contentDir, 'media', 'seed', path)).catch(() => {
      throw new Error(`The photo ${path} is missing`);
    });
    if (await files.writeSeed(path, bytes)) copied += 1;
  }
  return copied;
}

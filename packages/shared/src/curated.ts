import type { Blueprint } from './blueprint.js';
import type { StoryPhoto } from './flows.js';
import type { FeedEntry, PublicStorySnapshot } from './social.js';

// Curated trips as stories, and the cards the feed shows for a story.

/** Where a seed photo came from, by `slug/file`. */
export type PhotoCredits = Readonly<Record<string, { credit: string }>>;

const FEATURED_ORDER: readonly string[] = [
  'bali-temples-and-coffee',
  'yogyakarta-heritage-weekend',
  'singapore-by-mrt',
  'bandung-highlands-weekend',
  'lombok-beaches-and-gili',
  'labuan-bajo-by-boat',
  'bromo-and-tumpak-sewu',
  'lake-toba-slow-days',
  'raja-ampat-island-days',
  'tokyo-first-timers',
  'seoul-old-and-new',
  'istanbul-two-shores',
];

/** The order curated trips are featured in. Trips outside the list follow by slug. */
export function featuredBlueprints(blueprints: readonly Blueprint[]): Blueprint[] {
  const rank = (slug: string) => {
    const at = FEATURED_ORDER.indexOf(slug);
    return at === -1 ? FEATURED_ORDER.length : at;
  };
  return [...blueprints].sort((a, b) => rank(a.slug) - rank(b.slug) || (a.slug < b.slug ? -1 : 1));
}

function toSeedPhoto(
  credits: PhotoCredits,
  slug: string,
  photo: { file: string; caption: string } | null,
): StoryPhoto | null {
  if (!photo) return null;
  const credit = credits[`${slug}/${photo.file}`]?.credit ?? null;
  return {
    url: `/uploads/seed/${slug}/${photo.file}.webp`,
    caption: photo.caption,
    credit,
    aiIllustration: false,
  };
}

function blueprintToStory(
  bp: Blueprint,
  index: number,
  credits: PhotoCredits,
): PublicStorySnapshot {
  const dayOffset = String(27 - Math.min(index, 20)).padStart(2, '0');
  return {
    slug: bp.slug,
    title: bp.title,
    destinations: [...bp.destinations],
    provenance: 'curated',
    tripState: null,
    durationDays: bp.days.length,
    dates: null,
    tags: [...bp.tags],
    cover: toSeedPhoto(credits, bp.slug, bp.cover),
    costSummary: {
      perPersonIdr: bp.perPersonIdr,
      basis: 'estimate',
      byCategory: { ...bp.byCategory },
    },
    photos: [],
    days: bp.days.map((day, d) => ({
      number: d + 1,
      title: day.title,
      stops: day.stops.map((s, i) => {
        const photo = toSeedPhoto(credits, bp.slug, s.photo);
        const next = day.stops[i + 1];
        return {
          type: s.type,
          label: s.label,
          startTime: s.startTime,
          durationMin: s.durationMin,
          photos: photo ? [photo] : [],
          // A transfer already says how it gets there.
          onward: next && next.type !== 'transfer' && s.type !== 'transfer' ? day.mode : null,
        };
      }),
    })),
    publishedAt: `2026-12-${dayOffset}T08:00:00Z`,
  };
}

/** Stories of the curated trips, in the order they are featured. */
export const curatedStories = (
  blueprints: readonly Blueprint[],
  credits: PhotoCredits = {},
): PublicStorySnapshot[] =>
  featuredBlueprints(blueprints).map((bp, i) => blueprintToStory(bp, i, credits));

export function storyOutline(story: PublicStorySnapshot): string[][] {
  return story.days.map((d) => d.stops.map((s) => s.label).slice(0, 12));
}

/** Every card one story can appear as in the feed. */
export interface StoryCards {
  trip: FeedEntry;
  days: FeedEntry[];
  guide: FeedEntry;
}

export function storyCards(story: PublicStorySnapshot, remixCount: number): StoryCards {
  const base = {
    slug: story.slug,
    title: story.title,
    destinations: story.destinations,
    perPersonIdr: story.costSummary?.perPersonIdr ?? null,
    costBasis: story.costSummary?.basis ?? null,
    tags: story.tags,
    provenance: story.provenance,
    tripState: story.tripState,
    cover: story.cover,
    remixCount,
    saved: false,
    publishedAt: story.publishedAt,
  };
  const whole = { ...base, durationDays: story.durationDays, outline: storyOutline(story) };
  // The first day is mostly arrival, so longer trips are shown by the days after it.
  const spotlit = story.days.length >= 3 ? story.days.slice(1) : story.days;
  return {
    trip: { ...whole, id: `${story.slug}.trip`, kind: 'trip', dayNumber: null },
    days: spotlit.map((day) => ({
      ...base,
      id: `${story.slug}.day${day.number}`,
      kind: 'day_spotlight',
      durationDays: 1,
      outline: [day.stops.map((stop) => stop.label).slice(0, 12)],
      dayNumber: day.number,
    })),
    guide: { ...whole, id: `${story.slug}.route_guide`, kind: 'route_guide', dayNumber: null },
  };
}

/**
 * Mostly whole trips. A single day or a route breaks the rhythm, always about another place.
 * `between` adds more cards after every third trip.
 */
export function weaveFeed(
  cards: readonly StoryCards[],
  between: readonly FeedEntry[] = [],
): FeedEntry[] {
  const out: FeedEntry[] = [];
  const n = cards.length;
  cards.forEach(({ trip }, i) => {
    out.push(trip);
    const extra = i % 3 === 2 ? between[(i - 2) / 3] : undefined;
    if (extra) out.push(extra);
    if (i % 2 === 0) return;
    const away = cards[(i + 5) % n]!;
    out.push(i % 4 === 1 ? away.days[(i >> 2) % away.days.length]! : away.guide);
  });
  return out;
}

import type { EndpointOutput, EndpointRegistry, TripSummary } from './endpoints.js';
import { computeLedger } from './money.js';
import { countTravelers } from './party.js';
import type { Approval, TripOp } from './ops.js';
import { itemsInDay } from './schedule.js';
import type { CostSummary, FeedEntry, FeedFilters } from './social.js';
import type { TripDocument } from './trip.js';
import { KNOWN_PLACES } from './understand.js';

// What the lists and comparisons show about a trip or a story, worked out the same way everywhere.

type Attention = TripSummary['attention'];
type ApprovalTarget = Approval['targets'][number];

const plannedStops = (doc: TripDocument) =>
  doc.days.map((day) => itemsInDay(doc, day.id).filter((item) => item.type !== 'note'));

export function tripSummary(
  doc: TripDocument,
  about: {
    updatedAt: string;
    publishedSlug: string | null;
    proofCount: number;
    pendingApproval: boolean;
    pendingProof: boolean;
    running: boolean;
  },
): TripSummary {
  const days = plannedStops(doc);
  const attention: Attention = about.pendingApproval
    ? 'needs_approval'
    : about.pendingProof
      ? 'proof_to_review'
      : about.running
        ? 'building'
        : about.publishedSlug
          ? 'published'
          : null;
  return {
    id: doc.id,
    title: doc.brief.title.value,
    destinations: doc.brief.destinations.value,
    startDate: doc.brief.dates.value?.startDate ?? null,
    endDate: doc.brief.dates.value?.endDate ?? null,
    projectedIdr: computeLedger(doc).projectedIdr,
    travelers: Math.max(1, countTravelers(doc)),
    opening: (days.find((stops) => stops.length > 0) ?? []).slice(0, 3).map((item) => item.label),
    attention,
    stopsPerDay: days.map((stops) => stops.length),
    publishedSlug: about.publishedSlug,
    proofCount: about.proofCount,
    updatedAt: about.updatedAt,
  };
}

/** Two open proposals about the same thing would leave it unclear which one a “yes” answers. */
export function aboutTheSame(a: readonly ApprovalTarget[], b: readonly ApprovalTarget[]): boolean {
  const key = (t: ApprovalTarget) => `${t.entity}:${t.id}:${t.group}`;
  const keys = new Set(a.map(key));
  return b.some((target) => keys.has(key(target)));
}

// --- a trip made from a story --------------------------------------------------------------------

export interface StopTime {
  day: number;
  time: string | null;
}
/** When every stop is, to be compared with later. */
export function stopTimes(doc: TripDocument): Record<string, StopTime> {
  return Object.fromEntries(
    doc.days.flatMap((day, i) =>
      itemsInDay(doc, day.id).map((item) => [item.id, { day: i + 1, time: item.startTime }]),
    ),
  );
}

export interface RemixOrigin {
  /** Names of the stops as the story had them, by item id. */
  originals: Record<string, string>;
  /** When they were, on which day of the trip. Copies of before this was kept have none. */
  times?: Record<string, StopTime>;
  /** Stops that were looked at and kept or changed on purpose. */
  checked: string[];
  reasons: Record<string, string>;
  source: { slug: string; title: string; costs: CostSummary | null };
}

export type RemixDiff = EndpointOutput<(typeof EndpointRegistry)['remix']['diff']>;

export function remixDiff(
  doc: TripDocument,
  remix: RemixOrigin | null,
  running: boolean,
): RemixDiff {
  if (!remix) return { original: null, entries: [] };
  const now = stopTimes(doc);
  return {
    original: remix.source,
    entries: Object.entries(remix.originals).map(([itemId, original]) => {
      const item = doc.items[itemId];
      const renamed = item !== undefined && item.label !== original;
      const [then, today] = [remix.times?.[itemId], now[itemId]];
      const retimed =
        then !== undefined &&
        today !== undefined &&
        (then.day !== today.day || then.time !== today.time);
      const adapted = renamed || retimed;
      const checked = remix.checked.includes(itemId);
      return {
        itemId,
        label: item?.label ?? original,
        originalLabel: renamed || !item ? original : null,
        was: retimed ? then : null,
        // A stop that ended up in Ideas is not part of the trip, whatever its name is.
        state:
          !item || item.dayId === null || (!checked && !adapted)
            ? 'needs_attention'
            : adapted
              ? 'adapted'
              : 'kept',
        progress: adapted
          ? 'adapted'
          : checked
            ? 'checked'
            : running
              ? 'carried_over'
              : 'not_checked',
        reason:
          remix.reasons[itemId] ??
          (!item ? 'This stop was removed' : item.dayId === null ? 'Moved to Ideas' : null),
      };
    }),
  };
}

/**
 * Puts back what a stop was in the story: its name, or its hour when only that is another one. A stop
 * that is gone comes back as an idea.
 */
export function restoreStopOps(
  doc: TripDocument,
  itemId: string,
  original: string,
  then?: StopTime,
): TripOp[] {
  const item = doc.items[itemId];
  if (!item) {
    return [{ type: 'add_item', itemId, dayId: null, item: { type: 'activity', label: original } }];
  }
  const day = then && doc.days[then.day - 1];
  if (item.label === original && then?.time && day) {
    const { time: startTime } = then;
    const patch = { startTime, flexibility: item.flexibility };
    const before = itemsInDay(doc, day.id).filter(
      (i) => i.id !== itemId && i.startTime !== null && i.startTime <= startTime,
    );
    return [
      { type: 'move_item', itemId, dayId: day.id, afterItemId: before.at(-1)?.id ?? null },
      { type: 'update_item', itemId, patch },
    ];
  }
  // A story does not say where its stops are, and the place in the plan is that of the other stop.
  const patch = { label: original, ...(item.label !== original && { placeId: null }) };
  const ops: TripOp[] = [{ type: 'update_item', itemId, patch }];
  // The name of a price follows its stop.
  if (item.bookingId) {
    ops.push({ type: 'upsert_booking', bookingId: item.bookingId, patch: { title: original } });
  }
  return ops;
}

/** A booking stays in the trip when its file is deleted, but no longer points to it. */
export const detachDocumentOps = (doc: TripDocument, documentId: string): TripOp[] =>
  Object.values(doc.bookings)
    .filter((booking) => booking.documentId === documentId)
    .map((booking) => ({
      type: 'upsert_booking',
      bookingId: booking.id,
      patch: { documentId: null },
    }));

/** What a public story of this trip never shows, counted for the traveler. */
export const keptPrivate = (doc: TripDocument) => {
  const bookings = Object.values(doc.bookings);
  return {
    proofs: bookings.filter((b) => b.documentId).length,
    bookingCodes: bookings.filter((b) => b.confirmationMasked).length,
    privateNotes: Object.values(doc.items).filter((i) => i.notes || i.type === 'note').length,
  };
};

// --- the feed ------------------------------------------------------------------------------------

/** What the choices of the filters mean: the least and the most, both included. */
export const FEED_DAYS = {
  '1-2': [1, 2],
  '3-4': [3, 4],
  '5-7': [5, 7],
  '8+': [8, 1_000],
} as const;
export const FEED_BUDGETS = {
  lt3: [0, 3e6 - 1],
  '3-7': [3e6, 7e6 - 1],
  '7-15': [7e6, 15e6],
  gt15: [15e6 + 1, Number.MAX_SAFE_INTEGER],
} as const;
const within = (value: number, [least, most]: readonly [number, number]) =>
  value >= least && value <= most;

/** Other names of places, and the regions they are in, as people in Indonesia type them. */
const OTHER_NAMES: Record<string, string> = {
  jogja: 'yogyakarta',
  jogjakarta: 'yogyakarta',
  jogyakarta: 'yogyakarta',
  singapura: 'singapore',
  kl: 'kuala lumpur',
  korea: 'seoul',
  'korea selatan': 'seoul',
  'south korea': 'seoul',
  jepang: 'tokyo',
  japan: 'tokyo',
  turki: 'istanbul',
  turkey: 'istanbul',
  'jawa barat': 'bandung',
  'west java': 'bandung',
  'jawa timur': 'malang',
  'east java': 'malang',
  flores: 'labuan bajo',
  ntt: 'labuan bajo',
  ntb: 'lombok',
  papua: 'raja ampat',
  'sumatera utara': 'toba',
  'north sumatra': 'toba',
  sumatra: 'toba',
  sumatera: 'toba',
  tokio: 'tokyo',
};
/** “Gunung Bromo”, “Mount Bromo” and “Bromo” are one place. */
const KIND = /^(?:gunung|mount|mt\.?|danau|lake|pulau|island of|kota|pantai)\s+(?=\S{3})/;
/** “Liburan ke Bali 3 hari” and “4 days in Bali” look for Bali. */
const FILLER =
  /\b(?:\d+\s*(?:hari|malam|days?|nights?)|liburan|wisata|jalan[- ]jalan|holidays?|trips?|travel|ke|di|in|to)\b/g;
/** Trips are kept by their places. “Solo” is left out, because it is also a way to travel. */
const INDONESIA = [
  ...KNOWN_PLACES.filter((p) => p.country === 'Indonesia' && p.name !== 'Solo').map((p) =>
    p.name.toLowerCase(),
  ),
  ...['toba', 'ubud', 'komodo', 'bromo'],
];

/** What a search for a place looks for in titles and destinations: one of these. */
export function feedNeedles(destination: string | null | undefined): string[] {
  const typed = (destination ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const plain = typed.replace(FILLER, ' ').replace(/\s+/g, ' ').trim() || typed;
  // “Bali, Indonesia” is Bali.
  const [place = '', ...where] = plain.split(/\s*,\s*/).filter(Boolean);
  if (!where.length && place.length > 3 && 'indonesia'.startsWith(place)) return INDONESIA;
  const needle = feedNeedle(place);
  return needle ? [needle] : [];
}

function feedNeedle(place: string): string {
  const typed = place.replace(KIND, '');
  const known =
    typed in OTHER_NAMES
      ? typed
      : Object.keys(OTHER_NAMES).find((name) => typed.length > 3 && name.startsWith(typed));
  return known ? OTHER_NAMES[known]! : typed;
}

export function matchesFeedFilters(e: FeedEntry, f: Omit<FeedFilters, 'sort'>): boolean {
  const cost = e.perPersonIdr;
  const needles = feedNeedles(f.destination);
  // Days and routes are for browsing. A search lists each trip once.
  const searching = Boolean(needles.length || f.duration || f.budget || f.tag);
  return (
    (!searching || e.kind === 'trip') &&
    (!needles.length ||
      needles.some((needle) =>
        [e.title, ...e.destinations].some((text) => text.toLowerCase().includes(needle)),
      )) &&
    (!f.duration || within(e.durationDays, FEED_DAYS[f.duration])) &&
    (!f.budget || (cost !== null && within(cost, FEED_BUDGETS[f.budget]))) &&
    (!f.tag || e.tags.includes(f.tag))
  );
}

/** For `featured` the given order stands. */
export function feedOrder(sort: FeedFilters['sort']) {
  return (a: FeedEntry, b: FeedEntry): number => {
    const primary = {
      featured: 0,
      recent: a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0,
      budget: (a.perPersonIdr ?? Infinity) - (b.perPersonIdr ?? Infinity) || 0,
      remixed: b.remixCount - a.remixCount,
    }[sort];
    return primary || (sort === 'featured' ? 0 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  };
}

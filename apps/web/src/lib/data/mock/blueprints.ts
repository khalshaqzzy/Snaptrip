import {
  BlueprintSchema,
  type Blueprint,
  type FeedEntry,
  type PublicStorySnapshot,
  type StoryPhoto,
} from '@snaptrip/shared';

// Hand-written synthetic seed data and blueprint loader. Never paste captured provider responses here.

/** Searched for in production bundles to prove that no mock code ships. */
export const MOCK_SENTINEL = 'SNAPTRIP_MOCK_PROVIDER_7F3A';

const FEATURED_ORDER = [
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

type CreditMap = Record<string, { credit: string }>;

const rawModules = import.meta.glob('../../../../../../content/blueprints/*.json', {
  eager: true,
  import: 'default',
});

function loadBlueprints(): { blueprints: Blueprint[]; credits: CreditMap } {
  let credits: CreditMap = {};
  const loaded = new Map<string, Blueprint>();

  for (const [path, mod] of Object.entries(rawModules)) {
    const file = path.split('/').at(-1) ?? '';
    if (file === 'credits.json') {
      if (mod && typeof mod === 'object') credits = mod as CreditMap;
      continue;
    }
    const parsed = BlueprintSchema.safeParse(mod);
    if (parsed.success) {
      loaded.set(parsed.data.slug, parsed.data);
    }
  }

  const blueprints = [...loaded.values()].sort((a, b) => {
    const ai = FEATURED_ORDER.indexOf(a.slug);
    const bi = FEATURED_ORDER.indexOf(b.slug);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    return a.slug < b.slug ? -1 : 1;
  });

  return { blueprints, credits };
}

const { blueprints: LOADED_BLUEPRINTS, credits: CREDITS } = loadBlueprints();

export const BLUEPRINTS: readonly Blueprint[] = LOADED_BLUEPRINTS;

function toSeedPhoto(
  slug: string,
  photo: { file: string; caption: string } | null,
): StoryPhoto | null {
  if (!photo) return null;
  const credit = CREDITS[`${slug}/${photo.file}`]?.credit ?? null;
  return {
    url: `/uploads/seed/${slug}/${photo.file}.webp`,
    caption: photo.caption,
    credit,
    aiIllustration: false,
  };
}

function blueprintToStory(bp: Blueprint, index: number): PublicStorySnapshot {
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
    cover: toSeedPhoto(bp.slug, bp.cover),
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
        const photo = toSeedPhoto(bp.slug, s.photo);
        const next = day.stops[i + 1];
        return {
          type: s.type,
          label: s.label,
          startTime: s.startTime,
          photos: photo ? [photo] : [],
          // A transfer already says how it gets there.
          onward: next && next.type !== 'transfer' && s.type !== 'transfer' ? day.mode : null,
        };
      }),
    })),
    publishedAt: `2026-12-${dayOffset}T08:00:00Z`,
  };
}

type Story = PublicStorySnapshot;
type CommunitySeed = Omit<Story, 'photos' | 'days'> & {
  mode: Exclude<Story['days'][number]['stops'][number]['onward'], null>;
  days: (Omit<Story['days'][number], 'title' | 'stops'> & {
    title: string;
    stops: Omit<Story['days'][number]['stops'][number], 'onward'>[];
  })[];
};
const COMMUNITY: CommunitySeed[] = [
  {
    slug: 'slow-weekend-in-ubud',
    mode: 'TWO_WHEELER',
    title: 'Slow weekend in Ubud on a budget',
    destinations: ['Bali'],
    provenance: 'community',
    tripState: 'traveled',
    durationDays: 2,
    dates: { startDate: '2026-11-14', endDate: '2026-11-15' },
    tags: ['coffee', 'nature'],
    cover: null,
    costSummary: {
      perPersonIdr: 2_350_000,
      basis: 'actual',
      byCategory: { stay: 1_100_000, food: 750_000, activity: 300_000, transport: 200_000 },
    },
    days: [
      {
        number: 1,
        title: 'Ridge walk and rice fields',
        stops: [
          {
            type: 'activity',
            label: 'Campuhan ridge morning walk',
            startTime: '07:30',
            photos: [],
          },
          {
            type: 'food',
            label: 'Warung lunch near the rice fields',
            startTime: '12:00',
            photos: [],
          },
          { type: 'food', label: 'Roastery afternoon pour-over', startTime: '15:00', photos: [] },
        ],
      },
      {
        number: 2,
        title: 'Market and clay',
        stops: [
          { type: 'activity', label: 'Morning village market', startTime: '08:00', photos: [] },
          { type: 'activity', label: 'Ceramic studio visit', startTime: '11:00', photos: [] },
        ],
      },
    ],
    publishedAt: '2026-12-26T10:00:00Z',
  },
  {
    slug: 'solo-food-run-jogja',
    mode: 'TWO_WHEELER',
    title: 'Solo food and coffee run in Yogyakarta',
    destinations: ['Yogyakarta'],
    provenance: 'community',
    tripState: 'traveled',
    durationDays: 2,
    dates: { startDate: '2026-10-18', endDate: '2026-10-19' },
    tags: ['food', 'coffee'],
    cover: null,
    costSummary: {
      perPersonIdr: 1_400_000,
      basis: 'actual',
      byCategory: { stay: 550_000, food: 550_000, transport: 300_000 },
    },
    days: [
      {
        number: 1,
        title: 'Snacks to charcoal coffee',
        stops: [
          {
            type: 'food',
            label: 'Pasar Beringharjo morning snacks',
            startTime: '08:30',
            photos: [],
          },
          { type: 'activity', label: 'Kotagede silver lanes', startTime: '11:00', photos: [] },
          { type: 'food', label: 'Charcoal coffee stall at dusk', startTime: '18:30', photos: [] },
        ],
      },
      {
        number: 2,
        title: 'Soto and art',
        stops: [
          { type: 'food', label: 'Soto breakfast near Tugu', startTime: '08:00', photos: [] },
          { type: 'activity', label: 'Contemporary art museum', startTime: '10:30', photos: [] },
        ],
      },
    ],
    publishedAt: '2026-12-25T14:00:00Z',
  },
  {
    slug: 'family-3-days-singapore',
    mode: 'TRANSIT',
    title: '3 easy days in Singapore with parents',
    destinations: ['Singapore'],
    provenance: 'community',
    tripState: 'planned',
    durationDays: 3,
    dates: null,
    tags: ['city', 'food'],
    cover: null,
    costSummary: {
      perPersonIdr: 5_900_000,
      basis: 'estimate',
      byCategory: { stay: 3_200_000, food: 1_400_000, activity: 900_000, transport: 400_000 },
    },
    days: [
      {
        number: 1,
        title: 'Orchids and hawkers',
        stops: [
          {
            type: 'activity',
            label: 'Botanic Gardens orchid walk',
            startTime: '09:30',
            photos: [],
          },
          { type: 'food', label: 'Tiong Bahru hawker lunch', startTime: '12:30', photos: [] },
        ],
      },
      {
        number: 2,
        title: 'Under the domes',
        stops: [
          { type: 'activity', label: 'Flower Dome morning', startTime: '10:00', photos: [] },
          { type: 'food', label: 'Chinatown dim sum tea', startTime: '14:00', photos: [] },
        ],
      },
      {
        number: 3,
        title: 'Peranakan East Coast',
        stops: [
          { type: 'activity', label: 'Peranakan museum', startTime: '10:30', photos: [] },
          { type: 'food', label: 'East Coast seafood dinner', startTime: '17:30', photos: [] },
        ],
      },
    ],
    publishedAt: '2026-12-24T09:00:00Z',
  },
  {
    slug: 'bandung-rainy-day-cafes',
    mode: 'DRIVE',
    title: 'Rainy-day cafes and bookstores in Bandung',
    destinations: ['Bandung'],
    provenance: 'community',
    tripState: 'planned',
    durationDays: 2,
    dates: null,
    tags: ['coffee', 'city'],
    cover: null,
    costSummary: {
      perPersonIdr: 1_250_000,
      basis: 'estimate',
      byCategory: { stay: 600_000, food: 450_000, transport: 200_000 },
    },
    days: [
      {
        number: 1,
        title: 'Books and filter coffee',
        stops: [
          { type: 'food', label: 'Cihapit market breakfast', startTime: '08:30', photos: [] },
          {
            type: 'activity',
            label: 'Independent bookshop browsing',
            startTime: '11:00',
            photos: [],
          },
          { type: 'food', label: 'Roastery filter flight', startTime: '15:00', photos: [] },
        ],
      },
      {
        number: 2,
        title: 'Up in Ciumbuleuit',
        stops: [
          { type: 'activity', label: 'Art gallery in Ciumbuleuit', startTime: '10:00', photos: [] },
          { type: 'food', label: 'Sundanese family lunch', startTime: '13:00', photos: [] },
        ],
      },
    ],
    publishedAt: '2026-12-23T11:00:00Z',
  },
];

const COMMUNITY_STORIES: Story[] = COMMUNITY.map(({ mode, days, ...story }) => ({
  ...story,
  photos: [],
  days: days.map((d) => ({
    ...d,
    stops: d.stops.map((s, i) => ({ ...s, onward: i < d.stops.length - 1 ? mode : null })),
  })),
}));

export const CURATED_STORIES: PublicStorySnapshot[] = BLUEPRINTS.map((bp, i) =>
  blueprintToStory(bp, i),
);

export const STORIES: PublicStorySnapshot[] = [...CURATED_STORIES, ...COMMUNITY_STORIES];

export function storyOutline(story: PublicStorySnapshot): string[][] {
  return story.days.map((d) => d.stops.map((s) => s.label).slice(0, 12));
}

function deterministicRemixCount(slug: string, index: number): number {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) % 997;
  return 12 + ((hash + index * 17) % 140);
}

function buildFeed(): FeedEntry[] {
  const trips: FeedEntry[] = [];
  const spotlights: FeedEntry[] = [];
  const guides: FeedEntry[] = [];

  CURATED_STORIES.forEach((s, i) => {
    const baseRemix = deterministicRemixCount(s.slug, i);
    const fullOutline = storyOutline(s);
    const base = {
      slug: s.slug,
      destinations: s.destinations,
      perPersonIdr: s.costSummary?.perPersonIdr ?? null,
      costBasis: s.costSummary?.basis ?? null,
      tags: s.tags,
      provenance: s.provenance,
      tripState: s.tripState,
      cover: s.cover,
      saved: false,
      publishedAt: s.publishedAt,
    };

    trips.push({
      ...base,
      id: `${s.slug}.trip`,
      kind: 'trip',
      title: s.title,
      durationDays: s.durationDays,
      remixCount: baseRemix,
      outline: fullOutline,
      dayNumber: null,
    });

    // The first day is mostly arrival, so longer trips are shown by the days after it.
    const spotlightDays = s.days.length >= 3 ? s.days.slice(1) : s.days;
    for (const day of spotlightDays) {
      spotlights.push({
        ...base,
        id: `${s.slug}.day${day.number}`,
        kind: 'day_spotlight',
        title: s.title,
        durationDays: 1,
        remixCount: Math.max(3, Math.floor(baseRemix * 0.45)),
        outline: [day.stops.map((st) => st.label).slice(0, 12)],
        dayNumber: day.number,
      });
    }

    guides.push({
      ...base,
      id: `${s.slug}.route_guide`,
      kind: 'route_guide',
      title: s.title,
      durationDays: s.durationDays,
      remixCount: Math.max(5, Math.floor(baseRemix * 0.6)),
      outline: fullOutline,
      dayNumber: null,
    });
  });

  const community: FeedEntry[] = COMMUNITY_STORIES.map((s, i) => ({
    id: `${s.slug}.trip`,
    kind: 'trip',
    slug: s.slug,
    title: s.title,
    destinations: s.destinations,
    durationDays: s.durationDays,
    perPersonIdr: s.costSummary?.perPersonIdr ?? null,
    costBasis: s.costSummary?.basis ?? null,
    tags: s.tags,
    provenance: s.provenance,
    tripState: s.tripState,
    cover: s.cover,
    remixCount: 4 + i * 7,
    saved: false,
    outline: storyOutline(s),
    dayNumber: null,
    publishedAt: s.publishedAt,
  }));

  // Mostly whole trips. A single day or a route breaks the rhythm, always about another place.
  const out: FeedEntry[] = [];
  const n = trips.length;
  for (let i = 0; i < n; i++) {
    out.push(trips[i]!);
    if (i % 3 === 2 && community[(i - 2) / 3]) out.push(community[(i - 2) / 3]!);
    if (i % 2 === 0) continue;
    const away = trips[(i + 5) % n]!.slug;
    const days = spotlights.filter((e) => e.slug === away);
    out.push(i % 4 === 1 ? days[(i >> 2) % days.length]! : guides.find((e) => e.slug === away)!);
  }
  return out;
}

export const FEED: FeedEntry[] = buildFeed();

export function findBlueprintByDestination(destination: string): Blueprint | null {
  const needle = destination.trim().toLowerCase();
  return (
    BLUEPRINTS.find((bp) => bp.destinations.some((d) => d.toLowerCase() === needle)) ??
    BLUEPRINTS.find((bp) => bp.destinations.some((d) => d.toLowerCase().includes(needle))) ??
    null
  );
}

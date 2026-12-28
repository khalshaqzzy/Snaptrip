import {
  BlueprintSchema,
  curatedStories,
  featuredBlueprints,
  storyCards,
  weaveFeed,
  type Blueprint,
  type FeedEntry,
  type PhotoCredits,
  type PublicStorySnapshot,
} from '@snaptrip/shared';

// Hand-written synthetic seed data and blueprint loader. Never paste captured provider responses here.

/** Searched for in production bundles to prove that no mock code ships. */
export const MOCK_SENTINEL = 'SNAPTRIP_MOCK_PROVIDER_7F3A';

const rawModules = import.meta.glob('../../../../../../content/blueprints/*.json', {
  eager: true,
  import: 'default',
});

function loadBlueprints(): { blueprints: Blueprint[]; credits: PhotoCredits } {
  let credits: PhotoCredits = {};
  const loaded = new Map<string, Blueprint>();

  for (const [path, mod] of Object.entries(rawModules)) {
    const file = path.split('/').at(-1) ?? '';
    if (file === 'credits.json') {
      if (mod && typeof mod === 'object') credits = mod as PhotoCredits;
      continue;
    }
    const parsed = BlueprintSchema.safeParse(mod);
    if (parsed.success) {
      loaded.set(parsed.data.slug, parsed.data);
    }
  }

  return { blueprints: featuredBlueprints([...loaded.values()]), credits };
}

const { blueprints: LOADED_BLUEPRINTS, credits: CREDITS } = loadBlueprints();

export const BLUEPRINTS: readonly Blueprint[] = LOADED_BLUEPRINTS;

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

export const CURATED_STORIES: PublicStorySnapshot[] = curatedStories(BLUEPRINTS, CREDITS);

export const STORIES: PublicStorySnapshot[] = [...CURATED_STORIES, ...COMMUNITY_STORIES];

function deterministicRemixCount(slug: string, index: number): number {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) % 997;
  return 12 + ((hash + index * 17) % 140);
}

function buildFeed(): FeedEntry[] {
  const cards = CURATED_STORIES.map((s, i) => {
    const remixes = deterministicRemixCount(s.slug, i);
    const all = storyCards(s, remixes);
    return {
      trip: all.trip,
      days: all.days.map((e) => ({ ...e, remixCount: Math.max(3, Math.floor(remixes * 0.45)) })),
      guide: { ...all.guide, remixCount: Math.max(5, Math.floor(remixes * 0.6)) },
    };
  });
  return weaveFeed(
    cards,
    COMMUNITY_STORIES.map((s, i) => storyCards(s, 4 + i * 7).trip),
  );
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

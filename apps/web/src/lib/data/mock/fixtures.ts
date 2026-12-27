import type { FeedEntry, LiveLeg, LivePlace, Offer, PublicStorySnapshot } from '@snaptrip/shared';

// Hand-written synthetic data. Never paste captured provider responses here.

/** Searched for in production bundles to prove that no mock code ships. */
export const MOCK_SENTINEL = 'SNAPTRIP_MOCK_PROVIDER_7F3A';

const story = (
  slug: string,
  title: string,
  destination: string,
  perPersonIdr: number,
  tags: string[],
  stops: string[][],
): PublicStorySnapshot => ({
  slug,
  title,
  destinations: [destination],
  provenance: 'curated',
  tripState: null,
  durationDays: stops.length,
  dates: null,
  tags,
  cover: null,
  costSummary: { perPersonIdr, basis: 'estimate', byCategory: {} },
  days: stops.map((labels, i) => ({
    number: i + 1,
    stops: labels.map((label, n) => ({
      type: 'activity' as const,
      label,
      startTime: `${String(9 + n * 3).padStart(2, '0')}:00`,
      photos: [],
    })),
  })),
  publishedAt: '2026-12-27T00:00:00Z',
});

export const STORIES: PublicStorySnapshot[] = [
  story(
    'bali-temples-and-coffee',
    'Temples and coffee in Bali',
    'Bali',
    3_200_000,
    ['culture', 'coffee'],
    [
      ['Morning temple walk', 'Coffee tasting'],
      ['Rice terrace walk', 'Sunset viewpoint'],
      ['Beach morning'],
    ],
  ),
  story(
    'yogyakarta-heritage-weekend',
    'Heritage weekend in Yogyakarta',
    'Yogyakarta',
    1_800_000,
    ['culture', 'food'],
    [
      ['Palace visit', 'Batik workshop'],
      ['Sunrise temple visit', 'Street food evening'],
    ],
  ),
  story(
    'singapore-by-mrt',
    'Singapore by MRT',
    'Singapore',
    6_500_000,
    ['city', 'food'],
    [['Waterfront walk', 'Hawker lunch'], ['Garden visit', 'Old town evening'], ['Museum morning']],
  ),
];

export const FEED: FeedEntry[] = STORIES.flatMap((s, i) => {
  const entry = (kind: FeedEntry['kind'], title: string, durationDays: number): FeedEntry => ({
    id: `${s.slug}.${kind}`,
    kind,
    slug: s.slug,
    title,
    destinations: s.destinations,
    durationDays,
    perPersonIdr: s.costSummary?.perPersonIdr ?? null,
    tags: s.tags,
    provenance: s.provenance,
    tripState: s.tripState,
    cover: null,
    remixCount: i,
    saved: false,
    publishedAt: s.publishedAt,
  });
  return [
    entry('trip', s.title, s.durationDays),
    entry('day_spotlight', `One day: ${s.days[0]!.stops[0]!.label}`, 1),
    entry('route_guide', `Getting around ${s.destinations[0]}`, s.durationDays),
    // Enough extra entries to need a second page.
    ...s.days.slice(1).map((d) => ({
      ...entry('day_spotlight', `One day: ${d.stops[0]!.label}`, 1),
      id: `${s.slug}.day${d.number}`,
    })),
  ];
});

export function syntheticPlace(placeId: string, index: number): LivePlace {
  return {
    displayName: `Synthetic venue ${placeId}`,
    location: { lat: -8.5 - index * 0.01, lng: 115.2 + index * 0.01 },
    openingPeriods: Array.from({ length: 7 }, (_, weekday) => ({
      weekday,
      open: 8 * 60,
      close: 21 * 60,
    })),
    rating: null,
    attribution: 'Google Maps',
  };
}

export function syntheticLeg(mode: LiveLeg['mode'], index: number): LiveLeg {
  return {
    mode,
    status: 'ok',
    durationMin: 15 + (index % 4) * 5,
    distanceM: 4000 + index * 500,
    polyline: null,
    steps: [],
    fare: null,
    betaNotice: mode === 'WALK' || mode === 'BICYCLE' || mode === 'TWO_WHEELER',
    message: null,
  };
}

export function syntheticOffer(input: {
  offerRef: string;
  amountIdr: number;
  travelers: number;
  startDate: string;
  endDate: string;
  capturedAt: string;
}): Offer {
  const { startDate, endDate, ...rest } = input;
  return {
    ...rest,
    outbound: [
      {
        from: 'CGK',
        to: 'DPS',
        departDate: startDate,
        departTime: '08:10',
        arriveDate: startDate,
        arriveTime: '11:05',
        carrier: 'Example Air',
        number: 'XA101',
      },
    ],
    inbound: [
      {
        from: 'DPS',
        to: 'CGK',
        departDate: endDate,
        departTime: '18:30',
        arriveDate: endDate,
        arriveTime: '19:20',
        carrier: 'Example Air',
        number: 'XA102',
      },
    ],
    checkedBags: 0,
    bookingUrl: 'https://example.com/flight',
    outdated: false,
  };
}

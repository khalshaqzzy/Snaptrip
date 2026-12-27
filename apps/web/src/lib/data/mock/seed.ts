import {
  applyOps,
  buildStorySnapshot,
  createTrip,
  maskConfirmationCode,
  proofConfirmOps,
  type ExtractedBooking,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { storyOutline } from './blueprints.js';
import { bytesToBase64, contentHash } from './proofs.js';
import { defaultPublication, type MockState, type TripRecord } from './state.js';

const SEED_PDF = new TextEncoder().encode('%PDF-1.7 Snaptrip seeded Bali e-ticket');

function applyChecked(
  doc: TripDocument,
  ops: TripOp[],
  ctx: {
    actor: 'user' | 'agent' | 'system';
    mutationId: string;
    now: string;
    newId: () => string;
  },
): TripDocument {
  const result = applyOps(doc, ops, { ...ctx, baseVersion: doc.version });
  if (result.status !== 'applied') {
    throw new Error(`Seed applyOps failed: ${result.status}`);
  }
  return result.doc;
}

/** Seeds 3 realistic demo trips for `userId` once: Bali (full), Yogyakarta (published), Bandung (nearly empty). */
export function seedDemoAccount(
  state: MockState,
  userId: string,
  helpers: { id: (prefix?: string) => string; now: () => string },
): void {
  if (state.seededUsers.includes(userId)) return;
  state.seededUsers.push(userId);

  const now = helpers.now();
  const newDayId = () => helpers.id('day');
  const newItemId = () => helpers.id('item');

  // --- (a) Full 4-day Bali trip (Feb 12–15, 2027, 2 adults, Rp 8.500.000) ------------------------
  const baliId = helpers.id('trip');
  let bali = createTrip({
    id: baliId,
    mutationId: helpers.id('mut'),
    newId: newDayId,
    brief: {
      title: '4 days in Bali',
      origin: 'Jakarta',
      destinations: ['Bali'],
      dates: { startDate: '2027-02-12', endDate: '2027-02-15' },
      travelers: { adults: 2, children: 0, infants: 0 },
      targetBudgetIdr: 8_500_000,
      interests: ['culture', 'coffee', 'nature'],
      timeZone: 'Asia/Makassar',
    },
    stated: ['title', 'origin', 'destinations', 'dates', 'travelers', 'targetBudgetIdr'],
  });

  const [d1, d2, d3, d4] = bali.days;

  // Agent-drafted stops & estimates
  const stayId = helpers.id('item');
  const stayBookingId = helpers.id('book');
  const marketId = helpers.id('item');
  const coffeeId = helpers.id('item');
  const dinnerId = helpers.id('item');
  const dinnerBookingId = helpers.id('book');
  const tegallalangId = helpers.id('item');
  const tegallalangBookingId = helpers.id('book');
  const tirtaId = helpers.id('item');
  const tirtaBookingId = helpers.id('book');
  const sanurBeachId = helpers.id('item');
  const sanurBrunchId = helpers.id('item');
  const brunchBookingId = helpers.id('book');
  const lastMorningId = helpers.id('item');

  bali = applyChecked(
    bali,
    [
      {
        type: 'add_item',
        itemId: stayId,
        dayId: d1!.id,
        item: {
          type: 'stay',
          label: 'Ubud Courtyard Guesthouse',
          startDate: '2027-02-12',
          endDate: '2027-02-15',
          startTime: '14:00',
          durationMin: 60,
          placeId: 'mock-bali-temples-and-coffee-ubud-stay',
        },
      },
      {
        type: 'add_item',
        itemId: marketId,
        dayId: d1!.id,
        item: {
          type: 'activity',
          label: 'Ubud market and palace walk',
          startTime: '15:30',
          durationMin: 60,
          placeId: 'mock-bali-temples-and-coffee-ubud-market',
        },
      },
      {
        type: 'add_item',
        itemId: coffeeId,
        dayId: d1!.id,
        item: {
          type: 'food',
          label: 'Single-origin coffee tasting',
          startTime: '17:00',
          durationMin: 60,
          placeId: 'mock-bali-temples-and-coffee-ubud-coffee',
        },
      },
      {
        type: 'add_item',
        itemId: dinnerId,
        dayId: d1!.id,
        item: {
          type: 'food',
          label: 'Balinese garden dinner',
          startTime: '19:00',
          durationMin: 90,
          placeId: 'mock-bali-temples-and-coffee-ubud-dinner',
        },
      },
      {
        type: 'add_item',
        itemId: tegallalangId,
        dayId: d2!.id,
        item: {
          type: 'activity',
          label: 'Tegallalang rice terrace walk',
          startTime: '08:30',
          durationMin: 120,
          placeId: 'mock-bali-temples-and-coffee-tegallalang',
        },
      },
      {
        type: 'add_item',
        itemId: tirtaId,
        dayId: d2!.id,
        item: {
          type: 'activity',
          label: 'Tirta Empul spring temple',
          startTime: '11:30',
          durationMin: 90,
          placeId: 'mock-bali-temples-and-coffee-tirta-empul',
        },
      },
      {
        type: 'add_item',
        itemId: sanurBeachId,
        dayId: d3!.id,
        item: {
          type: 'activity',
          label: 'Calm morning walk by Sanur beach',
          startTime: '08:30',
          durationMin: 90,
          placeId: 'mock-bali-temples-and-coffee-sanur-beach',
        },
      },
      {
        type: 'add_item',
        itemId: sanurBrunchId,
        dayId: d3!.id,
        item: {
          type: 'food',
          label: 'Seaside roastery brunch',
          startTime: '10:45',
          durationMin: 75,
          placeId: 'mock-bali-temples-and-coffee-sanur-brunch',
        },
      },
      {
        type: 'add_item',
        itemId: lastMorningId,
        dayId: d4!.id,
        item: {
          type: 'activity',
          label: 'Final coffee and craft shops in Ubud',
          startTime: '09:30',
          durationMin: 90,
          placeId: 'mock-bali-temples-and-coffee-ubud-market',
        },
      },
      {
        type: 'upsert_booking',
        bookingId: tegallalangBookingId,
        patch: { title: 'Rice terrace entry & guide', category: 'activity', amountIdr: 220_000 },
      },
      {
        type: 'link_booking',
        target: { kind: 'item', itemId: tegallalangId },
        bookingId: tegallalangBookingId,
      },
      {
        type: 'upsert_booking',
        bookingId: tirtaBookingId,
        patch: { title: 'Tirta Empul temple tickets', category: 'activity', amountIdr: 150_000 },
      },
      {
        type: 'link_booking',
        target: { kind: 'item', itemId: tirtaId },
        bookingId: tirtaBookingId,
      },
      {
        type: 'upsert_booking',
        bookingId: brunchBookingId,
        patch: { title: 'Sanur brunch for two', category: 'food', amountIdr: 320_000 },
      },
      {
        type: 'link_booking',
        target: { kind: 'item', itemId: sanurBrunchId },
        bookingId: brunchBookingId,
      },
    ],
    { actor: 'agent', mutationId: helpers.id('mut'), now, newId: newDayId },
  );

  // User-priced bookings: stay (booked_pay_later, user_edited) and dinner (unbooked, user_edited)
  bali = applyChecked(
    bali,
    [
      {
        type: 'upsert_booking',
        bookingId: stayBookingId,
        patch: {
          title: 'Ubud Courtyard Guesthouse (3 nights)',
          category: 'stay',
          paymentStatus: 'booked_pay_later',
          amountIdr: 2_400_000,
        },
      },
      {
        type: 'link_booking',
        target: { kind: 'item', itemId: stayId },
        bookingId: stayBookingId,
      },
      {
        type: 'upsert_booking',
        bookingId: dinnerBookingId,
        patch: {
          title: 'Balinese garden dinner',
          category: 'food',
          paymentStatus: 'unbooked',
          amountIdr: 450_000,
        },
      },
      {
        type: 'link_booking',
        target: { kind: 'item', itemId: dinnerId },
        bookingId: dinnerBookingId,
      },
    ],
    { actor: 'user', mutationId: helpers.id('mut'), now, newId: newDayId },
  );

  // Confirmed paid round-trip flight proof (CGK <-> DPS)
  const proofId = helpers.id('proof');
  const flightExtraction: ExtractedBooking = {
    category: 'flight',
    provider: 'Nusa Air',
    confirmationMasked: maskConfirmationCode('NA7K92'),
    total: 3_360_000,
    currency: 'IDR',
    paymentStatus: 'paid',
    passengers: 2,
    segments: [
      {
        from: 'CGK',
        to: 'DPS',
        departDate: '2027-02-12',
        departTime: '07:50',
        arriveDate: '2027-02-12',
        arriveTime: '10:45',
        carrier: 'Nusa Air',
        number: 'NA104',
        sourcePage: 1,
      },
      {
        from: 'DPS',
        to: 'CGK',
        departDate: '2027-02-15',
        departTime: '18:10',
        arriveDate: '2027-02-15',
        arriveTime: '19:00',
        carrier: 'Nusa Air',
        number: 'NA114',
        sourcePage: 2,
      },
    ],
    stay: null,
    confidence: 0.98,
    lowConfidenceFields: [],
  };

  const confirmOps = proofConfirmOps(bali, flightExtraction, {
    paymentStatus: 'paid',
    itemIds: null,
    amountIdr: null,
    documentId: proofId,
    newId: newItemId,
  });
  bali = applyChecked(bali, confirmOps, {
    actor: 'user',
    mutationId: helpers.id('mut'),
    now,
    newId: newDayId,
  });

  state.proofs[proofId] = {
    id: proofId,
    tripId: bali.id,
    fileName: 'nusa-air-bali-eticket.pdf',
    status: 'confirmed',
    failure: null,
    extraction: { bookings: [flightExtraction] },
    matches: [[]],
    duplicateOf: null,
    contentHash: contentHash(SEED_PDF),
  };
  state.proofFiles[proofId] = {
    mimeType: 'application/pdf',
    base64: bytesToBase64(SEED_PDF),
  };

  state.trips[bali.id] = {
    ownerId: userId,
    doc: bali,
    log: [],
    updatedAt: now,
    publishedSlug: null,
    publication: defaultPublication(),
    remix: null,
  };

  // --- (b) Shorter Yogyakarta trip that is published ---------------------------------------------
  const jogjaId = helpers.id('trip');
  let jogja = createTrip({
    id: jogjaId,
    mutationId: helpers.id('mut'),
    newId: newDayId,
    brief: {
      title: 'Yogyakarta heritage weekend',
      origin: 'Jakarta',
      destinations: ['Yogyakarta'],
      dates: { startDate: '2027-01-16', endDate: '2027-01-17' },
      travelers: { adults: 2, children: 0, infants: 0 },
      targetBudgetIdr: 3_500_000,
      interests: ['culture', 'food'],
      timeZone: 'Asia/Jakarta',
    },
    stated: ['title', 'origin', 'destinations', 'dates', 'travelers', 'targetBudgetIdr'],
  });

  const [jd1, jd2] = jogja.days;
  const kratonId = helpers.id('item');
  const tamanId = helpers.id('item');
  const gudegId = helpers.id('item');
  const prambananId = helpers.id('item');
  const cafeId = helpers.id('item');
  const jogjaStayBookingId = helpers.id('book');
  const jogjaStayId = helpers.id('item');

  jogja = applyChecked(
    jogja,
    [
      {
        type: 'add_item',
        itemId: jogjaStayId,
        dayId: jd1!.id,
        item: {
          type: 'stay',
          label: 'Prawirotaman Courtyard Homestay',
          startDate: '2027-01-16',
          endDate: '2027-01-17',
          startTime: '14:00',
          durationMin: 45,
        },
      },
      {
        type: 'add_item',
        itemId: kratonId,
        dayId: jd1!.id,
        item: {
          type: 'activity',
          label: 'Royal palace courtyard visit',
          startTime: '09:30',
          durationMin: 90,
          placeId: 'mock-yogyakarta-heritage-weekend-kraton',
        },
      },
      {
        type: 'add_item',
        itemId: tamanId,
        dayId: jd1!.id,
        item: {
          type: 'activity',
          label: 'Water castle lanes and batik studios',
          startTime: '11:30',
          durationMin: 90,
          placeId: 'mock-yogyakarta-heritage-weekend-taman-sari',
        },
      },
      {
        type: 'add_item',
        itemId: gudegId,
        dayId: jd1!.id,
        item: {
          type: 'food',
          label: 'Traditional gudeg evening meal',
          startTime: '18:00',
          durationMin: 75,
          placeId: 'mock-yogyakarta-heritage-weekend-gudeg-dinner',
        },
      },
      {
        type: 'add_item',
        itemId: prambananId,
        dayId: jd2!.id,
        item: {
          type: 'activity',
          label: 'Morning Prambanan temple complex',
          startTime: '08:30',
          durationMin: 150,
          placeId: 'mock-yogyakarta-heritage-weekend-prambanan',
        },
      },
      {
        type: 'add_item',
        itemId: cafeId,
        dayId: jd2!.id,
        item: {
          type: 'food',
          label: 'Prawirotaman coffee and lunch',
          startTime: '12:30',
          durationMin: 90,
          placeId: 'mock-yogyakarta-heritage-weekend-prawirotaman-cafe',
        },
      },
      {
        type: 'upsert_booking',
        bookingId: jogjaStayBookingId,
        patch: {
          title: 'Prawirotaman Courtyard Homestay (1 night)',
          category: 'stay',
          paymentStatus: 'paid',
          amountIdr: 650_000,
        },
      },
      {
        type: 'link_booking',
        target: { kind: 'item', itemId: jogjaStayId },
        bookingId: jogjaStayBookingId,
      },
      ...(
        [
          [kratonId, 'Palace tickets', 'activity', 30_000],
          [tamanId, 'Water castle tickets', 'activity', 30_000],
          [gudegId, 'Gudeg for two', 'food', 120_000],
          [prambananId, 'Prambanan tickets', 'activity', 100_000],
          [cafeId, 'Lunch and coffee', 'food', 180_000],
        ] as const
      ).flatMap(([itemId, title, category, amountIdr]): TripOp[] => {
        const bookingId = helpers.id('book');
        return [
          { type: 'upsert_booking', bookingId, patch: { title, category, amountIdr } },
          { type: 'link_booking', target: { kind: 'item', itemId }, bookingId },
        ];
      }),
    ],
    { actor: 'user', mutationId: helpers.id('mut'), now, newId: newDayId },
  );

  const jogjaSlug = `yogyakarta-heritage-weekend-${helpers.id('pub').replace(/[^a-z0-9]/g, '')}`;
  const jogjaStory = buildStorySnapshot(jogja, {
    slug: jogjaSlug,
    title: 'Yogyakarta heritage weekend',
    tripState: 'planned',
    includeCosts: true,
    includeDates: true,
    publishedAt: now,
  });

  state.stories[jogjaSlug] = { story: jogjaStory, ownerId: userId, gone: false };
  state.communityFeed.unshift({
    id: `${jogjaSlug}.trip`,
    kind: 'trip',
    slug: jogjaSlug,
    title: jogjaStory.title,
    destinations: jogjaStory.destinations,
    durationDays: jogjaStory.durationDays,
    perPersonIdr: jogjaStory.costSummary?.perPersonIdr ?? null,
    costBasis: jogjaStory.costSummary?.basis ?? null,
    tags: jogjaStory.tags,
    provenance: jogjaStory.provenance,
    tripState: jogjaStory.tripState,
    cover: jogjaStory.cover,
    remixCount: 2,
    saved: false,
    outline: storyOutline(jogjaStory),
    dayNumber: null,
    publishedAt: jogjaStory.publishedAt,
  });

  const jogjaUpdatedAt = new Date(Date.parse(now) - 60_000).toISOString();
  const jogjaRecord: TripRecord = {
    ownerId: userId,
    doc: jogja,
    log: [],
    updatedAt: jogjaUpdatedAt,
    publishedSlug: jogjaSlug,
    publication: {
      state: 'published_public',
      slug: jogjaSlug,
      reason: null,
      photoId: null,
      dueAt: null,
      pendingInput: null,
    },
    remix: null,
  };
  state.trips[jogja.id] = jogjaRecord;

  // --- (c) Almost empty trip ---------------------------------------------------------------------
  const draftId = helpers.id('trip');
  const draft = createTrip({
    id: draftId,
    mutationId: helpers.id('mut'),
    newId: newDayId,
    brief: {
      title: 'Bandung weekend idea',
      destinations: ['Bandung'],
      timeZone: 'Asia/Jakarta',
    },
    stated: ['title', 'destinations'],
  });
  const draftUpdatedAt = new Date(Date.parse(now) - 120_000).toISOString();
  state.trips[draft.id] = {
    ownerId: userId,
    doc: draft,
    log: [],
    updatedAt: draftUpdatedAt,
    publishedSlug: null,
    publication: defaultPublication(),
    remix: null,
  };
}

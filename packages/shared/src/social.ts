import { z } from 'zod';
import {
  IdSchema,
  IdrSchema,
  IsoDateSchema,
  IsoInstantSchema,
  ModePreferenceSchema,
  TravelModeSchema,
  LocalTimeSchema,
} from './common.js';
import {
  BookingCategorySchema,
  BriefValueSchemas,
  CurrencySchema,
  FlightSegmentSchema,
  ItemTypeSchema,
  TravelersSchema,
} from './trip.js';

export const SlugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(120);
const ProvenanceLabel = z.enum(['curated', 'community']);
const Label = z.string().min(1).max(200);

export const StoryPhotoSchema = z.strictObject({
  url: z.string().regex(/^\/uploads\/(seed|stories)\/[A-Za-z0-9/_.-]+\.webp$/),
  caption: z.string().max(300),
  credit: z.string().max(200).nullable(),
  aiIllustration: z.boolean(),
});

/** `partial` means that many stops have no price, so the real cost is higher. */
export const CostBasisSchema = z.enum(['estimate', 'actual', 'partial']);

/**
 * Everything a public story may contain. Snapshots are built field by field from this list, never
 * by removing private fields from a trip.
 */
export const CostSummarySchema = z.strictObject({
  perPersonIdr: IdrSchema,
  basis: CostBasisSchema,
  /** Per person, like the total. */
  byCategory: z.partialRecord(BookingCategorySchema, IdrSchema),
});
export type CostSummary = z.infer<typeof CostSummarySchema>;

export const PublicStorySnapshotSchema = z.strictObject({
  slug: SlugSchema,
  title: Label,
  destinations: z.array(Label).min(1),
  provenance: ProvenanceLabel,
  tripState: z.enum(['planned', 'traveled']).nullable(),
  durationDays: z.int().min(1),
  dates: z.strictObject({ startDate: IsoDateSchema, endDate: IsoDateSchema }).nullable(),
  tags: z.array(Label),
  cover: StoryPhotoSchema.nullable(),
  /** Photos of the trip as a whole, apart from the cover. */
  photos: z.array(StoryPhotoSchema),
  costSummary: CostSummarySchema.nullable(),
  days: z.array(
    z.strictObject({
      number: z.int().min(1),
      title: Label.nullable(),
      /** In the order they happen; stops without a time come last. */
      stops: z.array(
        z.strictObject({
          type: ItemTypeSchema.exclude(['note']),
          label: Label,
          startTime: z.string().nullable(),
          /** How long the traveler planned to be there. Stories of before this was kept have none. */
          durationMin: z.int().min(0).nullable().optional(),
          photos: z.array(StoryPhotoSchema),
          /** Planned way to the next stop. Never a duration, which would be Google's. */
          onward: TravelModeSchema.nullable(),
        }),
      ),
    }),
  ),
  publishedAt: IsoInstantSchema,
});
export type PublicStorySnapshot = z.infer<typeof PublicStorySnapshotSchema>;

export const FeedEntrySchema = z.strictObject({
  id: IdSchema,
  kind: z.enum(['trip', 'day_spotlight', 'route_guide']),
  slug: SlugSchema,
  /** Title of the whole trip, also for a single day or a route of it. */
  title: Label,
  destinations: z.array(Label).min(1),
  durationDays: z.int().min(1),
  perPersonIdr: IdrSchema.nullable(),
  costBasis: CostBasisSchema.nullable(),
  tags: z.array(Label),
  provenance: ProvenanceLabel,
  tripState: z.enum(['planned', 'traveled']).nullable(),
  cover: StoryPhotoSchema.nullable(),
  remixCount: z.int().min(0),
  saved: z.boolean(),
  /** Stop labels per day, so a card can show the shape of the trip. */
  outline: z.array(z.array(Label).max(12)).min(1).max(60),
  /** Day of the story that a day spotlight is about. */
  dayNumber: z.int().min(1).nullable(),
  publishedAt: IsoInstantSchema,
});
export type FeedEntry = z.infer<typeof FeedEntrySchema>;

export const FeedFiltersSchema = z.strictObject({
  destination: z.string().max(100).optional(),
  duration: z.enum(['1-2', '3-4', '5-7', '8+']).optional(),
  budget: z.enum(['lt3', '3-7', '7-15', 'gt15']).optional(),
  tag: z.string().max(50).optional(),
  sort: z.enum(['featured', 'recent', 'budget', 'remixed']).default('featured'),
});
export type FeedFilters = z.infer<typeof FeedFiltersSchema>;

/** The longest trip that can be set up in one go. */
export const MAX_SETUP_DAYS = 14;

export const RemixSetupSchema = z.strictObject({
  origin: Label,
  startDate: IsoDateSchema,
  travelers: TravelersSchema,
  targetBudgetIdr: IdrSchema.nullable(),
  transportPreference: ModePreferenceSchema,
  note: z.string().max(1000),
});

/** What a traveler chose before planning starts. Null and empty mean "you decide". */
export const TripSetupSchema = z.strictObject({
  destination: Label,
  days: z.int().min(1).max(MAX_SETUP_DAYS),
  startDate: IsoDateSchema.nullable(),
  travelers: TravelersSchema,
  origin: Label.nullable(),
  targetBudgetIdr: IdrSchema.nullable(),
  interests: BriefValueSchemas.interests,
  pace: BriefValueSchemas.pace.nullable(),
  transportPreference: ModePreferenceSchema,
  note: z.string().max(1000),
});
export type TripSetup = z.infer<typeof TripSetupSchema>;

export const IntentActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('plan_prompt'),
    prompt: z.string().min(1).max(4000),
    /** Set when the trip was filled in field by field. The prompt then says the same in words. */
    setup: TripSetupSchema.nullable(),
  }),
  z.strictObject({ kind: z.literal('save'), slug: SlugSchema }),
  z.strictObject({ kind: z.literal('remix'), slug: SlugSchema, setup: RemixSetupSchema }),
]);
export const PendingIntentSchema = z.strictObject({
  intentId: IdSchema,
  action: IntentActionSchema,
  status: z.enum(['created', 'claimed_and_consumed', 'expired']),
  resultTripId: IdSchema.nullable(),
  expiresAt: IsoInstantSchema,
});
export type PendingIntent = z.infer<typeof PendingIntentSchema>;

/** A photo waiting to be published. Only its owner can load `previewUrl`. */
export const DraftPhotoSchema = z.strictObject({
  id: IdSchema,
  tripId: IdSchema,
  fileName: z.string().max(255),
  previewUrl: z.string(),
  /** Stop the photo belongs to; null shows it with the trip as a whole. */
  itemId: IdSchema.nullable(),
  caption: z.string().max(300),
  isCover: z.boolean(),
  /** True when the original file carried location or camera data, which is removed on publish. */
  hadMetadata: z.boolean(),
});
export type DraftPhoto = z.infer<typeof DraftPhotoSchema>;

export const PublicationSchema = z.strictObject({
  state: z.enum([
    'private',
    'checking',
    'published_public',
    'rejected',
    'unpublished',
    'hidden_by_operator',
  ]),
  slug: SlugSchema.nullable(),
  /** Why the safety check refused the story, in traveler wording. */
  reason: z.string().nullable(),
  /** What the reason is about. Null when the check did not come to an end. */
  about: z.enum(['title', 'stop', 'photo', 'other']).nullable(),
  /** The draft photo the reason is about, if there is one. */
  photoId: IdSchema.nullable(),
});
export type Publication = z.infer<typeof PublicationSchema>;

/** An estimated range written by the assistant's model; never a live price. */
export const StayOptionSchema = z.strictObject({
  id: IdSchema,
  label: Label,
  area: Label,
  /** Where it is, so its rides can be checked. Null when only the area is known. */
  placeId: z.string().nullable(),
  summary: z.string().max(300),
  nightlyMinIdr: IdrSchema,
  nightlyMaxIdr: IdrSchema,
});
export type StayOption = z.infer<typeof StayOptionSchema>;

/** Strict output of the zero-tool extraction call. Identity and card numbers have no field here. */
export const ExtractedBookingSchema = z.strictObject({
  category: BookingCategorySchema,
  provider: z.string().max(200),
  /** Already masked by the server before it reaches a client. */
  confirmationMasked: z
    .string()
    .regex(/^[A-Z0-9]{0,2}•{4}$/)
    .nullable(),
  total: z.number().min(0).nullable(),
  currency: CurrencySchema.nullable(),
  paymentStatus: z.enum(['paid', 'booked_pay_later', 'unpaid', 'unknown']),
  passengers: z.int().min(1).nullable(),
  segments: z.array(FlightSegmentSchema.extend({ sourcePage: z.int().min(1) })),
  stay: z
    .strictObject({
      checkIn: IsoDateSchema,
      checkOut: IsoDateSchema,
      /** The hour from which the room is ready, when the file says so. */
      checkInTime: LocalTimeSchema.nullable().optional(),
      sourcePage: z.int().min(1),
    })
    .nullable(),
  /** A train, bus or ferry, by the names of its stations. */
  ride: z
    .strictObject({
      from: z.string().min(1).max(80),
      to: z.string().min(1).max(80),
      departDate: IsoDateSchema,
      departTime: LocalTimeSchema,
      arriveDate: IsoDateSchema.nullable(),
      arriveTime: LocalTimeSchema.nullable(),
      sourcePage: z.int().min(1),
    })
    .nullable()
    .optional(),
  confidence: z.number().min(0).max(1),
  lowConfidenceFields: z.array(z.string()),
});
export const ExtractedBookingsPayloadSchema = z.strictObject({
  bookings: z.array(ExtractedBookingSchema).max(10),
});
export type ExtractedBookingsPayload = z.infer<typeof ExtractedBookingsPayloadSchema>;

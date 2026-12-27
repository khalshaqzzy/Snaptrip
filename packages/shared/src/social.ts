import { z } from 'zod';
import {
  IdSchema,
  IdrSchema,
  IsoDateSchema,
  IsoInstantSchema,
  ModePreferenceSchema,
} from './common.js';
import {
  BookingCategorySchema,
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

/**
 * Everything a public story may contain. Snapshots are built field by field from this list, never
 * by removing private fields from a trip.
 */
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
  costSummary: z
    .strictObject({
      perPersonIdr: IdrSchema,
      basis: z.enum(['estimate', 'actual']),
      byCategory: z.partialRecord(BookingCategorySchema, IdrSchema),
    })
    .nullable(),
  days: z.array(
    z.strictObject({
      number: z.int().min(1),
      stops: z.array(
        z.strictObject({
          type: ItemTypeSchema.exclude(['note']),
          label: Label,
          startTime: z.string().nullable(),
          photos: z.array(StoryPhotoSchema),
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
  title: Label,
  destinations: z.array(Label).min(1),
  durationDays: z.int().min(1),
  perPersonIdr: IdrSchema.nullable(),
  tags: z.array(Label),
  provenance: ProvenanceLabel,
  tripState: z.enum(['planned', 'traveled']).nullable(),
  cover: StoryPhotoSchema.nullable(),
  remixCount: z.int().min(0),
  saved: z.boolean(),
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

export const RemixSetupSchema = z.strictObject({
  origin: Label,
  startDate: IsoDateSchema,
  travelers: TravelersSchema,
  targetBudgetIdr: IdrSchema.nullable(),
  transportPreference: ModePreferenceSchema,
  note: z.string().max(1000),
});

export const IntentActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('plan_prompt'), prompt: z.string().min(1).max(4000) }),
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
    .strictObject({ checkIn: IsoDateSchema, checkOut: IsoDateSchema, sourcePage: z.int().min(1) })
    .nullable(),
  confidence: z.number().min(0).max(1),
  lowConfidenceFields: z.array(z.string()),
});
export const ExtractedBookingsPayloadSchema = z.strictObject({
  bookings: z.array(ExtractedBookingSchema).max(10),
});
export type ExtractedBookingsPayload = z.infer<typeof ExtractedBookingsPayloadSchema>;

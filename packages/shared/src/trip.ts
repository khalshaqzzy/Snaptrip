import { z } from 'zod';
import {
  IdSchema,
  IdrSchema,
  IsoDateSchema,
  IsoInstantSchema,
  LocalTimeSchema,
  ModePreferenceSchema,
  StampSchema,
  TimeZoneSchema,
  TravelModeSchema,
} from './common.js';

// Every persisted schema is strict, so Google-derived fields cannot be stored by accident.

const LabelSchema = z.string().trim().min(1).max(200);
const NotesSchema = z.string().max(4000);

export const ItemTypeSchema = z.enum(['flight', 'stay', 'activity', 'food', 'transfer', 'note']);
export type ItemType = z.infer<typeof ItemTypeSchema>;

export const FlexibilitySchema = z.enum(['preferred', 'flexible']);

export const FlightInfoSchema = z.strictObject({
  from: z.string().regex(/^[A-Z]{3}$/),
  to: z.string().regex(/^[A-Z]{3}$/),
  number: z.string().max(12).nullable(),
  international: z.boolean(),
});

const ItemFields = {
  // text
  type: ItemTypeSchema,
  label: LabelSchema,
  notes: NotesSchema,
  placeId: z.string().min(1).max(300).nullable(),
  flight: FlightInfoSchema.nullable(),
  // time
  startDate: IsoDateSchema.nullable(),
  startTime: LocalTimeSchema.nullable(),
  startZone: TimeZoneSchema,
  endDate: IsoDateSchema.nullable(),
  endTime: LocalTimeSchema.nullable(),
  endZone: TimeZoneSchema,
  /** Planned length for an item that has no end time yet. */
  durationMin: z
    .int()
    .min(0)
    .max(60 * 24 * 60)
    .nullable(),
  flexibility: FlexibilitySchema,
  locked: z.boolean(),
  // position
  dayId: IdSchema.nullable(),
  order: z.string().min(1).max(200),
  // money
  bookingId: IdSchema.nullable(),
};

export const ItemSchema = z.strictObject({
  id: IdSchema,
  ...ItemFields,
  stamps: z.strictObject({
    money: StampSchema,
    time: StampSchema,
    position: StampSchema,
    text: StampSchema,
  }),
});
export type Item = z.infer<typeof ItemSchema>;

export const PriceSourceSchema = z.enum([
  'ai_estimate',
  'kiwi_quote',
  'user_edited',
  'proof_extracted',
]);
export type PriceSource = z.infer<typeof PriceSourceSchema>;
export const PaymentStatusSchema = z.enum(['unbooked', 'booked_pay_later', 'paid']);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;
export const BookingCategorySchema = z.enum([
  'flight',
  'stay',
  'activity',
  'food',
  'transport',
  'other',
]);

/** At most the first two characters of a confirmation code may be visible. */
export const MaskedCodeSchema = z.string().regex(/^[A-Z0-9]{0,2}•{4}$/);
export function maskConfirmationCode(code: string): string {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return `${clean.length > 4 ? clean.slice(0, 2) : ''}••••`;
}

export const CurrencySchema = z.string().regex(/^[A-Z]{3}$/);

export const BookingSchema = z.strictObject({
  id: IdSchema,
  // text
  title: LabelSchema,
  category: BookingCategorySchema,
  confirmationMasked: MaskedCodeSchema.nullable(),
  documentId: IdSchema.nullable(),
  // money
  amountIdr: IdrSchema.nullable(),
  originalAmount: z.number().min(0).nullable(),
  originalCurrency: CurrencySchema.nullable(),
  priceSource: PriceSourceSchema,
  paymentStatus: PaymentStatusSchema,
  offerRef: IdSchema.nullable(),
  capturedAt: IsoInstantSchema.nullable(),
  /** Rooms of a stay, when they are not what the whole group needs. */
  rooms: z.int().min(1).max(20).optional(),
  /** Of an estimate: whether it grows with the people. Unknown when nobody said it. */
  per: z.enum(['person', 'group']).optional(),
  stamps: z.strictObject({ money: StampSchema, text: StampSchema }),
});
export type Booking = z.infer<typeof BookingSchema>;

/** Stored only when a leg carries a choice; every other leg is derived from the schedule. */
export const TransitLegSchema = z.strictObject({
  id: IdSchema,
  // position
  fromItemId: IdSchema,
  toItemId: IdSchema,
  // time
  mode: TravelModeSchema,
  manual: z.boolean(),
  bufferMin: z.int().min(0).max(1440),
  customDurationMin: z.int().min(1).max(4320).nullable(),
  // text
  notes: NotesSchema,
  // money
  bookingId: IdSchema.nullable(),
  stamps: z.strictObject({
    money: StampSchema,
    time: StampSchema,
    position: StampSchema,
    text: StampSchema,
  }),
});
export type TransitLeg = z.infer<typeof TransitLegSchema>;

export const FlightSegmentSchema = z.strictObject({
  from: z.string().regex(/^[A-Z]{3}$/),
  to: z.string().regex(/^[A-Z]{3}$/),
  departDate: IsoDateSchema,
  departTime: LocalTimeSchema,
  arriveDate: IsoDateSchema,
  arriveTime: LocalTimeSchema,
  carrier: z.string().max(80),
  number: z.string().max(12),
});

export const OfferSchema = z.strictObject({
  offerRef: IdSchema,
  /** Whole-party integer fare for the queried party. */
  amountIdr: IdrSchema,
  travelers: z.int().min(1),
  outbound: z.array(FlightSegmentSchema).min(1),
  inbound: z.array(FlightSegmentSchema),
  checkedBags: z.int().min(0),
  bookingUrl: z.url({ protocol: /^https$/ }),
  capturedAt: IsoInstantSchema,
  /** Set when origin, dates or travelers change after the search. */
  outdated: z.boolean(),
});
export type Offer = z.infer<typeof OfferSchema>;

export type Travelers = z.infer<typeof TravelersSchema>;
export const TravelersSchema = z.strictObject({
  adults: z.int().min(1).max(9),
  children: z.int().min(0).max(8),
  infants: z.int().min(0).max(4),
  /** People of this group who are not there on every day. Days are counted from 1. */
  partly: z
    .array(
      z.strictObject({
        people: z.int().min(1).max(8),
        fromDay: z.int().min(1).max(60),
        toDay: z.int().min(1).max(60).nullable(),
      }),
    )
    .max(4)
    .optional(),
});
export const DateRangeSchema = z
  .strictObject({ startDate: IsoDateSchema, endDate: IsoDateSchema })
  .refine((r) => r.startDate <= r.endDate, 'endDate must not precede startDate')
  .refine(
    (r) => Date.parse(r.endDate) - Date.parse(r.startDate) < 60 * 864e5,
    'A trip can span at most 60 days',
  );
export type DateRange = z.infer<typeof DateRangeSchema>;

export const BriefValueSchemas = {
  title: LabelSchema,
  origin: LabelSchema.nullable(),
  destinations: z.array(LabelSchema).max(12),
  dates: DateRangeSchema.nullable(),
  travelers: TravelersSchema,
  targetBudgetIdr: IdrSchema.nullable(),
  interests: z.array(LabelSchema).max(20),
  pace: z.enum(['relaxed', 'balanced', 'packed']),
  transportPreference: ModePreferenceSchema,
  timeZone: TimeZoneSchema,
} as const;

export const ProvenanceSchema = z.enum(['stated', 'assumed']);
const briefField = <T extends z.ZodType>(value: T) =>
  z.strictObject({ value, provenance: ProvenanceSchema, stamp: StampSchema });

export const BriefSchema = z.strictObject({
  title: briefField(BriefValueSchemas.title),
  origin: briefField(BriefValueSchemas.origin),
  destinations: briefField(BriefValueSchemas.destinations),
  dates: briefField(BriefValueSchemas.dates),
  travelers: briefField(BriefValueSchemas.travelers),
  targetBudgetIdr: briefField(BriefValueSchemas.targetBudgetIdr),
  interests: briefField(BriefValueSchemas.interests),
  pace: briefField(BriefValueSchemas.pace),
  transportPreference: briefField(BriefValueSchemas.transportPreference),
  timeZone: briefField(BriefValueSchemas.timeZone),
});
export type Brief = z.infer<typeof BriefSchema>;
export type BriefKey = keyof Brief;
export type BriefValues = { [K in BriefKey]: Brief[K]['value'] };

export const DaySchema = z.strictObject({
  id: IdSchema,
  date: IsoDateSchema,
  transportMode: ModePreferenceSchema.nullable(),
  stamps: z.strictObject({ time: StampSchema, position: StampSchema }),
});
export type Day = z.infer<typeof DaySchema>;

/** Kept so a user edit can bring back something the agent removed. */
export const TombstoneSchema = z.discriminatedUnion('entity', [
  z.strictObject({ entity: z.literal('item'), value: ItemSchema, stamp: StampSchema }),
  z.strictObject({ entity: z.literal('booking'), value: BookingSchema, stamp: StampSchema }),
]);
export type Tombstone = z.infer<typeof TombstoneSchema>;

export const TripDocumentSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: IdSchema,
  version: z.int().min(0),
  brief: BriefSchema,
  days: z.array(DaySchema).max(60),
  items: z.record(IdSchema, ItemSchema),
  legs: z.record(IdSchema, TransitLegSchema),
  bookings: z.record(IdSchema, BookingSchema),
  offers: z.record(IdSchema, OfferSchema),
  tombstones: z.record(IdSchema, TombstoneSchema),
  /** Most recent applied mutation ids, oldest first. */
  recentMutationIds: z.array(IdSchema).max(50),
});
export type TripDocument = z.infer<typeof TripDocumentSchema>;

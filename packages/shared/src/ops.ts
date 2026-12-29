import { z } from 'zod';
import {
  FieldGroupSchema,
  IdSchema,
  IsoDateSchema,
  IsoInstantSchema,
  StampSchema,
} from './common.js';
import {
  BookingSchema,
  BriefValueSchemas,
  DaySchema,
  ItemSchema,
  OfferSchema,
  ProvenanceSchema,
  TransitLegSchema,
} from './trip.js';

const I = ItemSchema.shape;
const B = BookingSchema.shape;
const L = TransitLegSchema.shape;

const itemText = {
  type: I.type,
  label: I.label,
  notes: I.notes,
  placeId: I.placeId,
  flight: I.flight,
};
const itemTime = {
  startDate: I.startDate,
  startTime: I.startTime,
  startZone: I.startZone,
  endDate: I.endDate,
  endTime: I.endTime,
  endZone: I.endZone,
  durationMin: I.durationMin,
  flexibility: I.flexibility,
};
/**
 * Target place in a day. `afterItemId: null` means first. Omitted, a new item goes where its time puts
 * it, and one that moves or has no time goes last.
 */
const position = { dayId: IdSchema.nullable(), afterItemId: IdSchema.nullable().optional() };

const briefPatch = <T extends z.ZodType>(value: T) =>
  z.strictObject({ value, provenance: ProvenanceSchema.optional() }).optional();

export const TripOpSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('add_item'),
    itemId: IdSchema,
    item: z
      .strictObject({ ...itemText, ...itemTime })
      .partial()
      .required({ type: true, label: true }),
    ...position,
  }),
  z.strictObject({
    type: z.literal('update_item'),
    itemId: IdSchema,
    patch: z.strictObject({ ...itemText, ...itemTime }).partial(),
  }),
  z.strictObject({ type: z.literal('move_item'), itemId: IdSchema, ...position }),
  z.strictObject({ type: z.literal('remove_item'), itemId: IdSchema }),
  z.strictObject({ type: z.literal('set_lock'), itemId: IdSchema, locked: z.boolean() }),
  z.strictObject({
    type: z.literal('upsert_booking'),
    bookingId: IdSchema,
    patch: z
      .strictObject({
        title: B.title,
        category: B.category,
        confirmationMasked: B.confirmationMasked,
        documentId: B.documentId,
        amountIdr: B.amountIdr,
        originalAmount: B.originalAmount,
        originalCurrency: B.originalCurrency,
        paymentStatus: B.paymentStatus,
        rooms: B.rooms,
        per: B.per,
      })
      .partial(),
    /** The amount is an estimate the traveler picked, not a price they know. */
    estimated: z.literal(true).optional(),
    /** Copies fare and capture time from a stored offer; never from the caller. */
    offerRef: IdSchema.optional(),
    /** Set only by the authenticated proof confirmation endpoint. */
    fromProof: z.literal(true).optional(),
  }),
  z.strictObject({
    type: z.literal('link_booking'),
    target: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('item'), itemId: IdSchema }),
      z.strictObject({ kind: z.literal('leg'), fromItemId: IdSchema, toItemId: IdSchema }),
    ]),
    bookingId: IdSchema.nullable(),
  }),
  z.strictObject({
    type: z.literal('set_mode'),
    target: z.discriminatedUnion('scope', [
      z.strictObject({
        scope: z.literal('day'),
        dayId: IdSchema,
        mode: DaySchema.shape.transportMode,
      }),
      z.strictObject({
        scope: z.literal('leg'),
        fromItemId: IdSchema,
        toItemId: IdSchema,
        /** null removes the override. */
        mode: L.mode.nullable(),
        bufferMin: L.bufferMin.optional(),
        customDurationMin: L.customDurationMin.optional(),
        notes: L.notes.optional(),
      }),
    ]),
  }),
  z.strictObject({
    type: z.literal('set_meta'),
    patch: z.strictObject({
      title: briefPatch(BriefValueSchemas.title),
      origin: briefPatch(BriefValueSchemas.origin),
      destinations: briefPatch(BriefValueSchemas.destinations),
      dates: briefPatch(BriefValueSchemas.dates),
      travelers: briefPatch(BriefValueSchemas.travelers),
      targetBudgetIdr: briefPatch(BriefValueSchemas.targetBudgetIdr),
      interests: briefPatch(BriefValueSchemas.interests),
      pace: briefPatch(BriefValueSchemas.pace),
      transportPreference: briefPatch(BriefValueSchemas.transportPreference),
      timeZone: briefPatch(BriefValueSchemas.timeZone),
    }),
    /**
     * Ids for the days that new dates make, by date, so that later operations of the same edit can
     * put stops on them. Days without one get a new id.
     */
    dayIds: z.record(IsoDateSchema, IdSchema).optional(),
  }),
  /** Server-only: stores results of a flight search. */
  z.strictObject({ type: z.literal('put_offers'), offers: z.array(OfferSchema).max(5) }),
]);
export type TripOp = z.infer<typeof TripOpSchema>;
export type OpOf<T extends TripOp['type']> = Extract<TripOp, { type: T }>;

export const EntityKindSchema = z.enum(['item', 'booking', 'leg', 'day', 'brief']);
export type EntityKind = z.infer<typeof EntityKindSchema>;

export const TargetSchema = z.strictObject({
  entity: EntityKindSchema,
  id: IdSchema,
  group: FieldGroupSchema,
});
export type Target = z.infer<typeof TargetSchema>;

/** One entry of the durable op log; enough to reverse the write later. */
export const ChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('created'),
    entity: EntityKindSchema,
    id: IdSchema,
    after: z.unknown(),
  }),
  z.strictObject({
    kind: z.literal('removed'),
    entity: EntityKindSchema,
    id: IdSchema,
    before: z.unknown(),
  }),
  z.strictObject({
    kind: z.literal('updated'),
    entity: EntityKindSchema,
    id: IdSchema,
    group: FieldGroupSchema,
    before: z.record(z.string(), z.unknown()),
    after: z.record(z.string(), z.unknown()),
    beforeStamp: StampSchema,
  }),
]);
export type Change = z.infer<typeof ChangeSchema>;

export const ApprovalReasonSchema = z.enum([
  'PROTECTED_ITEM',
  'USER_PRICE',
  'MAJOR_REPLACEMENT',
  'STATED_TRIP_CHANGE',
]);
export type ApprovalReason = z.infer<typeof ApprovalReasonSchema>;

export const ApprovalStatusSchema = z.enum(['pending', 'approved', 'rejected', 'expired', 'stale']);
export const ApprovalSchema = z.strictObject({
  id: IdSchema,
  tripId: IdSchema,
  runId: IdSchema,
  turnId: IdSchema,
  status: ApprovalStatusSchema,
  ops: z.array(TripOpSchema).min(1),
  opHash: z.string().regex(/^[0-9a-f]{64}$/),
  /** Field-group revisions the proposal was computed against; null means absent. */
  targets: z.array(TargetSchema.extend({ rev: z.int().nullable() })),
  reasons: z.array(ApprovalReasonSchema).min(1),
  workRemaining: z.boolean(),
  createdAt: IsoInstantSchema,
  expiresAt: IsoInstantSchema,
});
export type Approval = z.infer<typeof ApprovalSchema>;

import { z } from 'zod';
import {
  ApiErrorSchema,
  FieldGroupSchema,
  IdSchema,
  IdrSchema,
  IsoInstantSchema,
  LatLngSchema,
  TravelModeSchema,
} from './common.js';
import { EphemeralLiveContextSchema, LiveLegSchema } from './live.js';
import { ApprovalSchema, EntityKindSchema, TripOpSchema } from './ops.js';
import { StoredReceiptSchema } from './receipt.js';
import {
  CostSummarySchema,
  DraftPhotoSchema,
  ExtractedBookingsPayloadSchema,
  FeedEntrySchema,
  FeedFiltersSchema,
  IntentActionSchema,
  PendingIntentSchema,
  PublicationSchema,
  PublicStorySnapshotSchema,
  RemixSetupSchema,
  SlugSchema,
  StayOptionSchema,
  TripSetupSchema,
} from './social.js';
import type { RunEvent } from './sse.js';
import { OfferSchema, PaymentStatusSchema, TripDocumentSchema } from './trip.js';

export const SessionSchema = z.strictObject({
  userId: IdSchema,
  displayName: z.string(),
  avatarUrl: z.url().nullable(),
  isOperator: z.boolean(),
});
export type Session = z.infer<typeof SessionSchema>;

/** What a message is about, when it was sent from a stop or a day. */
export const RunScopeSchema = z.strictObject({
  dayId: IdSchema.nullable(),
  itemId: IdSchema.nullable(),
});
export type RunScope = z.infer<typeof RunScopeSchema>;

export const RunSchema = z.strictObject({
  id: IdSchema,
  tripId: IdSchema,
  turnId: IdSchema,
  status: z.enum(['queued', 'running', 'completed', 'stopped', 'interrupted', 'failed']),
  prompt: z.string(),
  scope: RunScopeSchema.nullable(),
  lastSeq: z.int().min(0),
  createdAt: IsoInstantSchema,
  /** Null while it is going on. */
  endedAt: IsoInstantSchema.nullable(),
  /** What taking the whole turn back did, once it was taken back. */
  undone: z.strictObject({ reverted: z.int().min(0), kept: z.int().min(0) }).nullable(),
});
export type Run = z.infer<typeof RunSchema>;

/** Something Koper keeps in mind for every message of a trip. */
export const WishSchema = z.strictObject({ id: IdSchema, text: z.string().min(1).max(200) });
export type Wish = z.infer<typeof WishSchema>;

/** Minutes of rides for this session only; callers must not persist them. */
export const RideTimeSchema = z.strictObject({
  /** Null when Google has no time for one of the rides, or the plan is not kept any more. */
  minutes: z.int().min(0).nullable(),
  /** The same rides in the plan it is compared with. */
  beforeMinutes: z.int().min(0).nullable(),
  /** Google asks for a notice beside these. */
  betaNotice: z.boolean(),
});
export type RideTime = z.infer<typeof RideTimeSchema>;

export const TripSummarySchema = z.strictObject({
  id: IdSchema,
  title: z.string(),
  destinations: z.array(z.string()),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  /** For the whole group. */
  projectedIdr: IdrSchema,
  travelers: z.int().min(1),
  /** The first stops of the first planned day. */
  opening: z.array(z.string()).max(3),
  attention: z.enum(['needs_approval', 'proof_to_review', 'building', 'published']).nullable(),
  /** Scheduled stops per day, in day order. */
  stopsPerDay: z.array(z.int().min(0)),
  /** Public story of this trip, if one is live. */
  publishedSlug: SlugSchema.nullable(),
  /** Booking files that deleting the trip would remove. */
  proofCount: z.int().min(0),
  updatedAt: IsoInstantSchema,
});
export type TripSummary = z.infer<typeof TripSummarySchema>;

const NoticeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('PARKED'), itemIds: z.array(IdSchema) }),
  z.strictObject({ kind: z.literal('RESTORED'), itemIds: z.array(IdSchema) }),
  z.strictObject({ kind: z.literal('LEG_RESET'), legIds: z.array(IdSchema) }),
  z.strictObject({ kind: z.literal('OFFERS_OUTDATED'), offerRefs: z.array(IdSchema) }),
]);

export const MutationResultSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('applied'),
    trip: TripDocumentSchema,
    receipt: StoredReceiptSchema,
    notices: z.array(NoticeSchema),
  }),
  z.strictObject({ status: z.literal('duplicate'), trip: TripDocumentSchema }),
  z.strictObject({
    status: z.literal('conflict'),
    trip: TripDocumentSchema,
    conflicts: z.array(
      z.strictObject({
        entity: EntityKindSchema,
        id: IdSchema,
        group: FieldGroupSchema,
        current: z.record(z.string(), z.unknown()).nullable(),
      }),
    ),
  }),
  z.strictObject({ status: z.literal('error'), error: ApiErrorSchema }),
]);
export type MutationResult = z.infer<typeof MutationResultSchema>;

const UndoResultSchema = z.strictObject({
  trip: TripDocumentSchema,
  receipt: StoredReceiptSchema,
  revertedCount: z.int().min(0),
  keptCount: z.int().min(0),
});

export const OtaSchema = z.enum(['traveloka', 'tiket', 'booking']);
export const PendingCheckSchema = z.strictObject({
  id: IdSchema,
  tripId: IdSchema,
  itemId: IdSchema,
  openedOtas: z.array(OtaSchema).min(1),
  status: z.enum(['open', 'resolved', 'dismissed']),
});

export const ProofSchema = z.strictObject({
  id: IdSchema,
  tripId: IdSchema,
  fileName: z.string(),
  status: z.enum([
    'uploaded',
    'validating',
    'extracting',
    'pending_confirmation',
    'confirmed',
    'discarded',
    'failed',
  ]),
  failure: z
    .enum(['ENCRYPTED', 'UNREADABLE', 'TOO_LARGE', 'TOO_MANY_PAGES', 'UNSUPPORTED'])
    .nullable(),
  extraction: ExtractedBookingsPayloadSchema.nullable(),
  /** Candidate items per extracted booking, best first. More than one means ambiguous. */
  matches: z.array(z.array(IdSchema)),
  /** Name of an earlier file in this trip with identical content. */
  duplicateOf: z.string().nullable(),
});
export type Proof = z.infer<typeof ProofSchema>;

export const RemixDiffSchema = z.strictObject({
  /** What was copied, with its cost at that moment; null for a trip that was not copied. */
  original: z
    .strictObject({ slug: SlugSchema, title: z.string(), costs: CostSummarySchema.nullable() })
    .nullable(),
  entries: z.array(
    z.strictObject({
      itemId: IdSchema,
      label: z.string(),
      state: z.enum(['kept', 'adapted', 'needs_attention']),
      progress: z.enum(['carried_over', 'checked', 'adapted', 'not_checked']),
      originalLabel: z.string().nullable(),
      /** When the original had this stop, if it is at another time or on another day now. */
      was: z.strictObject({ day: z.int(), time: z.string().nullable() }).nullable(),
      reason: z.string().nullable(),
    }),
  ),
});

const PublishInputSchema = z.strictObject({
  tripId: IdSchema,
  title: z.string().min(1).max(200),
  tripState: z.enum(['planned', 'traveled']),
  includeCosts: z.boolean(),
  includeDates: z.boolean(),
});
const Empty = z.strictObject({});
const TripId = z.strictObject({ tripId: IdSchema });
const Slug = z.strictObject({ slug: SlugSchema });

export interface Endpoint<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  method: 'GET' | 'POST' | 'DELETE';
  /** `:name` segments are filled from the input; the rest becomes the query or body. */
  path: string;
  access: 'public' | 'user' | 'operator';
  input: I;
  output: O;
}
const endpoint = <I extends z.ZodType, O extends z.ZodType>(
  access: Endpoint['access'],
  method: Endpoint['method'],
  path: string,
  input: I,
  output: O,
): Endpoint<I, O> => ({ access, method, path, input, output });

/** Every request the web app can make. The mock, HTTP client and API controllers share it. */
export const EndpointRegistry = {
  session: {
    get: endpoint('public', 'GET', '/api/auth/me', Empty, SessionSchema.nullable()),
    /** The browser then leaves for `redirectUrl`, exactly as with Google OAuth. */
    signIn: endpoint(
      'public',
      'POST',
      '/api/auth/google/start',
      z.strictObject({
        returnTo: z
          .string()
          .max(2000)
          .regex(/^\/(?![/\\])/, 'Only same-origin paths'),
        intentId: IdSchema.nullable(),
      }),
      z.strictObject({ redirectUrl: z.string() }),
    ),
    signOut: endpoint('user', 'POST', '/api/auth/sign-out', Empty, Empty),
  },
  intents: {
    create: endpoint(
      'public',
      'POST',
      '/api/intents',
      z.strictObject({ action: IntentActionSchema }),
      PendingIntentSchema,
    ),
    get: endpoint(
      'public',
      'GET',
      '/api/intents/:intentId',
      z.strictObject({ intentId: IdSchema }),
      PendingIntentSchema,
    ),
    claim: endpoint(
      'user',
      'POST',
      '/api/intents/:intentId/claim',
      z.strictObject({ intentId: IdSchema }),
      PendingIntentSchema,
    ),
  },
  trips: {
    list: endpoint('user', 'GET', '/api/trips', Empty, z.array(TripSummarySchema)),
    get: endpoint('user', 'GET', '/api/trips/:tripId', TripId, TripDocumentSchema),
    create: endpoint(
      'user',
      'POST',
      '/api/trips',
      z.strictObject({
        clientMutationId: IdSchema,
        /** Facts the traveler chose, recorded as stated. Without them the trip starts empty. */
        setup: TripSetupSchema.nullable(),
      }),
      TripDocumentSchema,
    ),
    delete: endpoint('user', 'DELETE', '/api/trips/:tripId', TripId, Empty),
    applyOps: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/ops',
      z.strictObject({
        tripId: IdSchema,
        clientMutationId: IdSchema,
        baseVersion: z.int().min(0),
        ops: z.array(TripOpSchema).min(1).max(100),
      }),
      MutationResultSchema,
    ),
    undoTurn: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/undo/turn/:turnId',
      TripId.extend({ turnId: IdSchema, clientMutationId: IdSchema }),
      UndoResultSchema,
    ),
    undoMutation: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/undo/mutation/:mutationId',
      TripId.extend({ mutationId: IdSchema, clientMutationId: IdSchema }),
      UndoResultSchema,
    ),
    /** What Koper keeps in mind, oldest first. */
    wishes: endpoint('user', 'GET', '/api/trips/:tripId/wishes', TripId, z.array(WishSchema)),
    /** Returns what is left. */
    forgetWish: endpoint(
      'user',
      'DELETE',
      '/api/trips/:tripId/wishes/:wishId',
      TripId.extend({ wishId: IdSchema }),
      z.array(WishSchema),
    ),
    /** Google-derived data for this session only; callers must not persist it. */
    getLiveContext: endpoint(
      'user',
      'GET',
      '/api/trips/:tripId/live-context',
      TripId,
      EphemeralLiveContextSchema,
    ),
  },
  runs: {
    active: endpoint('user', 'GET', '/api/trips/:tripId/runs/active', TripId, RunSchema.nullable()),
    /** Every run of the trip, oldest first, so a reload can rebuild the conversation. */
    list: endpoint('user', 'GET', '/api/trips/:tripId/runs', TripId, z.array(RunSchema)),
    start: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/runs',
      TripId.extend({
        /** Made by the browser. The same id again returns the run it started. */
        clientRequestId: IdSchema,
        prompt: z.string().min(1).max(4000),
        scope: RunScopeSchema.nullable(),
      }),
      RunSchema,
    ),
    stop: endpoint(
      'user',
      'POST',
      '/api/runs/:runId/stop',
      z.strictObject({ runId: IdSchema }),
      RunSchema,
    ),
    /** Stops the active run, waits for it to settle, then starts the next one. */
    stopAndSend: endpoint(
      'user',
      'POST',
      '/api/runs/:runId/stop-and-send',
      z.strictObject({
        runId: IdSchema,
        clientRequestId: IdSchema,
        prompt: z.string().min(1).max(4000),
        scope: RunScopeSchema.nullable(),
      }),
      RunSchema,
    ),
    /**
     * Gives a message to the active run, which reads it at its next step, and returns that run. When
     * the run takes nothing more, it waits for its end and returns a new run for the message.
     */
    steer: endpoint(
      'user',
      'POST',
      '/api/runs/:runId/steer',
      z.strictObject({
        runId: IdSchema,
        clientRequestId: IdSchema,
        prompt: z.string().min(1).max(4000),
        scope: RunScopeSchema.nullable(),
      }),
      RunSchema,
    ),
    /** Fills in a time that an answer of this run points to. */
    rideTime: endpoint(
      'user',
      'GET',
      '/api/runs/:runId/times/:refId',
      z.strictObject({ runId: IdSchema, refId: IdSchema }),
      RideTimeSchema,
    ),
    resume: endpoint(
      'user',
      'POST',
      '/api/runs/:runId/resume',
      z.strictObject({ runId: IdSchema }),
      RunSchema,
    ),
  },
  approvals: {
    list: endpoint('user', 'GET', '/api/trips/:tripId/approvals', TripId, z.array(ApprovalSchema)),
    approve: endpoint(
      'user',
      'POST',
      '/api/approvals/:approvalId/approve',
      z.strictObject({ approvalId: IdSchema }),
      z.strictObject({ approval: ApprovalSchema, trip: TripDocumentSchema }),
    ),
    reject: endpoint(
      'user',
      'POST',
      '/api/approvals/:approvalId/reject',
      z.strictObject({ approvalId: IdSchema }),
      z.strictObject({ approval: ApprovalSchema, trip: TripDocumentSchema }),
    ),
    /** Rejects the proposal and starts a run that works around protected items. */
    adapt: endpoint(
      'user',
      'POST',
      '/api/approvals/:approvalId/adapt',
      z.strictObject({ approvalId: IdSchema }),
      RunSchema,
    ),
  },
  travel: {
    searchFlights: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/flights/search',
      TripId,
      z.strictObject({
        status: z.enum(['live', 'cached', 'unavailable', 'not_needed']),
        offers: z.array(OfferSchema).max(5),
        trip: TripDocumentSchema,
      }),
    ),
    /** One leg routed with another mode, for the preview before switching. */
    routeLeg: endpoint(
      'user',
      'GET',
      '/api/trips/:tripId/route',
      TripId.extend({
        fromItemId: IdSchema,
        toItemId: IdSchema,
        mode: TravelModeSchema.exclude(['CUSTOM']),
      }),
      LiveLegSchema,
    ),
    /** Estimated places to stay for the nights of one stay item. */
    compareStays: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/items/:itemId/stays',
      TripId.extend({ itemId: IdSchema }),
      z.array(StayOptionSchema).max(5),
    ),
    lookupPlaces: endpoint(
      'user',
      'GET',
      '/api/trips/:tripId/places',
      TripId.extend({ query: z.string().min(2).max(200) }),
      z.array(
        z.strictObject({
          placeId: z.string(),
          displayName: z.string(),
          address: z.string().nullable(),
          location: LatLngSchema,
          attribution: z.string(),
        }),
      ),
    ),
  },
  handoff: {
    links: endpoint(
      'user',
      'GET',
      '/api/trips/:tripId/items/:itemId/handoff',
      TripId.extend({ itemId: IdSchema }),
      z.array(
        z.strictObject({
          ota: OtaSchema,
          url: z.url({ protocol: /^https$/ }),
          prefilled: z.boolean(),
        }),
      ),
    ),
    opened: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/items/:itemId/handoff',
      TripId.extend({ itemId: IdSchema, ota: OtaSchema }),
      PendingCheckSchema,
    ),
    pending: endpoint(
      'user',
      'GET',
      '/api/trips/:tripId/handoff',
      TripId,
      z.array(PendingCheckSchema),
    ),
    close: endpoint(
      'user',
      'POST',
      '/api/handoff/:checkId/close',
      z.strictObject({ checkId: IdSchema, outcome: z.enum(['resolved', 'dismissed']) }),
      PendingCheckSchema,
    ),
  },
  proofs: {
    upload: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/proofs',
      TripId.extend({
        fileName: z.string().min(1).max(255),
        bytes: z.instanceof(Uint8Array),
      }),
      ProofSchema,
    ),
    list: endpoint('user', 'GET', '/api/trips/:tripId/proofs', TripId, z.array(ProofSchema)),
    confirm: endpoint(
      'user',
      'POST',
      '/api/proofs/:proofId/confirm',
      z.strictObject({
        proofId: IdSchema,
        bookingIndex: z.int().min(0),
        paymentStatus: PaymentStatusSchema.exclude(['unbooked']),
        /** Items to attach, in segment order; null adds a new item for the booking. */
        itemIds: z.array(IdSchema).min(1).nullable(),
        /** Charged IDR total, when the traveler corrects or converts the extracted one. */
        amountIdr: IdrSchema.nullable(),
        clientMutationId: IdSchema,
        baseVersion: z.int().min(0),
      }),
      MutationResultSchema,
    ),
    discard: endpoint(
      'user',
      'POST',
      '/api/proofs/:proofId/discard',
      z.strictObject({ proofId: IdSchema }),
      ProofSchema,
    ),
    /** The original file, for checking fields against its pages. */
    file: endpoint(
      'user',
      'GET',
      '/api/proofs/:proofId/file',
      z.strictObject({ proofId: IdSchema }),
      z.strictObject({ mimeType: z.string(), bytes: z.instanceof(Uint8Array) }),
    ),
    /** Deletes the file for good. Bookings keep their confirmed values. */
    remove: endpoint(
      'user',
      'DELETE',
      '/api/proofs/:proofId',
      z.strictObject({ proofId: IdSchema }),
      z.strictObject({ trip: TripDocumentSchema }),
    ),
  },
  photos: {
    list: endpoint('user', 'GET', '/api/trips/:tripId/photos', TripId, z.array(DraftPhotoSchema)),
    upload: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/photos',
      TripId.extend({
        fileName: z.string().min(1).max(255),
        bytes: z.instanceof(Uint8Array),
      }),
      DraftPhotoSchema,
    ),
    update: endpoint(
      'user',
      'POST',
      '/api/photos/:photoId',
      z.strictObject({
        photoId: IdSchema,
        itemId: IdSchema.nullable().optional(),
        caption: z.string().max(300).optional(),
        /** Only one photo is the cover; setting it clears the previous one. */
        isCover: z.boolean().optional(),
      }),
      DraftPhotoSchema,
    ),
    /** When the cover goes, the oldest photo that is left becomes the cover. */
    remove: endpoint(
      'user',
      'DELETE',
      '/api/photos/:photoId',
      z.strictObject({ photoId: IdSchema }),
      Empty,
    ),
    /** Undo of a removal, for as long as the server still has the file. Returns every photo. */
    restore: endpoint(
      'user',
      'POST',
      '/api/photos/:photoId/restore',
      z.strictObject({ photoId: IdSchema }),
      z.array(DraftPhotoSchema),
    ),
  },
  feed: {
    /** Without filters the feed mixes in single days and routes; a search returns whole trips only. */
    list: endpoint(
      'public',
      'GET',
      '/api/feed',
      z.strictObject({ filters: FeedFiltersSchema, cursor: z.string().max(500).nullable() }),
      z.strictObject({
        entries: z.array(FeedEntrySchema).max(12),
        nextCursor: z.string().nullable(),
      }),
    ),
    saved: endpoint(
      'user',
      'GET',
      '/api/saves',
      Empty,
      z.array(z.strictObject({ slug: SlugSchema, entry: FeedEntrySchema.nullable() })),
    ),
    save: endpoint('user', 'POST', '/api/saves/:slug', Slug, Empty),
    unsave: endpoint('user', 'DELETE', '/api/saves/:slug', Slug, Empty),
  },
  stories: {
    get: endpoint(
      'public',
      'GET',
      '/api/stories/:slug',
      Slug,
      z.strictObject({ story: PublicStorySnapshotSchema, isOwner: z.boolean() }),
    ),
    /**
     * The page as it would be published. Its photos are not public yet, so their addresses are
     * `/uploads/stories/preview/<photoId>.webp`; show each draft's own `previewUrl` instead.
     */
    preview: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/publish-preview',
      PublishInputSchema,
      z.strictObject({
        story: PublicStorySnapshotSchema,
        leftOut: z.strictObject({
          proofs: z.int(),
          bookingCodes: z.int(),
          privateNotes: z.int(),
          photosWithMetadata: z.int(),
        }),
      }),
    ),
    publish: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/publish',
      PublishInputSchema,
      z.strictObject({
        status: z.enum(['checking', 'published_public']),
        slug: SlugSchema.nullable(),
      }),
    ),
    /** Current visibility; poll it while a publish is `checking`. */
    publication: endpoint(
      'user',
      'GET',
      '/api/trips/:tripId/publication',
      TripId,
      PublicationSchema,
    ),
    unpublish: endpoint('user', 'POST', '/api/stories/:slug/unpublish', Slug, Empty),
    report: endpoint(
      'public',
      'POST',
      '/api/stories/:slug/report',
      Slug.extend({ reason: z.string().min(1).max(1000) }),
      Empty,
    ),
    hide: endpoint('operator', 'POST', '/api/stories/:slug/hide', Slug, Empty),
  },
  remix: {
    start: endpoint(
      'user',
      'POST',
      '/api/remix',
      z.strictObject({ slug: SlugSchema, setup: RemixSetupSchema, clientRequestId: IdSchema }),
      z.strictObject({ trip: TripDocumentSchema, run: RunSchema }),
    ),
    /** Every stop of the original trip; empty for a trip that was not copied. */
    diff: endpoint('user', 'GET', '/api/trips/:tripId/remix-diff', TripId, RemixDiffSchema),
    restore: endpoint(
      'user',
      'POST',
      '/api/trips/:tripId/remix-restore/:itemId',
      TripId.extend({ itemId: IdSchema, clientMutationId: IdSchema }),
      MutationResultSchema,
    ),
  },
} as const;

type Registry = typeof EndpointRegistry;
export type EndpointInput<E> = E extends Endpoint<infer I, z.ZodType> ? z.input<I> : never;
export type EndpointOutput<E> = E extends Endpoint<z.ZodType, infer O> ? z.output<O> : never;

/** The only way UI code reaches data. Methods reject with `SnaptripError`. */
export type SnaptripDataProvider = {
  [N in keyof Registry]: {
    [M in keyof Registry[N]]: (
      input: EndpointInput<Registry[N][M]>,
    ) => Promise<EndpointOutput<Registry[N][M]>>;
  };
} & {
  runs: {
    /** GET /api/runs/:runId/events. Yields each event after `afterSeq` once, then ends. */
    events(input: {
      runId: string;
      afterSeq: number;
      signal?: AbortSignal;
      /** The run is over, so nothing is missed by giving up soon. */
      ended?: boolean;
    }): AsyncIterable<RunEvent>;
  };
};

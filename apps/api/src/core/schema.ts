import type {
  Approval,
  Change,
  DraftPhoto,
  FeedEntry,
  IntentActionSchema,
  Offer,
  Proof,
  Publication,
  PublicStorySnapshot,
  RemixOrigin,
  Run,
  RunEvent,
  StoredReceipt,
  TripDocument,
  TripOp,
} from '@snaptrip/shared';
import type { ColumnType, Generated } from 'kysely';
import type { z } from 'zod';
import type { ShortNames, StoredMessage, StoredWish, Trials } from '../runs/transcript.js';

/** Written as text, so key order survives; read as an object. */
type Json<T> = ColumnType<T, string, string>;
type JsonOrNull<T> = ColumnType<T | null, string | null | undefined, string | null>;
type Nullable<T> = ColumnType<T | null, T | null | undefined, T | null>;

export interface Database {
  users: {
    id: string;
    google_sub: string;
    display_name: string;
    avatar_url: Nullable<string>;
    email_hash: Nullable<string>;
    created_at: Date;
  };
  sessions: { token_hash: string; user_id: string; created_at: Date; expires_at: Date };
  pending_intents: {
    id: string;
    action: Json<z.infer<typeof IntentActionSchema>>;
    claimed_by: Nullable<string>;
    result_trip_id: Nullable<string>;
    created_at: Date;
    expires_at: Date;
  };
  oauth_states: {
    state_hash: string;
    browser_hash: string;
    code_verifier: string;
    return_to: string;
    intent_id: Nullable<string>;
    created_at: Date;
    expires_at: Date;
    user_id: Nullable<string>;
    result_path: Nullable<string>;
  };
  trips: {
    id: string;
    owner_id: string;
    request_id: string;
    doc: Json<TripDocument>;
    version: number;
    remix: JsonOrNull<RemixOrigin>;
    short_names: JsonOrNull<ShortNames>;
    wishes: ColumnType<StoredWish[], string | undefined, string>;
    created_at: Date;
    updated_at: Date;
  };
  trip_ops: {
    trip_id: string;
    mutation_id: string;
    seq: Generated<number>;
    kind: 'edit' | 'undo';
    actor: 'user' | 'agent' | 'system';
    turn_id: Nullable<string>;
    version: number;
    ops: Json<TripOp[]>;
    changes: Json<Change[]>;
    outcome: JsonOrNull<UndoOutcome>;
    created_at: Date;
  };
  bookings: {
    trip_id: string;
    booking_id: string;
    category: string;
    payment_status: string;
    price_source: string;
    amount_idr: Nullable<number>;
    document_id: Nullable<string>;
  };
  agent_runs: {
    id: string;
    trip_id: string;
    turn_id: string;
    request_id: string;
    seq: Generated<number>;
    kind: 'message' | 'remix' | 'adapt';
    status: Run['status'];
    prompt: string;
    scope: JsonOrNull<NonNullable<Run['scope']>>;
    declined: JsonOrNull<TripOp[]>;
    resumes: Nullable<string>;
    turn_start: JsonOrNull<TripDocument>;
    turn_end: JsonOrNull<TripDocument>;
    transcript: JsonOrNull<StoredMessage[]>;
    trials: JsonOrNull<Trials>;
    last_seq: Generated<number>;
    undone: JsonOrNull<NonNullable<Run['undone']>>;
    input_tokens: Generated<number>;
    output_tokens: Generated<number>;
    created_at: Date;
    ended_at: Nullable<Date>;
  };
  run_events: {
    run_id: string;
    seq: number;
    type: RunEvent['type'];
    data: Json<RunEvent['data']>;
    created_at: Date;
  };
  approvals: {
    id: string;
    trip_id: string;
    run_id: string;
    turn_id: string;
    seq: Generated<number>;
    status: Approval['status'];
    ops: Json<Approval['ops']>;
    op_hash: string;
    targets: Json<Approval['targets']>;
    reasons: Json<Approval['reasons']>;
    work_remaining: boolean;
    created_at: Date;
    expires_at: Date;
  };
  booking_documents: {
    id: string;
    trip_id: string;
    seq: Generated<number>;
    file_name: string;
    mime_type: string;
    sha256: string;
    status: Exclude<Proof['status'], 'uploaded' | 'validating'>;
    failure: Nullable<NonNullable<Proof['failure']>>;
    extraction: JsonOrNull<NonNullable<Proof['extraction']>>;
    matches: Json<Proof['matches']>;
    duplicate_of: Nullable<string>;
    created_at: Date;
    was_linked: Generated<boolean>;
    released_at: Nullable<Date>;
  };
  draft_photos: {
    id: string;
    trip_id: string;
    seq: Generated<number>;
    file_name: string;
    item_id: Nullable<string>;
    caption: Generated<DraftPhoto['caption']>;
    is_cover: boolean;
    had_metadata: boolean;
    created_at: Date;
    removed_at: Nullable<Date>;
  };
  handoff_checks: {
    id: string;
    trip_id: string;
    item_id: string;
    opened_otas: ('traveloka' | 'tiket' | 'booking')[];
    status: 'open' | 'resolved' | 'dismissed';
    created_at: Date;
  };
  place_names: { name: string; area: string; place_id: string; found_at: Date };
  place_coords_cache: { place_id: string; lat: number; lng: number; coords_fetched_at: Date };
  kiwi_cache: { query_key: string; offers: Json<Offer[]>; captured_at: Date };
  stories: {
    slug: string;
    owner_id: Nullable<string>;
    trip_id: Nullable<string>;
    provenance: 'curated' | 'community';
    status: 'public' | 'unpublished' | 'hidden';
    story: JsonOrNull<PublicStorySnapshot>;
    remix_count: Generated<number>;
    published_at: Date;
    gone_at: Nullable<Date>;
  };
  feed_entries: {
    id: string;
    slug: string;
    kind: FeedEntry['kind'];
    entry: Json<FeedEntry>;
    rank: number;
    duration_days: number;
    per_person_idr: Nullable<number>;
    tags: string[];
    search: string;
    published_at: Date;
  };
  saves: { user_id: string; slug: string; created_at: Date };
  story_reports: { id: string; slug: string; reason: string; created_at: Date };
  publications: {
    trip_id: string;
    state: Exclude<Publication['state'], 'private'>;
    slug: Nullable<string>;
    reason: Nullable<string>;
    about: Nullable<NonNullable<Publication['about']>>;
    photo_id: Nullable<string>;
    pending: JsonOrNull<PendingStory>;
    updated_at: Date;
  };
  sku_usage_counters: { sku: string; month: string; calls: number };
  ai_spend: { day: ColumnType<string, string, string>; micro_usd: number };
}

export interface UndoOutcome {
  receipt: StoredReceipt;
  reverted: number;
  kept: number;
}

/** A story waiting for the safety check, with the drafts its photos come from. */
export interface PendingStory {
  /** Tells this check from an earlier one of the same trip. */
  id: string;
  story: PublicStorySnapshot;
  photos: { id: string; caption: string }[];
}

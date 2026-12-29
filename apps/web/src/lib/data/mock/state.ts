import type {
  Approval,
  Change,
  CostSummary,
  DraftPhoto,
  EndpointOutput,
  EndpointRegistry,
  FeedEntry,
  PendingIntent,
  Proof,
  Publication,
  PublicStorySnapshot,
  Run,
  StopTime,
  RunEvent,
  Session,
  TripDocument,
  TripOp,
} from '@snaptrip/shared';

type PendingCheck = EndpointOutput<(typeof EndpointRegistry)['handoff']['opened']>;

export type ScenarioKey =
  | 'cold_start'
  | 'revise'
  | 'slow'
  | 'concurrent'
  | 'approval'
  | 'throttled'
  | 'retry'
  | 'kiwi_down'
  | 'ask'
  | 'listen'
  | 'long'
  | 'stops'
  | 'research'
  | 'remix'
  | 'adapt';

export interface StoredRun extends Run {
  events: RunEvent[];
  scenario: ScenarioKey;
  disconnect?: boolean;
  declined?: TripOp[];
  requestId?: string;
}

export interface StoredProof extends Proof {
  contentHash: string;
}

export interface StoredPhoto extends DraftPhoto {
  /** Data URL kept in mock state for browser preview/publish rendering. */
  dataUrl: string | null;
}

export interface PublishRequest {
  title: string;
  tripState: 'planned' | 'traveled';
  includeCosts: boolean;
  includeDates: boolean;
}

export interface PublicationRecord extends Publication {
  dueAt: number | null;
  pendingInput: PublishRequest | null;
}

export interface TripRecord {
  ownerId: string;
  doc: TripDocument;
  log: { mutationId: string; turnId: string | null; changes: Change[] }[];
  updatedAt: string;
  /** What Koper keeps in mind. Missing in states from before it could. */
  wishes?: { id: string; text: string }[];
  publishedSlug: string | null;
  publication: PublicationRecord;
  /** Labels of forked stops at fork time, and which of them the Remix pass has verified. */
  remix: {
    originals: Record<string, string>;
    times?: Record<string, StopTime>;
    checked: string[];
    reasons: Record<string, string>;
    source: { slug: string; title: string; costs: CostSummary | null };
    requestId?: string;
  } | null;
}

export interface StoredStory {
  story: PublicStorySnapshot;
  ownerId: string | null;
  gone: boolean;
}

/** Plain JSON, so a full page redirect can drop all memory and restore from storage. */
export interface MockState {
  counter: number;
  session: Session | null;
  intents: Record<string, PendingIntent & { oauthState: string | null }>;
  /** Pending sign-ins by OAuth state. */
  oauth: Record<string, { returnTo: string; intentId: string | null }>;
  trips: Record<string, TripRecord>;
  runs: Record<string, StoredRun>;
  approvals: Record<string, Approval>;
  proofs: Record<string, StoredProof>;
  /** Base64-encoded proof files under 400 KB; larger files live only in memory. */
  proofFiles: Record<string, { mimeType: string; base64: string }>;
  photos: Record<string, StoredPhoto>;
  /** Public-looking story photo URL -> data URL, resolved by browser mediaUrl(). */
  media: Record<string, string>;
  checks: Record<string, PendingCheck>;
  saves: Record<string, string[]>;
  stories: Record<string, StoredStory>;
  communityFeed: FeedEntry[];
  seededUsers: string[];
}

export const defaultPublication = (): PublicationRecord => ({
  state: 'private',
  slug: null,
  reason: null,
  about: null,
  photoId: null,
  dueAt: null,
  pendingInput: null,
});

export const emptyState = (): MockState => ({
  counter: 0,
  session: null,
  intents: {},
  oauth: {},
  trips: {},
  runs: {},
  approvals: {},
  proofs: {},
  proofFiles: {},
  photos: {},
  media: {},
  checks: {},
  saves: {},
  stories: {},
  communityFeed: [],
  seededUsers: [],
});

export interface MockStorage {
  read(): string | null;
  write(value: string): void;
}

export function memoryStorage(): MockStorage {
  let value: string | null = null;
  return { read: () => value, write: (v) => void (value = v) };
}

export interface MockFlags {
  failSave?: number;
  expireSession?: boolean;
  kiwi?: 'down';
  failFeed?: number;
  latencyMs?: number;
}

export interface MockFlagsStore {
  read(): MockFlags;
  write(next: MockFlags): void;
}

export function memoryFlags(initial: MockFlags = {}): MockFlagsStore {
  let current: MockFlags = { ...initial };
  return {
    read: () => ({ ...current }),
    write: (next) => {
      current = { ...next };
    },
  };
}

export interface MockBackendOptions {
  /** Base artificial latency in ms (0 in tests, ~180 in browser). */
  latencyMs?: number;
  flags?: MockFlagsStore;
  /** Seed 3 demo trips on first sign-in for the demo user. Defaults to true. */
  seedDemoTrips?: boolean;
  /** Injectable wait function for agent runs (defaults to real/fake setTimeout). */
  delay?: (ms: number, signal?: AbortSignal) => Promise<void>;
  processPhoto?: (bytes: Uint8Array) => Promise<{ dataUrl: string; hadMetadata: boolean }>;
  /** Called when a request was refused because nobody is signed in. */
  onSessionEnded?: () => void;
}

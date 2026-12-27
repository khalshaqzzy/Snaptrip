import type {
  Approval,
  Change,
  EndpointOutput,
  EndpointRegistry,
  FeedEntry,
  PendingIntent,
  Proof,
  PublicStorySnapshot,
  Run,
  RunEvent,
  Session,
  TripDocument,
} from '@snaptrip/shared';

type PendingCheck = EndpointOutput<(typeof EndpointRegistry)['handoff']['opened']>;

export interface TripRecord {
  ownerId: string;
  doc: TripDocument;
  log: { mutationId: string; turnId: string | null; changes: Change[] }[];
  updatedAt: string;
  publishedSlug: string | null;
  /** Labels of forked stops at fork time, and which of them the Remix pass has verified. */
  remix: { originals: Record<string, string>; checked: string[] } | null;
}

/** Plain JSON, so a full page redirect can drop all memory and restore from storage. */
export interface MockState {
  counter: number;
  session: Session | null;
  intents: Record<string, PendingIntent & { oauthState: string | null }>;
  /** Pending sign-ins by OAuth state. */
  oauth: Record<string, { returnTo: string; intentId: string | null }>;
  trips: Record<string, TripRecord>;
  runs: Record<string, Run & { events: RunEvent[] }>;
  approvals: Record<string, Approval>;
  proofs: Record<string, Proof>;
  checks: Record<string, PendingCheck>;
  saves: Record<string, string[]>;
  stories: Record<string, { story: PublicStorySnapshot; ownerId: string | null; gone: boolean }>;
  communityFeed: FeedEntry[];
}

export const emptyState = (): MockState => ({
  counter: 0,
  session: null,
  intents: {},
  oauth: {},
  trips: {},
  runs: {},
  approvals: {},
  proofs: {},
  checks: {},
  saves: {},
  stories: {},
  communityFeed: [],
});

export interface MockStorage {
  read(): string | null;
  write(value: string): void;
}

export function memoryStorage(): MockStorage {
  let value: string | null = null;
  return { read: () => value, write: (v) => void (value = v) };
}

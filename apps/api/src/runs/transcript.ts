import type { ChangeRequest } from '../agent/changes.js';

/**
 * What a run leaves for the messages after it. Only what is named here is stored: the words of the
 * traveler and of Koper, the calls as Koper wrote them, and what each call did. What follows from
 * opening hours or travel times is not in it, because those are Google's.
 */
export type StoredMessage =
  | { role: 'user'; text: string }
  | { role: 'model'; text: string; calls?: { name: string; args: Record<string, unknown> }[] }
  | { role: 'tool'; results: { name: string; did: string }[] };

/** Changes that were tried and not saved, by their short name. */
export type Trials = Record<string, Trial>;
export interface Trial {
  /** As they were asked for. They are tried again before anything is saved. */
  changes: ChangeRequest[];
  /** What came out of it, to see whether it still would. */
  outcome: string;
  deltaIdr: number;
  /** Stops that would be another. */
  stops: number;
  needsYes: boolean;
}

/** Short names of stops, fares and places, and how many of each kind were handed out. */
export interface ShortNames {
  ids: Record<string, string>;
  counts: Record<string, number>;
}

export interface StoredWish {
  id: string;
  text: string;
  /** The turn that added it, so that taking the message back takes it back too. */
  turnId: string;
}

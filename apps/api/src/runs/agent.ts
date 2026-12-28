import type { Turn } from './turn.js';

export interface Finished {
  /** One short sentence that stands above the answer. */
  headline: string | null;
  /** At most two. The page offers them as buttons. */
  suggestions: string[];
}

/** Does the work of one message. Tests replace it. */
export abstract class Agent {
  /** Rejects with a `SnaptripError` when the traveler should read a particular reason. */
  abstract work(turn: Turn): Promise<Finished>;
}

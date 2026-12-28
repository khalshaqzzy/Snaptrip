import { SnaptripError } from '@snaptrip/shared';
import type { Runtime } from './runtime.js';

export interface Limit {
  /** Calls allowed within `perMs`. */
  max: number;
  perMs: number;
  message?: string;
}

const SWEEP_AT = 10_000;

/**
 * Counts calls per key in memory. One process serves the app; a second one would need a shared
 * store. A restart forgets the counts, which is why spending has its own counters in the database.
 */
export class Limits {
  private readonly calls = new Map<string, { times: number[]; perMs: number }>();

  constructor(private readonly runtime: Runtime) {}

  /** Counts this call, or throws `RATE_LIMITED` with the time to wait. */
  take(key: string, limit: Limit): void {
    this.check(key, limit).push(this.runtime.now().getTime());
  }

  /** Throws like `take` would, without counting. */
  check(key: string, { max, perMs, message }: Limit): number[] {
    const now = this.runtime.now().getTime();
    if (this.calls.size > SWEEP_AT) this.sweep(now);
    const entry = this.calls.get(key) ?? { times: [], perMs };
    entry.times = entry.times.filter((at) => at > now - perMs);
    this.calls.set(key, entry);
    if (entry.times.length >= max) {
      const wait = entry.times[0]! + perMs - now;
      throw new SnaptripError(
        'RATE_LIMITED',
        message ?? 'That was a lot at once. Wait a moment and try again',
        undefined,
        Math.max(1, wait),
      );
    }
    return entry.times;
  }

  private sweep(now: number): void {
    for (const [key, { times, perMs }] of this.calls) {
      if (!times.some((at) => at > now - perMs)) this.calls.delete(key);
    }
  }
}

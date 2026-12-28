import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

/** Time and ids, replaced in tests. */
export class Runtime {
  now(): Date {
    return new Date();
  }

  iso(): string {
    return this.now().toISOString();
  }

  /** Impossible to guess, and it fits the id pattern of the contract. */
  id(prefix: string): string {
    return `${prefix}_${randomBytes(16).toString('base64url')}`;
  }

  pause(ms: number, signal?: AbortSignal): Promise<void> {
    return sleep(ms, undefined, { signal });
  }

  after(ms: number): Date {
    return new Date(this.now().getTime() + ms);
  }
}

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

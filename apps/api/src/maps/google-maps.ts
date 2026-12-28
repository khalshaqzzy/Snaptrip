import type { Config } from '../config.js';
import type { Log } from '../core/log.js';
import { Lane } from '../core/memo.js';
import type { Sku, Usage } from '../core/usage.js';
import type { Web } from '../core/web.js';

/**
 * `off` no key; `used_up` the month or the day; `refused` this question has no answer; `down` try
 * again later.
 */
export type Refusal = 'off' | 'used_up' | 'refused' | 'down';
export type Answer = { ok: true; json: unknown } | { ok: false; why: Refusal };

const TIMEOUT_MS = 8_000;
/** After "too many" the next calls of this kind get the same answer without being asked, or counted. */
const PAUSE_MS = 60_000;

/** The only way to Google Maps Platform: every call is counted and names the fields it wants. */
export class GoogleMaps {
  private readonly lane = new Lane(8);
  private readonly paused = new Map<Sku, number>();

  constructor(
    private readonly web: Web,
    private readonly config: Config,
    private readonly usage: Usage,
    private readonly log: Log,
  ) {}

  async call(sku: Sku, url: string, fields: readonly string[], body?: unknown): Promise<Answer> {
    if (!fields.length || fields.some((field) => field.includes('*'))) {
      throw new Error('Name each field: the price of a call depends on them');
    }
    if (!this.config.mapsKey) return { ok: false, why: 'off' };
    return this.lane.run(async () => {
      if (performance.now() < (this.paused.get(sku) ?? 0)) return { ok: false, why: 'used_up' };
      if (!(await this.usage.take(sku))) return { ok: false, why: 'used_up' };
      try {
        const answer = await this.web.fetch(url, {
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            'content-type': 'application/json',
            'x-goog-api-key': this.config.mapsKey,
            'x-goog-fieldmask': fields.join(','),
          },
          ...(body !== undefined && { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (answer.ok) return { ok: true, json: await answer.json() };
        this.log.warn('google maps refused', { sku, status: answer.status });
        if (answer.status === 429) {
          this.paused.set(sku, performance.now() + PAUSE_MS);
          return { ok: false, why: 'used_up' };
        }
        if (answer.status === 400 || answer.status === 404) return { ok: false, why: 'refused' };
        return { ok: false, why: 'down' };
      } catch {
        // The error could name the address, and with it a place.
        this.log.warn('google maps did not answer', { sku });
        return { ok: false, why: 'down' };
      }
    });
  }
}

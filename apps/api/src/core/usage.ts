import { sql } from 'kysely';
import type { Db } from './db.js';
import type { Runtime } from './runtime.js';

/**
 * The most calls per month. The owner agreed to pay for what is above the free part, so these stop a
 * mistake or an abuse, not a busy week. After that the feature gives way instead of sending a larger
 * bill. Google Cloud has daily quotas on top (ADR 0002).
 */
const MONTHLY = {
  routes_essentials: 15_000,
  routes_two_wheeler: 2_000,
  place_location: 15_000,
  place_hours: 3_000,
  place_search: 10_000,
} as const;
export type Sku = keyof typeof MONTHLY;

/** Counts paid calls of Google Maps Platform. */
export class Usage {
  constructor(
    private readonly db: Db,
    private readonly runtime: Runtime,
  ) {}

  /** Counts a call that is about to be made; false when the month is used up. */
  async take(sku: Sku): Promise<boolean> {
    const taken = await this.db
      .insertInto('sku_usage_counters')
      .values({ sku, month: this.runtime.iso().slice(0, 7), calls: 1 })
      .onConflict((c) =>
        c
          .columns(['sku', 'month'])
          .doUpdateSet({ calls: sql<number>`sku_usage_counters.calls + 1` })
          .where('sku_usage_counters.calls', '<', MONTHLY[sku]),
      )
      .returning('calls')
      .executeTakeFirst();
    return taken !== undefined;
  }
}

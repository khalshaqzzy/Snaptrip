import { SnaptripError } from '@snaptrip/shared';
import { sql } from 'kysely';
import type { Config } from '../config.js';
import type { Db } from '../core/db.js';
import type { Runtime } from '../core/runtime.js';

/** The part of a day's money that one person can use. */
const SHARE = 0.4;

const enough = () =>
  new SnaptripError(
    'RATE_LIMITED',
    'Koper has done all it can for today. You can still edit the plan by hand',
  );

/** What all models together cost today, against a limit of our own: Vertex AI and DeepSeek have none. */
export class Spend {
  /** What each traveler cost today, so one of them cannot use up the day of all others. */
  private people = { day: '', micro: new Map<string, number>() };

  constructor(
    private readonly db: Db,
    private readonly runtime: Runtime,
    private readonly config: Config,
  ) {}

  /** Before asking a model. The last question of a day can go a little over. */
  async check(who?: string): Promise<void> {
    const limit = this.config.limits.aiDailyUsd * 1e6;
    if (who && this.today() === this.people.day) {
      if ((this.people.micro.get(who) ?? 0) >= limit * SHARE) throw enough();
    }
    const row = await this.db
      .selectFrom('ai_spend')
      .select('micro_usd')
      .where('day', '=', this.today())
      .executeTakeFirst();
    if ((row?.micro_usd ?? 0) >= limit) throw enough();
  }

  async add(usd: number, who?: string): Promise<void> {
    const micro = Math.ceil(usd * 1e6);
    if (!micro) return;
    if (who) {
      if (this.people.day !== this.today()) this.people = { day: this.today(), micro: new Map() };
      this.people.micro.set(who, (this.people.micro.get(who) ?? 0) + micro);
    }
    await this.db
      .insertInto('ai_spend')
      .values({ day: this.today(), micro_usd: micro })
      .onConflict((c) =>
        c.column('day').doUpdateSet({ micro_usd: sql<number>`ai_spend.micro_usd + ${micro}` }),
      )
      .execute();
  }

  private today(): string {
    return this.runtime.iso().slice(0, 10);
  }
}

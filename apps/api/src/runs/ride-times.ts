import {
  daysOfTime,
  minutesOf,
  type References,
  type RideTime,
  type TripDocument,
} from '@snaptrip/shared';
import type { Db } from '../core/db.js';
import { notFound } from '../core/errors.js';
import type { Runtime } from '../core/runtime.js';
import type { LiveContexts } from '../maps/live-contexts.js';

type Time = References['times'][number];

/**
 * Fills in the times that an answer points to. The answer names rides and stored plans; the minutes
 * come from Google each time and are never stored (ADR 0014).
 */
export class RideTimes {
  constructor(
    private readonly db: Db,
    private readonly runtime: Runtime,
    private readonly live: LiveContexts,
  ) {}

  async fill(userId: string, runId: string, refId: string): Promise<RideTime> {
    const run = await this.db
      .selectFrom('agent_runs')
      .innerJoin('trips', 'trips.id', 'agent_runs.trip_id')
      .select(['agent_runs.trip_id', 'agent_runs.turn_end', 'agent_runs.ended_at', 'trips.doc'])
      .where('agent_runs.id', '=', runId)
      .where('trips.owner_id', '=', userId)
      .executeTakeFirst();
    if (!run) throw notFound('This answer');
    const events = await this.db
      .selectFrom('run_events')
      .select('data')
      .where('run_id', '=', runId)
      .where('type', '=', 'references')
      .execute();
    const time = events
      .flatMap(({ data }) => (data as References).times)
      .find(({ id }) => id === refId);
    if (!time) throw notFound('This time');
    const before = time.beforeRunId
      ? await this.db
          .selectFrom('agent_runs')
          .select('turn_start')
          .where('id', '=', time.beforeRunId)
          .where('trip_id', '=', run.trip_id)
          .executeTakeFirst()
      : null;
    const now = run.turn_end ?? (run.ended_at ? null : run.doc);
    const [is, was] = await Promise.all([
      this.of(now, time, userId),
      this.of(before?.turn_start ?? null, { ...time, mode: null }, userId),
    ]);
    return {
      minutes: is.minutes,
      beforeMinutes: was.minutes,
      betaNotice: is.betaNotice || was.betaNotice,
    };
  }

  private async of(doc: TripDocument | null, time: Pick<Time, 'rides' | 'mode'>, userId: string) {
    if (!doc) return { minutes: null, betaNotice: false };
    const days = daysOfTime(doc, time).map((day) => day.id);
    const legs = await this.live.ways(doc, days, time.mode, userId);
    return minutesOf(doc, time, legs, this.runtime.iso());
  }
}

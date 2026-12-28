import {
  isTerminal,
  RUN_EVENT_PAYLOADS,
  type Run,
  type RunEvent,
  type RunEventType,
} from '@snaptrip/shared';
import { sql, type Selectable } from 'kysely';
import { json, type Db } from '../core/db.js';
import type { Runtime } from '../core/runtime.js';
import type { Database } from '../core/schema.js';
import type { Unit } from '../core/unit.js';

export type EventBody = {
  [T in RunEventType]: { type: T; data: Extract<RunEvent, { type: T }>['data'] };
}[RunEventType];

/** The run was closed from outside, so nothing may follow its last event. */
export class RunOver extends Error {
  constructor() {
    super('This run is over');
  }
}

/** Numbered events of runs, and waking up whoever reads them. */
export class RunLog {
  private readonly readers = new Map<string, Set<() => void>>();

  constructor(
    private readonly db: Db,
    private readonly runtime: Runtime,
  ) {}

  /**
   * Adds events in the transaction that stores what they tell, and announces them after it. The
   * update holds the row of the run, so numbers have no gaps and no twins.
   */
  async append({ tx, onCommit }: Unit, runId: string, events: EventBody[]): Promise<void> {
    if (!events.length) return;
    const run = await tx
      .updateTable('agent_runs')
      .set({ last_seq: sql<number>`last_seq + ${events.length}` })
      .where('id', '=', runId)
      .where('ended_at', 'is', null)
      .returning('last_seq')
      .executeTakeFirst();
    // Ended by someone else, or deleted with its trip. What belongs to the events goes back too.
    if (!run) throw new RunOver();
    const first = run.last_seq - events.length + 1;
    const now = this.runtime.now();
    await tx
      .insertInto('run_events')
      .values(
        events.map(({ type, data }, i) => ({
          run_id: runId,
          seq: first + i,
          type,
          // Strict schemas: a field that is not in the contract, such as one of Google's, throws.
          data: json(RUN_EVENT_PAYLOADS[type].parse(data)),
          created_at: now,
        })),
      )
      .execute();
    onCommit(() => this.wake(runId));
  }

  /** Waits, not for long, until every open page has read the end of its run. */
  async drained(): Promise<void> {
    for (let i = 0; i < 40 && this.readers.size; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  wake(runId: string): void {
    for (const reader of this.readers.get(runId) ?? []) reader();
  }

  /** Every event after `afterSeq`, first the stored ones and then the new, up to the last one. */
  async *follow(runId: string, afterSeq: number, signal: AbortSignal): AsyncGenerator<RunEvent> {
    let news: boolean;
    let resolve = (): void => undefined;
    const wake = () => {
      news = true;
      resolve();
    };
    // Listening starts before reading, so nothing falls between the two.
    const readers = this.readers.get(runId) ?? new Set();
    this.readers.set(runId, readers.add(wake));
    signal.addEventListener('abort', wake);
    try {
      let last = afterSeq;
      while (!signal.aborted) {
        news = false;
        const events = await this.read(runId, last);
        for (const event of events) {
          if (signal.aborted) return;
          yield event;
          if (isTerminal(event)) return;
          last = event.seq;
        }
        if (!events.length && (await this.hasEnded(runId, last))) return;
        if (!news && !signal.aborted) await new Promise<void>((r) => (resolve = r));
      }
    } finally {
      signal.removeEventListener('abort', wake);
      readers.delete(wake);
      if (!readers.size) this.readers.delete(runId);
    }
  }

  private async read(runId: string, afterSeq: number): Promise<RunEvent[]> {
    const rows = await this.db
      .selectFrom('run_events')
      .select(['seq', 'type', 'data'])
      .where('run_id', '=', runId)
      .where('seq', '>', afterSeq)
      .orderBy('seq')
      .execute();
    return rows.map((row) => ({ runId, ...row }) as RunEvent);
  }

  /** True when no event can come any more: the reader had them all, or the trip is gone. */
  private async hasEnded(runId: string, lastSeq: number): Promise<boolean> {
    const run = await this.db
      .selectFrom('agent_runs')
      .select(['ended_at', 'last_seq'])
      .where('id', '=', runId)
      .executeTakeFirst();
    return !run || (run.ended_at !== null && run.last_seq <= lastSeq);
  }
}

export type RunRow = Selectable<Database['agent_runs']>;
export const toRun = (row: RunRow): Run => ({
  id: row.id,
  tripId: row.trip_id,
  turnId: row.turn_id,
  status: row.status,
  prompt: row.prompt,
  scope: row.scope,
  lastSeq: row.last_seq,
  createdAt: row.created_at.toISOString(),
  endedAt: row.ended_at?.toISOString() ?? null,
  undone: row.undone,
});

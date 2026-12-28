import type { BeforeApplicationShutdown, OnModuleInit } from '@nestjs/common';
import {
  buildReceipt,
  emptyLiveContext,
  SnaptripError,
  type Run,
  type RunEvent,
  type RunScope,
  type StoredReceipt,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import type { Approvals } from '../approvals/approvals.js';
import type { Config } from '../config.js';
import { json, type Db, type Tx } from '../core/db.js';
import { notFound, toApiError } from '../core/errors.js';
import type { Limits } from '../core/limits.js';
import type { Log } from '../core/log.js';
import { HOUR_MS, MINUTE_MS, type Runtime } from '../core/runtime.js';
import type { Unit, Units } from '../core/unit.js';
import type { StoredTrip, TripStore } from '../trips/trip-store.js';
import type { Agent, Finished } from './agent.js';
import { toRun, type EventBody, type RunLog, type RunRow } from './run-log.js';
import { Turn, TurnClosed } from './turn.js';

const ACTIVE: Run['status'][] = ['queued', 'running'];
/** The agent plans its own time and stays well below this. It is the net under it. */
const HARD_LIMIT_MS = 6 * MINUTE_MS;
const RECOVER_AGAIN_MS = 3_000;

export interface Message {
  requestId: string;
  prompt: string;
  scope?: RunScope | null;
  kind?: RunRow['kind'];
  declined?: TripOp[];
  resumes?: string;
}

interface AtWork {
  stop: AbortController;
  done: Promise<void>;
}

type Ending =
  | { status: 'completed'; finished: Finished }
  | { status: 'stopped' | 'interrupted' }
  | { status: 'failed'; error: unknown };

/**
 * Runs of the agent from the first event to the last. A run belongs to the server: closing the page
 * or opening a second one changes nothing. Each run ends with exactly one closing event.
 */
export class Runs implements OnModuleInit, BeforeApplicationShutdown {
  private readonly atWork = new Map<string, AtWork>();
  private closing = false;

  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly config: Config,
    private readonly limits: Limits,
    private readonly logger: Log,
    private readonly store: TripStore,
    private readonly approvals: Approvals,
    private readonly events: RunLog,
    private readonly agent: Agent,
  ) {}

  /**
   * Before the first request: what a restart cut off gets its end. Without a database nothing can be
   * asked of Koper either, so the server starts anyway, says that it is not ready, and tries again.
   */
  async onModuleInit(): Promise<void> {
    try {
      await this.recover();
    } catch (error) {
      this.logger.error('runs not recovered yet', error);
      if (!this.closing) setTimeout(() => void this.onModuleInit(), RECOVER_AGAIN_MS).unref();
    }
  }

  private async recover(): Promise<void> {
    const rows = await this.db
      .selectFrom('agent_runs')
      .select('id')
      .where('status', 'in', ACTIVE)
      .execute();
    const left = rows.filter(({ id }) => !this.atWork.has(id));
    for (const { id } of left) await this.end(id, { status: 'interrupted' });
    if (left.length) this.logger.warn('runs interrupted by a restart', { count: left.length });
  }

  /** Before the server closes its connections and the database, so every page hears the end. */
  async beforeApplicationShutdown(): Promise<void> {
    this.closing = true;
    const all = [...this.atWork.values()];
    for (const { stop } of all) stop.abort();
    await Promise.all(all.map(({ done }) => done));
    await this.events.drained();
  }

  // --- reading -----------------------------------------------------------------------------------

  async list(userId: string, tripId: string): Promise<Run[]> {
    await this.store.owned(userId, tripId);
    const rows = await this.db
      .selectFrom('agent_runs')
      .selectAll()
      .where('trip_id', '=', tripId)
      .orderBy('seq')
      .execute();
    return rows.map(toRun);
  }

  async active(userId: string, tripId: string): Promise<Run | null> {
    await this.store.owned(userId, tripId);
    const row = await this.activeRow(this.db, tripId);
    return row ? toRun(row) : null;
  }

  private activeRow(db: Db | Tx, tripId: string): Promise<RunRow | undefined> {
    return db
      .selectFrom('agent_runs')
      .selectAll()
      .where('trip_id', '=', tripId)
      .where('status', 'in', ACTIVE)
      .executeTakeFirst();
  }

  private byRequest(db: Db | Tx, tripId: string, requestId: string): Promise<RunRow | undefined> {
    return db
      .selectFrom('agent_runs')
      .selectAll()
      .where('trip_id', '=', tripId)
      .where('request_id', '=', requestId)
      .executeTakeFirst();
  }

  private async owned(userId: string, runId: string): Promise<RunRow> {
    const row = await this.db
      .selectFrom('agent_runs')
      .innerJoin('trips', 'trips.id', 'agent_runs.trip_id')
      .selectAll('agent_runs')
      .where('agent_runs.id', '=', runId)
      .where('trips.owner_id', '=', userId)
      .executeTakeFirst();
    if (!row) throw notFound('This answer');
    return row;
  }

  async stream(
    userId: string,
    runId: string,
    afterSeq: number,
    signal: AbortSignal,
  ): Promise<AsyncGenerator<RunEvent>> {
    await this.owned(userId, runId);
    return this.events.follow(runId, afterSeq, signal);
  }

  // --- starting ----------------------------------------------------------------------------------

  async start(userId: string, tripId: string, message: Message): Promise<Run> {
    return this.units.run(async (unit) => {
      const trip = await this.store.lock(unit.tx, userId, tripId);
      return this.begin(unit, trip, message);
    });
  }

  /** Adds a run to a locked trip. It begins to work once the transaction is stored. */
  async begin(unit: Unit, trip: StoredTrip, message: Message): Promise<Run> {
    const { tx } = unit;
    const known = await this.byRequest(tx, trip.id, message.requestId);
    if (known) return toRun(known);
    if (await this.activeRow(tx, trip.id)) {
      throw new SnaptripError('CONFLICT', 'Koper is already working on this trip');
    }
    this.limits.take(`runs:${trip.ownerId}`, {
      max: this.config.limits.runsPerHour,
      perMs: HOUR_MS,
      message: 'You sent Koper a lot in the last hour. Take a break, or edit the plan by hand',
    });
    const row = await tx
      .insertInto('agent_runs')
      .values({
        id: this.runtime.id('run'),
        trip_id: trip.id,
        turn_id: this.runtime.id('turn'),
        request_id: message.requestId,
        kind: message.kind ?? 'message',
        status: 'running',
        prompt: message.prompt,
        scope: message.scope ? json(message.scope) : null,
        declined: message.declined ? json(message.declined) : null,
        resumes: message.resumes ?? null,
        turn_start: json(trip.doc),
        created_at: this.runtime.now(),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    unit.onCommit(() => this.launch(row, trip.ownerId));
    return toRun(row);
  }

  async stopAndSend(userId: string, runId: string, message: Message): Promise<Run> {
    const { trip_id: tripId } = await this.owned(userId, runId);
    const sent = await this.byRequest(this.db, tripId, message.requestId);
    if (sent) return toRun(sent);
    await this.stop(userId, runId);
    return this.start(userId, tripId, message);
  }

  /** Goes on with a run that a restart cut off. Pressed twice, it is still one run. */
  async resume(userId: string, runId: string): Promise<Run> {
    const old = await this.owned(userId, runId);
    if (old.status !== 'interrupted') {
      throw new SnaptripError('CONFLICT', 'Koper already finished this. Send a new message');
    }
    return this.start(userId, old.trip_id, {
      requestId: `resume:${old.id}`,
      prompt: old.prompt,
      scope: old.scope,
      kind: old.kind,
      ...(old.declined && { declined: old.declined }),
      resumes: old.id,
    });
  }

  /** Declines a proposal and looks for a way around it, in one step. */
  async adapt(userId: string, approvalId: string): Promise<Run> {
    return this.units.run(async (unit) => {
      const { trip, row } = await this.approvals.lock(unit.tx, userId, approvalId);
      if (row.status === 'approved') {
        throw new SnaptripError('CONFLICT', 'You already approved this change');
      }
      const run = await this.begin(unit, trip, {
        requestId: `adapt:${row.id}`,
        prompt: 'Work around it',
        kind: 'adapt',
        declined: row.ops,
      });
      if (row.status === 'pending') await this.approvals.mark(unit.tx, [row.id], 'rejected');
      return run;
    });
  }

  // --- ending ------------------------------------------------------------------------------------

  /** A run that has ended already is answered as it is: Stop can be pressed a moment too late. */
  async stop(userId: string, runId: string): Promise<Run> {
    const row = await this.owned(userId, runId);
    if (!ACTIVE.includes(row.status)) return toRun(row);
    const work = this.atWork.get(runId);
    if (work) {
      work.stop.abort();
      await work.done;
    } else await this.end(runId, { status: 'stopped' });
    return toRun(await this.owned(userId, runId));
  }

  /** Before a trip is deleted. */
  async stopFor(userId: string, tripId: string): Promise<void> {
    const run = await this.active(userId, tripId);
    if (run) await this.stop(userId, run.id);
  }

  private launch(row: RunRow, ownerId: string): void {
    const stop = new AbortController();
    const done = this.work(row, ownerId, stop.signal).catch((error: unknown) =>
      // The next start of the server closes it.
      this.logger.error('run could not be closed', error, { run: row.id }),
    );
    this.atWork.set(row.id, { stop, done });
    void done.finally(() => this.atWork.delete(row.id));
    if (this.closing) stop.abort();
  }

  private async work(row: RunRow, ownerId: string, stopped: AbortSignal): Promise<void> {
    const started = performance.now();
    const limit = AbortSignal.timeout(HARD_LIMIT_MS);
    const signal = AbortSignal.any([stopped, limit]);
    const turn = new Turn(row, ownerId, row.turn_start!, signal, {
      units: this.units,
      runtime: this.runtime,
      store: this.store,
      approvals: this.approvals,
      log: this.events,
    });
    // A provider that does not listen must not keep the traveler waiting for a stop.
    const aborted = new Promise<never>((_resolve, reject) => {
      const leave = () => reject(new TurnClosed());
      if (signal.aborted) leave();
      else signal.addEventListener('abort', leave, { once: true });
    });
    let ending: Ending;
    try {
      ending = {
        status: 'completed',
        finished: await Promise.race([this.agent.work(turn), aborted]),
      };
    } catch (error) {
      if (stopped.aborted) ending = { status: this.closing ? 'interrupted' : 'stopped' };
      else if (limit.aborted) {
        const late = 'This took too long. What is already in the plan is saved';
        ending = { status: 'failed', error: new SnaptripError('UPSTREAM_DEGRADED', late) };
      } else ending = { status: 'failed', error };
    }
    turn.close();
    await turn.settled();
    const { input, output } = turn.tokens;
    await this.end(row.id, ending, { input_tokens: input, output_tokens: output });
    this.logger.info('run ended', {
      run: row.id,
      kind: row.kind,
      status: ending.status,
      ms: Math.round(performance.now() - started),
      input_tokens: input,
      output_tokens: output,
    });
  }

  /** Status, time and the closing event are stored together. */
  private async end(
    runId: string,
    ending: Ending,
    usage: { input_tokens?: number; output_tokens?: number } = {},
  ): Promise<void> {
    await this.units.run(async (unit) => {
      const { tx } = unit;
      const found = await tx
        .selectFrom('agent_runs')
        .select('trip_id')
        .where('id', '=', runId)
        .executeTakeFirst();
      const trip = found && (await this.store.lockAny(tx, found.trip_id));
      if (!trip) return;
      const run = await tx
        .selectFrom('agent_runs')
        .selectAll()
        .where('id', '=', runId)
        .forUpdate()
        .executeTakeFirst();
      if (!run || run.ended_at) return;
      const receipt = await this.receiptOf(tx, run, trip.doc);
      await this.events.append(unit, runId, [this.closingEvent(ending, receipt)]);
      await tx
        .updateTable('agent_runs')
        .set({
          status: ending.status,
          ended_at: this.runtime.now(),
          turn_start: null,
          ...usage,
        })
        .where('id', '=', runId)
        .execute();
    });
  }

  /** The whole turn as one change, however many steps it took. */
  private async receiptOf(tx: Tx, run: RunRow, doc: TripDocument): Promise<StoredReceipt> {
    const log = await tx
      .selectFrom('trip_ops')
      .select('changes')
      .where('trip_id', '=', run.trip_id)
      .where('turn_id', '=', run.turn_id)
      .orderBy('seq')
      .execute();
    const live = emptyLiveContext(this.runtime.iso());
    const before = run.turn_start ?? doc;
    const changes = log.flatMap((entry) => entry.changes);
    return buildReceipt(before, doc, changes, live).stored;
  }

  private closingEvent(ending: Ending, receipt: StoredReceipt): EventBody {
    if (ending.status === 'failed') {
      const { body, known } = toApiError(ending.error);
      if (!known) this.logger.error('run failed', ending.error);
      const error = known ? body : { ...body, message: 'Koper stopped unexpectedly' };
      // The same words would only be refused again.
      return { type: 'run.error', data: { error, retryable: error.code !== 'VALIDATION' } };
    }
    const finished =
      ending.status === 'completed'
        ? ending.finished
        : { headline: cutShort(ending.status, receipt), suggestions: [] };
    return {
      type: 'run.finished',
      data: {
        status: ending.status,
        receipt,
        message: finished.headline,
        suggestions: finished.suggestions.slice(0, 2),
      },
    };
  }
}

function cutShort(status: 'stopped' | 'interrupted', receipt: StoredReceipt): string {
  const start = status === 'stopped' ? 'Stopped' : 'Koper was interrupted';
  if (receipt.changes.some((c) => c.entity === 'item')) {
    return `${start}. Everything already added is saved.`;
  }
  return receipt.changes.length ? `${start}. No stop was added yet.` : `${start}. Nothing changed.`;
}

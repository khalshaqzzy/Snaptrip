import {
  applyOps,
  buildReceipt,
  emptyLiveContext,
  type ApplyResult,
  type Approval,
  type StoredReceipt,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import type { Approvals } from '../approvals/approvals.js';
import { json } from '../core/db.js';
import type { Runtime } from '../core/runtime.js';
import type { Unit, Units } from '../core/unit.js';
import type { StoredTrip, TripStore } from '../trips/trip-store.js';
import type { EventBody, RunLog, RunRow } from './run-log.js';

/** The run was stopped, or the trip is gone. Work ends here without a word. */
export class TurnClosed extends Error {
  constructor() {
    super('This turn is over');
  }
}

export type EditOutcome =
  | { status: 'applied'; trip: TripDocument; receipt: StoredReceipt }
  | { status: 'held'; approval: Approval }
  | Exclude<ApplyResult, { status: 'applied' | 'needs_approval' }>;

export interface TurnParts {
  units: Units;
  runtime: Runtime;
  store: TripStore;
  approvals: Approvals;
  log: RunLog;
}

/**
 * One message at work: what the agent may read, and the only ways in which it can change the trip
 * or tell the traveler something. Each of them takes the lock on the trip for a moment and never
 * while a provider or a model is asked.
 */
export class Turn {
  readonly id: string;
  readonly turnId: string;
  readonly tripId: string;
  readonly prompt: string;
  readonly scope: RunRow['scope'];
  readonly kind: RunRow['kind'];
  readonly declined: TripOp[];
  readonly resumes: boolean;
  /** True once a change waits for the traveler. The turn then ends. */
  held = false;
  tokens = { input: 0, output: 0 };
  /** How often each tool was used, for the log. */
  readonly tools = new Map<string, number>();

  /** The version this turn has seen. A newer edit of the traveler wins over what it sends. */
  private seen = 0;
  private closed = false;
  /** Events are stored in the order they were sent, whoever waits for them. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    row: RunRow,
    readonly ownerId: string,
    private readonly turnStart: TripDocument,
    readonly signal: AbortSignal,
    private readonly parts: TurnParts,
  ) {
    this.id = row.id;
    this.turnId = row.turn_id;
    this.tripId = row.trip_id;
    this.prompt = row.prompt;
    this.scope = row.scope;
    this.kind = row.kind;
    this.declined = row.declined ?? [];
    this.resumes = row.resumes !== null;
  }

  /** The trip as it is now, shown to the agent with the edits the traveler made meanwhile. */
  async read(): Promise<StoredTrip> {
    const trip = await this.current();
    this.seen = trip.doc.version;
    return trip;
  }

  /** The same for the server's own work, so the agent's next edit is still judged by what it saw. */
  current(): Promise<StoredTrip> {
    return this.parts.store.owned(this.ownerId, this.tripId);
  }

  emit(...events: EventBody[]): Promise<void> {
    return this.inOrder((unit) => this.parts.log.append(unit, this.id, events));
  }

  /** Sends operations as the agent. What needs a yes is kept as a proposal instead. */
  edit(ops: TripOp[]): Promise<EditOutcome> {
    // What was known when this was asked for. A read that overtakes it must not make it look newer.
    const baseVersion = this.seen;
    return this.inOrder(async (unit): Promise<EditOutcome> => {
      if (this.held) {
        const message = 'A change is waiting for the traveler, so nothing else can change now';
        return { status: 'error', error: { code: 'CONFLICT', message } };
      }
      const { store, runtime, approvals, log } = this.parts;
      const trip = await this.lock(unit);
      const before = trip.doc;
      const mutationId = runtime.id('edit');
      const { result, receipt } = await store.apply(unit.tx, trip, ops, {
        actor: 'agent',
        turnId: this.turnId,
        mutationId,
        baseVersion,
        turnStart: this.turnStart,
        initialRemix: this.kind === 'remix',
      });
      if (result.status === 'applied') {
        const { version } = trip.doc;
        const data = { turnId: this.turnId, mutationId, version, receipt: receipt! };
        await log.append(unit, this.id, [{ type: 'ops.applied', data }]);
        return { status: 'applied', trip: trip.doc, receipt: receipt! };
      }
      if (result.status !== 'needs_approval') return result;
      const approval = await approvals.stage(
        unit.tx,
        trip,
        { id: this.id, turnId: this.turnId },
        ops,
        result,
      );
      const data = {
        approvalId: approval.id,
        reasons: approval.reasons,
        receipt: this.previewOf(before, ops),
      };
      await log.append(unit, this.id, [{ type: 'approval.requested', data }]);
      this.held = true;
      return { status: 'held', approval };
    });
  }

  /**
   * What the server itself found out, such as fares, together with the events that show it. The
   * answer can have taken a while, so `stillFits` judges it against the trip as it is now.
   */
  record(
    ops: TripOp[],
    events: EventBody[],
    stillFits: (now: TripDocument) => boolean,
  ): Promise<boolean> {
    return this.inOrder(async (unit) => {
      const trip = await this.lock(unit);
      if (!stillFits(trip.doc)) return false;
      if (ops.length) {
        const { result } = await this.parts.store.apply(unit.tx, trip, ops, {
          actor: 'system',
          mutationId: this.parts.runtime.id('edit'),
          baseVersion: trip.doc.version,
        });
        if (result.status !== 'applied') throw new Error(`Not recorded: ${result.status}`);
      }
      await this.parts.log.append(unit, this.id, events);
      return true;
    });
  }

  /** Remembers which stops of a copied trip were looked at, and why one was changed. */
  async noteRemix(itemIds: string[], reasons: Record<string, string> = {}): Promise<void> {
    await this.inOrder(async (unit) => {
      const trip = await this.lock(unit);
      if (!trip.remix) return;
      const known = itemIds.filter((id) => trip.remix!.originals[id] !== undefined);
      const remix = {
        ...trip.remix,
        checked: [...new Set([...trip.remix.checked, ...known])],
        reasons: { ...trip.remix.reasons, ...reasons },
      };
      await unit.tx
        .updateTable('trips')
        .set({ remix: json(remix) })
        .where('id', '=', trip.id)
        .execute();
    });
  }

  /** Nothing is accepted after this, however late a provider answers. */
  close(): void {
    this.closed = true;
  }

  private async lock(unit: Unit): Promise<StoredTrip> {
    const trip = await this.parts.store.lockAny(unit.tx, this.tripId);
    // Asked again with the lock in hand: a stop may have come while waiting for it.
    if (!trip || this.closed || this.signal.aborted) throw new TurnClosed();
    return trip;
  }

  private inOrder<T>(work: (unit: Unit) => Promise<T>): Promise<T> {
    const next = this.queue.then(() => {
      if (this.closed || this.signal.aborted) throw new TurnClosed();
      return this.parts.units.run(work);
    });
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Resolves when everything that was under way is stored or given up. */
  async settled(): Promise<void> {
    await this.queue;
  }

  private previewOf(before: TripDocument, ops: TripOp[]): StoredReceipt {
    const now = this.parts.runtime.iso();
    const preview = applyOps(before, ops, {
      actor: 'agent',
      turnId: this.turnId,
      mutationId: 'preview',
      baseVersion: before.version,
      now,
      newId: () => 'preview-day',
      approved: true,
    });
    const [after, changes] =
      preview.status === 'applied' ? [preview.doc, preview.changes] : [before, []];
    return buildReceipt(before, after, changes, emptyLiveContext(now)).stored;
  }
}

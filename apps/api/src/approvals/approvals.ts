import {
  aboutTheSame,
  hashOps,
  isApprovalStale,
  type Approval,
  type ApplyResult,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import type { Selectable } from 'kysely';
import { json, type Db, type Tx } from '../core/db.js';
import { notFound } from '../core/errors.js';
import { DAY_MS, type Runtime } from '../core/runtime.js';
import type { Database } from '../core/schema.js';
import type { Units } from '../core/unit.js';
import type { StoredTrip, TripStore } from '../trips/trip-store.js';

type Row = Selectable<Database['approvals']>;

/** Changes of the agent that wait for the traveler. */
export class Approvals {
  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly store: TripStore,
  ) {}

  /** Keeps a proposal of the agent. An older one about the same thing makes way for it. */
  async stage(
    tx: Tx,
    trip: StoredTrip,
    run: { id: string; turnId: string },
    ops: TripOp[],
    held: Extract<ApplyResult, { status: 'needs_approval' }>,
    /** The agent has more to do once this is answered. */
    workRemaining = false,
  ): Promise<Approval> {
    const open = await tx
      .selectFrom('approvals')
      .select(['id', 'targets'])
      .where('trip_id', '=', trip.id)
      .where('status', '=', 'pending')
      .execute();
    const replaced = open.filter((a) => aboutTheSame(a.targets, held.targets)).map((a) => a.id);
    if (replaced.length) await this.mark(tx, replaced, 'stale');
    const row = await tx
      .insertInto('approvals')
      .values({
        id: this.runtime.id('approval'),
        trip_id: trip.id,
        run_id: run.id,
        turn_id: run.turnId,
        status: 'pending',
        ops: json(ops),
        op_hash: held.opHash,
        targets: json(held.targets),
        reasons: json(held.reasons),
        work_remaining: workRemaining,
        created_at: this.runtime.now(),
        expires_at: this.runtime.after(DAY_MS),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    return toApproval(row);
  }

  async list(userId: string, tripId: string): Promise<Approval[]> {
    const { doc } = await this.store.owned(userId, tripId);
    const rows = await this.db
      .selectFrom('approvals')
      .selectAll()
      .where('trip_id', '=', tripId)
      .orderBy('seq')
      .execute();
    return rows.map((row) => toApproval({ ...row, status: this.statusNow(row, doc) }));
  }

  /** Trips with a proposal that can still be answered. */
  async pendingTrips(trips: StoredTrip[]): Promise<Set<string>> {
    const rows = await this.db
      .selectFrom('approvals')
      .select(['trip_id', 'status', 'targets', 'expires_at'])
      .where('status', '=', 'pending')
      .where(
        'trip_id',
        'in',
        trips.map((t) => t.id),
      )
      .execute();
    const docs = new Map(trips.map((t) => [t.id, t.doc]));
    return new Set(
      rows
        .filter((row) => this.statusNow(row, docs.get(row.trip_id)!) === 'pending')
        .map((row) => row.trip_id),
    );
  }

  /** Checked again at the moment of the answer: hash, what it touches, and how old it is. */
  async approve(userId: string, approvalId: string) {
    return this.answer(userId, approvalId, async (tx, trip, row) => {
      if (hashOps(row.ops) !== row.op_hash) return 'stale';
      const { result } = await this.store.apply(tx, trip, row.ops, {
        actor: 'agent',
        turnId: row.turn_id,
        mutationId: row.id,
        baseVersion: trip.doc.version,
        approved: true,
      });
      if (result.status !== 'applied' && result.status !== 'duplicate') return 'stale';
      // Taken back before, the turn now has something to take back again.
      await tx
        .updateTable('agent_runs')
        .set({ undone: null })
        .where('id', '=', row.run_id)
        .execute();
      return 'approved';
    });
  }

  async reject(userId: string, approvalId: string) {
    return this.answer(userId, approvalId, async () => 'rejected');
  }

  private async answer(
    userId: string,
    approvalId: string,
    decide: (tx: Tx, trip: StoredTrip, row: Row) => Promise<Approval['status']>,
  ): Promise<{ approval: Approval; trip: TripDocument }> {
    return this.units.run(async ({ tx }) => {
      const { trip, row } = await this.lock(tx, userId, approvalId);
      let status = this.statusNow(row, trip.doc);
      if (status === 'pending') status = await decide(tx, trip, row);
      if (status !== row.status) await this.mark(tx, [row.id], status);
      return { approval: toApproval({ ...row, status }), trip: trip.doc };
    });
  }

  /** The proposal with its trip, both held. The trip is taken first, as everywhere. */
  async lock(tx: Tx, userId: string, approvalId: string): Promise<{ trip: StoredTrip; row: Row }> {
    const found = await tx
      .selectFrom('approvals')
      .innerJoin('trips', 'trips.id', 'approvals.trip_id')
      .select('trip_id')
      .where('approvals.id', '=', approvalId)
      .where('owner_id', '=', userId)
      .executeTakeFirst();
    if (!found) throw notFound('This proposal');
    const trip = await this.store.lock(tx, userId, found.trip_id);
    const row = await tx
      .selectFrom('approvals')
      .selectAll()
      .where('id', '=', approvalId)
      .forUpdate()
      .executeTakeFirst();
    if (!row) throw notFound('This proposal');
    return { trip, row };
  }

  async mark(tx: Tx, ids: string[], status: Approval['status']): Promise<void> {
    await tx.updateTable('approvals').set({ status }).where('id', 'in', ids).execute();
  }

  statusNow(
    row: Pick<Row, 'status' | 'targets' | 'expires_at'>,
    doc: TripDocument,
  ): Approval['status'] {
    if (row.status !== 'pending') return row.status;
    if (row.expires_at <= this.runtime.now()) return 'expired';
    return isApprovalStale(doc, row.targets) ? 'stale' : 'pending';
  }
}

const toApproval = (row: Row): Approval => ({
  id: row.id,
  tripId: row.trip_id,
  runId: row.run_id,
  turnId: row.turn_id,
  status: row.status,
  ops: row.ops,
  opHash: row.op_hash,
  targets: row.targets,
  reasons: row.reasons,
  workRemaining: row.work_remaining,
  createdAt: row.created_at.toISOString(),
  expiresAt: row.expires_at.toISOString(),
});

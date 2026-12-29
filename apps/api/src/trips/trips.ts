import {
  buildReceipt,
  createTrip,
  emptyLiveContext,
  tripFromSetup,
  tripSummary,
  undo,
  SnaptripError,
  type MutationResult,
  type TripDocument,
  type TripOp,
  type TripSetup,
  type TripSummary,
  type UndoScope,
  type Wish,
} from '@snaptrip/shared';
import type { Approvals } from '../approvals/approvals.js';
import type { Db, Tx } from '../core/db.js';
import { json } from '../core/db.js';
import { notFound } from '../core/errors.js';
import type { Log } from '../core/log.js';
import type { Runtime } from '../core/runtime.js';
import type { UndoOutcome } from '../core/schema.js';
import type { Units } from '../core/unit.js';
import type { PrivateFiles } from '../media/files.js';
import type { Runs } from '../runs/runs.js';
import type { StoredWish } from '../runs/transcript.js';
import type { Stories } from '../stories/stories.js';
import { toMutationResult, type StoredTrip, type TripStore } from './trip-store.js';

const ACTIVE = ['queued', 'running'] as const;
const toWish = ({ id, text }: StoredWish): Wish => ({ id, text });

/** What a traveler does to their trips by hand. */
export class Trips {
  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly store: TripStore,
    private readonly approvals: Approvals,
    private readonly runs: Runs,
    private readonly stories: Stories,
    private readonly files: PrivateFiles,
    private readonly log: Log,
  ) {}

  async list(userId: string): Promise<TripSummary[]> {
    const trips = await this.store.all(userId);
    if (!trips.length) return [];
    const ids = trips.map((t) => t.id);
    const [pending, proofs, runs, published] = await Promise.all([
      this.approvals.pendingTrips(trips),
      this.db
        .selectFrom('booking_documents')
        .select(['trip_id', 'status'])
        .where('trip_id', 'in', ids)
        .where('status', '!=', 'discarded')
        .execute(),
      this.db
        .selectFrom('agent_runs')
        .select('trip_id')
        .where('trip_id', 'in', ids)
        .where('status', 'in', ACTIVE)
        .execute(),
      this.db
        .selectFrom('publications')
        .select(['trip_id', 'slug'])
        .where('trip_id', 'in', ids)
        .where('state', '=', 'published_public')
        .execute(),
    ]);
    return trips.map(({ id, doc, updatedAt }) => {
      const files = proofs.filter((p) => p.trip_id === id);
      return tripSummary(doc, {
        updatedAt,
        publishedSlug: published.find((p) => p.trip_id === id)?.slug ?? null,
        proofCount: files.length,
        pendingApproval: pending.has(id),
        pendingProof: files.some((p) => p.status === 'pending_confirmation'),
        running: runs.some((r) => r.trip_id === id),
      });
    });
  }

  async get(userId: string, tripId: string): Promise<TripDocument> {
    return (await this.store.owned(userId, tripId)).doc;
  }

  async create(userId: string, requestId: string, setup: TripSetup | null): Promise<TripDocument> {
    return this.units.run(async ({ tx }) => (await this.add(tx, userId, requestId, setup)).doc);
  }

  /** Part of a larger transaction, such as claiming a request made before signing in. */
  async add(
    tx: Tx,
    userId: string,
    requestId: string,
    setup: TripSetup | null,
  ): Promise<StoredTrip> {
    return this.store.create(tx, userId, requestId, (id) => {
      const ids = { id, mutationId: requestId, newId: () => this.runtime.id('day') };
      return { doc: setup ? tripFromSetup(setup, ids) : createTrip(ids) };
    });
  }

  async edit(
    userId: string,
    input: { tripId: string; clientMutationId: string; baseVersion: number; ops: TripOp[] },
  ): Promise<MutationResult> {
    if (input.ops.some((op) => op.type === 'upsert_booking' && op.fromProof)) {
      throw new SnaptripError('VALIDATION', 'Confirm a booking file from its review');
    }
    return this.units.run(async ({ tx }) => {
      const trip = await this.store.lock(tx, userId, input.tripId);
      const applied = await this.store.apply(tx, trip, input.ops, {
        actor: 'user',
        mutationId: input.clientMutationId,
        baseVersion: input.baseVersion,
      });
      return toMutationResult(trip, applied);
    });
  }

  async undo(userId: string, tripId: string, scope: UndoScope, mutationId: string) {
    return this.units.run(async ({ tx }) => {
      const trip = await this.store.lock(tx, userId, tripId);
      const before = await tx
        .selectFrom('trip_ops')
        .select('outcome')
        .where('trip_id', '=', tripId)
        .where('mutation_id', '=', mutationId)
        .executeTakeFirst();
      const outcome = before
        ? (before.outcome ?? this.nothing(trip.doc))
        : await this.takeBack(tx, trip, scope, mutationId);
      return {
        trip: trip.doc,
        receipt: outcome.receipt,
        revertedCount: outcome.reverted,
        keptCount: outcome.kept,
      };
    });
  }

  private async takeBack(
    tx: Tx,
    trip: StoredTrip,
    scope: UndoScope,
    mutationId: string,
  ): Promise<UndoOutcome> {
    let log = tx.selectFrom('trip_ops').select('changes').where('trip_id', '=', trip.id);
    log =
      scope.kind === 'turn'
        ? log.where('turn_id', '=', scope.turnId)
        : log.where('mutation_id', '=', scope.mutationId);
    const entries = await log.orderBy('seq').execute();
    if (!entries.length) {
      // A turn that changed nothing is known all the same.
      if (scope.kind === 'turn' && (await this.hasTurn(tx, trip.id, scope.turnId))) {
        await this.dropWishes(tx, trip.id, (wish) => wish.turnId === scope.turnId);
        return this.nothing(trip.doc);
      }
      throw notFound('This change');
    }
    const before = trip.doc;
    const done = undo(
      before,
      entries.flatMap((e) => e.changes),
      scope,
      { mutationId, newId: () => this.runtime.id('day') },
    );
    const live = emptyLiveContext(this.runtime.iso());
    const outcome: UndoOutcome = {
      receipt: buildReceipt(before, done.doc, done.changes, live).stored,
      reverted: done.reverted.length,
      kept: done.kept.length,
    };
    await this.store.write(tx, trip, done.doc, {
      kind: 'undo',
      actor: 'user',
      mutationId,
      turnId: null,
      ops: [],
      changes: done.changes,
      outcome,
    });
    if (scope.kind === 'turn') {
      await this.dropWishes(tx, trip.id, (wish) => wish.turnId === scope.turnId);
      // Pressed again, the answer keeps what the first time did.
      await tx
        .updateTable('agent_runs')
        .set({ undone: json({ reverted: outcome.reverted, kept: outcome.kept }) })
        .where('trip_id', '=', trip.id)
        .where('turn_id', '=', scope.turnId)
        .where('undone', 'is', null)
        .execute();
    }
    return outcome;
  }

  async wishes(userId: string, tripId: string): Promise<Wish[]> {
    await this.store.owned(userId, tripId);
    const row = await this.db
      .selectFrom('trips')
      .select('wishes')
      .where('id', '=', tripId)
      .executeTakeFirst();
    return (row?.wishes ?? []).map(toWish);
  }

  async forgetWish(userId: string, tripId: string, wishId: string): Promise<Wish[]> {
    return this.units.run(async ({ tx }) => {
      await this.store.lock(tx, userId, tripId);
      return (await this.dropWishes(tx, tripId, (wish) => wish.id === wishId)).map(toWish);
    });
  }

  /** The trip is locked. */
  private async dropWishes(
    tx: Tx,
    tripId: string,
    gone: (wish: StoredWish) => boolean,
  ): Promise<StoredWish[]> {
    const { wishes } = await tx
      .selectFrom('trips')
      .select('wishes')
      .where('id', '=', tripId)
      .executeTakeFirstOrThrow();
    const left = wishes.filter((wish) => !gone(wish));
    if (left.length < wishes.length) {
      await tx
        .updateTable('trips')
        .set({ wishes: json(left) })
        .where('id', '=', tripId)
        .execute();
    }
    return left;
  }

  private async hasTurn(tx: Tx, tripId: string, turnId: string): Promise<boolean> {
    const run = await tx
      .selectFrom('agent_runs')
      .select('id')
      .where('trip_id', '=', tripId)
      .where('turn_id', '=', turnId)
      .executeTakeFirst();
    return run !== undefined;
  }

  private nothing(doc: TripDocument): UndoOutcome {
    const { stored } = buildReceipt(doc, doc, [], emptyLiveContext(this.runtime.iso()));
    return { receipt: stored, reverted: 0, kept: 0 };
  }

  /**
   * Stops the run at work, takes the public page offline and removes the trip. Its other rows
   * and its files go with it; a public story does not, so forgetting it here would fail.
   */
  async remove(userId: string, tripId: string): Promise<void> {
    await this.units.run(async (unit) => {
      await this.store.lock(unit.tx, userId, tripId);
      await this.runs.abandon(unit, tripId);
      await this.stories.withdrawOf(unit, tripId);
      await unit.tx.deleteFrom('trips').where('id', '=', tripId).execute();
      // What the disk does not delete now, the sweeper finds later.
      unit.onCommit(() => {
        this.files.removeTrip(tripId).catch((error: unknown) => {
          this.log.error('files of a deleted trip left', error);
        });
      });
    });
  }
}

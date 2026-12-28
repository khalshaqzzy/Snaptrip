import {
  applyOps,
  buildReceipt,
  emptyLiveContext,
  type ApplyContext,
  type ApplyResult,
  type Booking,
  type Change,
  type MutationResult,
  type RemixOrigin,
  type StoredReceipt,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import type { SelectQueryBuilder } from 'kysely';
import { json, type Db, type Tx } from '../core/db.js';
import { notFound } from '../core/errors.js';
import type { Runtime } from '../core/runtime.js';
import type { Database, UndoOutcome } from '../core/schema.js';

export interface StoredTrip {
  id: string;
  ownerId: string;
  doc: TripDocument;
  remix: RemixOrigin | null;
  updatedAt: string;
}

export type Mutation = Omit<ApplyContext, 'now' | 'newId'>;
export interface Applied {
  result: ApplyResult;
  /** What changed in the plan; null unless the operations were applied. */
  receipt: StoredReceipt | null;
}

/** Reads and writes trips. Every change of a trip goes through `apply` or `write` below. */
export class TripStore {
  constructor(
    private readonly db: Db,
    private readonly runtime: Runtime,
  ) {}

  /** A trip of someone else is answered like one that does not exist. */
  async owned(userId: string, tripId: string, db: Db | Tx = this.db): Promise<StoredTrip> {
    const trip = await this.find(db.selectFrom('trips').where('id', '=', tripId));
    if (trip?.ownerId !== userId) throw notFound('This trip');
    return trip;
  }

  /** The same, holding the trip until the transaction ends. */
  async lock(tx: Tx, userId: string, tripId: string): Promise<StoredTrip> {
    const trip = await this.find(
      tx.selectFrom('trips').where('id', '=', tripId).where('owner_id', '=', userId).forUpdate(),
    );
    if (!trip) throw notFound('This trip');
    return trip;
  }

  /** For work of the server on a trip whose owner is known already. */
  async lockAny(tx: Tx, tripId: string): Promise<StoredTrip | null> {
    return this.find(tx.selectFrom('trips').where('id', '=', tripId).forUpdate());
  }

  async byRequest(db: Db | Tx, userId: string, requestId: string): Promise<StoredTrip | null> {
    return this.find(
      db.selectFrom('trips').where('owner_id', '=', userId).where('request_id', '=', requestId),
    );
  }

  async all(userId: string): Promise<StoredTrip[]> {
    const rows = await this.db
      .selectFrom('trips')
      .select(COLUMNS)
      .where('owner_id', '=', userId)
      .orderBy('updated_at', 'desc')
      .orderBy('id')
      .execute();
    return rows.map(toTrip);
  }

  private async find(
    query: SelectQueryBuilder<Database, 'trips', unknown>,
  ): Promise<StoredTrip | null> {
    const row = await query.select(COLUMNS).executeTakeFirst();
    return row ? toTrip(row) : null;
  }

  /** Adds a trip, or returns the one that this request made before. */
  async create(
    tx: Tx,
    userId: string,
    requestId: string,
    make: (id: string) => { doc: TripDocument; remix?: RemixOrigin },
  ): Promise<StoredTrip> {
    const id = this.runtime.id('trip');
    const { doc, remix = null } = make(id);
    const now = this.runtime.now();
    const added = await tx
      .insertInto('trips')
      .values({
        id,
        owner_id: userId,
        request_id: requestId,
        doc: json(doc),
        version: doc.version,
        remix: remix && json(remix),
        created_at: now,
        updated_at: now,
      })
      .onConflict((c) => c.columns(['owner_id', 'request_id']).doNothing())
      .returning(COLUMNS)
      .executeTakeFirst();
    if (added) {
      await this.indexBookings(tx, id, {}, doc.bookings);
      return toTrip(added);
    }
    return (await this.byRequest(tx, userId, requestId))!;
  }

  /** Runs operations through the shared engine and stores the outcome. `trip` must be locked. */
  async apply(tx: Tx, trip: StoredTrip, ops: TripOp[], mutation: Mutation): Promise<Applied> {
    const before = trip.doc;
    if (await this.wasApplied(tx, trip.id, mutation.mutationId)) {
      return { result: { status: 'duplicate', doc: before }, receipt: null };
    }
    const now = this.runtime.iso();
    const result = applyOps(before, ops, {
      ...mutation,
      now,
      newId: () => this.runtime.id('day'),
    });
    if (result.status !== 'applied') return { result, receipt: null };
    const size = json(result.doc).length;
    if (size > MAX_TRIP_CHARS && size > json(before).length) {
      const error = {
        code: 'VALIDATION' as const,
        message: 'This trip is full. Remove something first',
      };
      return { result: { status: 'error', error }, receipt: null };
    }
    await this.write(tx, trip, result.doc, {
      kind: 'edit',
      actor: mutation.actor,
      mutationId: mutation.mutationId,
      turnId: mutation.turnId ?? null,
      ops,
      changes: result.changes,
    });
    // No question to Google for a receipt that is stored: it may not hold the answer anyway.
    const { stored } = buildReceipt(before, result.doc, result.changes, emptyLiveContext(now));
    return { result, receipt: stored };
  }

  /** Stores a new version with its entry in the log, which undo needs. */
  async write(
    tx: Tx,
    trip: StoredTrip,
    doc: TripDocument,
    entry: {
      kind: 'edit' | 'undo';
      actor: 'user' | 'agent' | 'system';
      mutationId: string;
      turnId: string | null;
      ops: TripOp[];
      changes: Change[];
      outcome?: UndoOutcome;
    },
  ): Promise<void> {
    const now = this.runtime.now();
    await tx
      .updateTable('trips')
      .set({ doc: json(doc), version: doc.version, updated_at: now })
      .where('id', '=', trip.id)
      .execute();
    await tx
      .insertInto('trip_ops')
      .values({
        trip_id: trip.id,
        mutation_id: entry.mutationId,
        kind: entry.kind,
        actor: entry.actor,
        turn_id: entry.turnId,
        version: doc.version,
        ops: json(entry.ops),
        changes: json(entry.changes),
        outcome: entry.outcome ? json(entry.outcome) : null,
        created_at: now,
      })
      .execute();
    if (entry.changes.some((c) => c.entity === 'booking')) {
      await this.indexBookings(tx, trip.id, trip.doc.bookings, doc.bookings);
    }
    trip.doc = doc;
    trip.updatedAt = now.toISOString();
  }

  /** The list of recent ids in the trip is short, so the log decides. */
  async wasApplied(tx: Db | Tx, tripId: string, mutationId: string): Promise<boolean> {
    const found = await tx
      .selectFrom('trip_ops')
      .select('mutation_id')
      .where('trip_id', '=', tripId)
      .where('mutation_id', '=', mutationId)
      .executeTakeFirst();
    return found !== undefined;
  }

  private async indexBookings(
    tx: Tx,
    tripId: string,
    before: Record<string, Booking>,
    after: Record<string, Booking>,
  ): Promise<void> {
    if (Object.keys(before).length) {
      await tx.deleteFrom('bookings').where('trip_id', '=', tripId).execute();
    }
    const rows = Object.values(after).map((b) => ({
      trip_id: tripId,
      booking_id: b.id,
      category: b.category,
      payment_status: b.paymentStatus,
      price_source: b.priceSource,
      amount_idr: b.amountIdr,
      document_id: b.documentId,
    }));
    if (rows.length) await tx.insertInto('bookings').values(rows).execute();
  }
}

/** Many times a full trip of two weeks. Every edit reads and writes the whole document. */
const MAX_TRIP_CHARS = 1_000_000;
const COLUMNS = ['id', 'owner_id', 'doc', 'remix', 'updated_at'] as const;
const toTrip = (row: {
  id: string;
  owner_id: string;
  doc: TripDocument;
  remix: RemixOrigin | null;
  updated_at: Date;
}): StoredTrip => ({
  id: row.id,
  ownerId: row.owner_id,
  doc: row.doc,
  remix: row.remix,
  updatedAt: row.updated_at.toISOString(),
});

/** The answer to an edit the traveler made. */
export function toMutationResult(trip: StoredTrip, { result, receipt }: Applied): MutationResult {
  switch (result.status) {
    case 'applied':
      return {
        status: 'applied',
        trip: trip.doc,
        receipt: receipt!,
        notices: result.notices,
      };
    case 'duplicate':
      return { status: 'duplicate', trip: trip.doc };
    case 'conflict':
      return { status: 'conflict', trip: trip.doc, conflicts: result.conflicts };
    case 'error':
      return { status: 'error', error: result.error };
    case 'needs_approval':
      throw new Error('Edits of the traveler are never held back');
  }
}

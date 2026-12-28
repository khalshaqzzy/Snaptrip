import type { OnApplicationBootstrap } from '@nestjs/common';
import {
  detachDocumentOps,
  matchProofItems,
  proofConfirmOps,
  SnaptripError,
  type EndpointInput,
  type EndpointRegistry,
  type MutationResult,
  type Proof,
  type TripDocument,
} from '@snaptrip/shared';
import type { Selectable } from 'kysely';
import type { Reader } from '../ai/reader.js';
import { sha256 } from '../core/crypto.js';
import { json, type Db } from '../core/db.js';
import { notFound } from '../core/errors.js';
import type { Log } from '../core/log.js';
import { DAY_MS, MINUTE_MS, type Runtime } from '../core/runtime.js';
import type { Database } from '../core/schema.js';
import type { Units } from '../core/unit.js';
import type { Places } from '../maps/places.js';
import type { PrivateFiles } from '../media/files.js';
import { problemOf, typeOf } from '../media/inspect.js';
import { toMutationResult, type TripStore } from '../trips/trip-store.js';
import { readBookings } from './extract.js';

type Row = Selectable<Database['booking_documents']>;
type Confirm = EndpointInput<(typeof EndpointRegistry)['proofs']['confirm']>;

const MOST_FILES = 60;
/** Reading takes a minute at most. What still says so later was cut off. */
const STUCK_MS = 5 * MINUTE_MS;

/** Booking files: kept private, read once, and turned into a booking only by the traveler. */
export class Proofs implements OnApplicationBootstrap {
  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly log: Log,
    private readonly store: TripStore,
    private readonly files: PrivateFiles,
    private readonly reader: Reader,
    private readonly places: Places,
  ) {}

  /** A restart ends every reading under way. The file is still there to look at. */
  async onApplicationBootstrap(): Promise<void> {
    await this.giveUp(this.runtime.now()).catch((error: unknown) =>
      this.log.error('files not recovered', error),
    );
  }

  private async giveUp(before: Date): Promise<void> {
    await this.db
      .updateTable('booking_documents')
      .set({ status: 'failed', failure: 'UNREADABLE' })
      .where('status', '=', 'extracting')
      .where('created_at', '<', before)
      .execute();
  }

  async upload(
    userId: string,
    tripId: string,
    fileName: string,
    bytes: Uint8Array,
  ): Promise<Proof> {
    await this.store.owned(userId, tripId);
    const type = typeOf(bytes);
    const failure = type ? await problemOf(bytes, type) : 'UNSUPPORTED';
    if (!failure && !this.reader.ready) throw cannotRead();
    const id = this.runtime.id('proof');
    // What is not a picture or a PDF is not kept at all.
    if (type) await this.files.write('proofs', tripId, id, bytes);
    const row = await this.keep(userId, {
      id,
      trip_id: tripId,
      file_name: fileName,
      mime_type: type ?? 'application/octet-stream',
      sha256: sha256(bytes),
      status: failure ? 'failed' : 'extracting',
      failure,
    }).catch(async (error: unknown) => {
      await this.files.remove('proofs', tripId, id);
      throw error;
    });
    if (failure || !type) return toProof(row);

    try {
      const extraction = await readBookings(this.reader, bytes, type, userId, (fields) =>
        this.log.warn('answer about a file does not fit', { fields }),
      );
      const { doc } = await this.store.owned(userId, tripId);
      const found = extraction.bookings.length > 0;
      return toProof(
        await this.set(id, {
          status: found ? 'pending_confirmation' : 'failed',
          failure: found ? null : 'UNREADABLE',
          extraction: found ? json(extraction) : null,
          matches: json(extraction.bookings.map((booking) => matchProofItems(doc, booking))),
        }),
      );
    } catch (error) {
      // Nothing is wrong with the file, so it is not kept as one that cannot be read.
      await this.drop({ id, trip_id: tripId });
      if (error instanceof SnaptripError) throw error;
      this.log.error('file not read', error);
      throw cannotRead();
    }
  }

  private keep(
    userId: string,
    file: Pick<Row, 'id' | 'trip_id' | 'file_name' | 'mime_type' | 'sha256' | 'status' | 'failure'>,
  ): Promise<Row> {
    return this.units.run(async ({ tx }) => {
      await this.store.lock(tx, userId, file.trip_id);
      const others = await tx
        .selectFrom('booking_documents')
        .select(['file_name', 'sha256', 'status'])
        .where('trip_id', '=', file.trip_id)
        .orderBy('seq')
        .execute();
      if (others.length >= MOST_FILES) {
        throw new SnaptripError('VALIDATION', 'This trip has too many files. Delete one first');
      }
      const twin = others.find((o) => o.sha256 === file.sha256 && o.status !== 'discarded');
      return tx
        .insertInto('booking_documents')
        .values({
          ...file,
          matches: json([]),
          duplicate_of: twin?.file_name ?? null,
          created_at: this.runtime.now(),
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    });
  }

  private async set(
    id: string,
    change: {
      status: Row['status'];
      failure: Row['failure'];
      extraction: string | null;
      matches: string;
    },
  ): Promise<Row> {
    const row = await this.db
      .updateTable('booking_documents')
      .set(change)
      .where('id', '=', id)
      // Discarded or deleted while it was read.
      .where('status', '=', 'extracting')
      .returningAll()
      .executeTakeFirst();
    if (!row) throw notFound('This file');
    return row;
  }

  async list(userId: string, tripId: string): Promise<Proof[]> {
    await this.store.owned(userId, tripId);
    const rows = await this.db
      .selectFrom('booking_documents')
      .selectAll()
      .where('trip_id', '=', tripId)
      .orderBy('seq')
      .execute();
    return rows.map(toProof);
  }

  /** Where the hotel of a file is, so the rides to it are known. Without an answer it has no pin yet. */
  private async hotelOnMap(userId: string, tripId: string, input: Confirm): Promise<string | null> {
    const row = await this.db
      .selectFrom('booking_documents')
      .select('extraction')
      .where('id', '=', input.proofId)
      .executeTakeFirst();
    const booking = row?.extraction?.bookings[input.bookingIndex];
    if (!booking?.stay || !booking.provider) return null;
    const { doc } = await this.store.owned(userId, tripId);
    const cities = doc.brief.destinations.value;
    const found = await this.places.byName(booking.provider, await this.places.around(doc), cities);
    return found.ok ? found.value : null;
  }

  async confirm(userId: string, input: Confirm): Promise<MutationResult> {
    const { trip_id: tripId } = await this.owned(userId, input.proofId);
    const placeId = await this.hotelOnMap(userId, tripId, input);
    return this.units.run(async ({ tx }) => {
      const trip = await this.store.lock(tx, userId, tripId);
      if (await this.store.wasApplied(tx, tripId, input.clientMutationId)) {
        return { status: 'duplicate', trip: trip.doc };
      }
      const row = await tx
        .selectFrom('booking_documents')
        .selectAll()
        .where('id', '=', input.proofId)
        .forUpdate()
        .executeTakeFirst();
      const booking = row?.extraction?.bookings[input.bookingIndex];
      if (row?.status !== 'pending_confirmation' || !booking) {
        throw new SnaptripError('CONFLICT', 'This booking file is not waiting for review');
      }
      const missing = input.itemIds?.some((itemId) => !trip.doc.items[itemId]);
      if (missing) throw notFound('This stop');
      const ops = proofConfirmOps(trip.doc, booking, {
        paymentStatus: input.paymentStatus,
        itemIds: input.itemIds,
        amountIdr: input.amountIdr,
        documentId: row.id,
        newId: () => this.runtime.id('item'),
        placeId,
      });
      const applied = await this.store.apply(tx, trip, ops, {
        actor: 'user',
        mutationId: input.clientMutationId,
        baseVersion: input.baseVersion,
      });
      const isLast = input.bookingIndex === row.extraction!.bookings.length - 1;
      if (applied.result.status === 'applied') {
        await tx
          .updateTable('booking_documents')
          // A booking points to it now. It waits a full day again once that ends.
          .set({ released_at: null, was_linked: true, ...(isLast && { status: 'confirmed' }) })
          .where('id', '=', row.id)
          .execute();
      }
      return toMutationResult(trip, applied);
    });
  }

  /**
   * Leaves out what was not confirmed yet. A file that a booking of the plan came from stays with the
   * trip, so it can still be opened and deleted. Asked twice, the answer is the same.
   */
  async discard(userId: string, proofId: string): Promise<Proof> {
    const known = await this.owned(userId, proofId);
    const booking = await this.db
      .selectFrom('bookings')
      .select('booking_id')
      .where('document_id', '=', proofId)
      .executeTakeFirst();
    const row = await this.db
      .updateTable('booking_documents')
      .set({ status: booking ? 'confirmed' : 'discarded' })
      .where('id', '=', proofId)
      .where('status', '!=', 'confirmed')
      .returningAll()
      .executeTakeFirst();
    return toProof(row ?? { ...known, status: 'confirmed' });
  }

  async file(
    userId: string,
    proofId: string,
  ): Promise<{ mimeType: string; bytes: Uint8Array<ArrayBuffer> }> {
    const row = await this.owned(userId, proofId);
    const bytes = await this.files.read('proofs', row.trip_id, row.id);
    if (!bytes) throw notFound('This file');
    return { mimeType: row.mime_type, bytes: new Uint8Array(bytes) };
  }

  /** For good and at once. The bookings made from it stay as they were confirmed. */
  async remove(userId: string, proofId: string): Promise<TripDocument> {
    const { trip_id: tripId } = await this.owned(userId, proofId);
    const doc = await this.units.run(async ({ tx }) => {
      const trip = await this.store.lock(tx, userId, tripId);
      const ops = detachDocumentOps(trip.doc, proofId);
      if (ops.length) {
        const { result } = await this.store.apply(tx, trip, ops, {
          actor: 'user',
          mutationId: this.runtime.id('edit'),
          baseVersion: trip.doc.version,
        });
        if (result.status !== 'applied') throw new Error(`File not detached: ${result.status}`);
      }
      await tx.deleteFrom('booking_documents').where('id', '=', proofId).execute();
      return trip.doc;
    });
    await this.files.remove('proofs', tripId, proofId);
    return doc;
  }

  private async owned(userId: string, proofId: string): Promise<Row> {
    const row = await this.db
      .selectFrom('booking_documents')
      .innerJoin('trips', 'trips.id', 'booking_documents.trip_id')
      .selectAll('booking_documents')
      .where('booking_documents.id', '=', proofId)
      .where('trips.owner_id', '=', userId)
      .executeTakeFirst();
    if (!row) throw notFound('This file');
    return row;
  }

  private async drop(row: Pick<Row, 'id' | 'trip_id'>): Promise<void> {
    await this.db.deleteFrom('booking_documents').where('id', '=', row.id).execute();
    await this.files.remove('proofs', row.trip_id, row.id);
  }

  /**
   * Deletes files a day after nothing needs them any more: never confirmed, or no booking points to
   * them. That day is the time in which an undo can bring such a booking back.
   */
  async sweep(): Promise<void> {
    await this.giveUp(this.runtime.after(-STUCK_MS));
    const old = this.runtime.after(-DAY_MS);
    const linked = this.db
      .selectFrom('bookings')
      .select('document_id')
      .where('document_id', 'is not', null);
    await this.db
      .updateTable('booking_documents')
      .set({ released_at: null })
      .where('released_at', 'is not', null)
      .where('id', 'in', linked)
      .execute();
    await this.db
      .updateTable('booking_documents')
      .set((eb) => ({
        // One that no booking ever pointed to has waited since it came.
        released_at: eb
          .case()
          .when('was_linked', '=', true)
          .then(this.runtime.now())
          .else(eb.ref('created_at'))
          .end(),
      }))
      .where('released_at', 'is', null)
      .where('id', 'not in', linked)
      .execute();
    const gone = await this.db
      .selectFrom('booking_documents')
      .select(['id', 'trip_id'])
      .where('released_at', '<', old)
      .execute();
    for (const row of gone) await this.drop(row);
  }
}

const cannotRead = () =>
  new SnaptripError(
    'UPSTREAM_DEGRADED',
    'Files cannot be read right now. Try again later, or enter the booking by hand',
  );

const toProof = (row: Row): Proof => ({
  id: row.id,
  tripId: row.trip_id,
  fileName: row.file_name,
  status: row.status,
  failure: row.failure,
  extraction: row.extraction,
  matches: row.matches,
  duplicateOf: row.duplicate_of,
});

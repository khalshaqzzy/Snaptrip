import {
  SnaptripError,
  type DraftPhoto,
  type EndpointInput,
  type EndpointRegistry,
} from '@snaptrip/shared';
import type { Selectable } from 'kysely';
import sharp from 'sharp';
import type { Db, Tx } from '../core/db.js';
import { notFound } from '../core/errors.js';
import { DAY_MS, type Runtime } from '../core/runtime.js';
import type { Database } from '../core/schema.js';
import type { Units } from '../core/unit.js';
import type { TripStore } from '../trips/trip-store.js';
import type { PrivateFiles } from './files.js';
import { MAX_PIXELS, typeOf } from './inspect.js';

type Row = Selectable<Database['draft_photos']>;
type Change = Omit<EndpointInput<(typeof EndpointRegistry)['photos']['update']>, 'photoId'>;

export const MOST_PHOTOS = 20;
const LONGEST_SIDE = 2_000;

/** Pictures for a story that is not published. They stay private until it is. */
export class Photos {
  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly store: TripStore,
    private readonly files: PrivateFiles,
  ) {}

  async list(userId: string, tripId: string): Promise<DraftPhoto[]> {
    await this.store.owned(userId, tripId);
    return (await this.of(this.db, tripId)).map(toPhoto);
  }

  /** Every photo of a trip that was not removed, oldest first. */
  of(db: Db | Tx, tripId: string): Promise<Row[]> {
    return db
      .selectFrom('draft_photos')
      .selectAll()
      .where('trip_id', '=', tripId)
      .where('removed_at', 'is', null)
      .orderBy('seq')
      .execute();
  }

  async upload(
    userId: string,
    tripId: string,
    fileName: string,
    bytes: Uint8Array,
  ): Promise<DraftPhoto> {
    await this.store.owned(userId, tripId);
    const clean = await reencoded(bytes);
    const id = this.runtime.id('photo');
    await this.files.write('story-drafts', tripId, id, clean.bytes);
    try {
      return await this.units.run(async ({ tx }) => {
        await this.store.lock(tx, userId, tripId);
        const others = await this.of(tx, tripId);
        if (others.length >= MOST_PHOTOS) throw full();
        const row = await tx
          .insertInto('draft_photos')
          .values({
            id,
            trip_id: tripId,
            file_name: fileName,
            is_cover: others.length === 0,
            had_metadata: clean.hadMetadata,
            created_at: this.runtime.now(),
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        return toPhoto(row);
      });
    } catch (error) {
      await this.files.remove('story-drafts', tripId, id);
      throw error;
    }
  }

  async update(userId: string, photoId: string, change: Change): Promise<DraftPhoto> {
    return this.change(userId, photoId, async (tx, row, items) => {
      if (row.removed_at) throw notFound('This photo');
      const { itemId, caption, isCover } = change;
      if (itemId && !items.has(itemId)) throw notFound('This stop');
      if (isCover) await this.clearCover(tx, row.trip_id);
      const set = {
        ...(itemId !== undefined && { item_id: itemId }),
        ...(caption !== undefined && { caption }),
        ...(isCover !== undefined && { is_cover: isCover }),
      };
      if (!Object.keys(set).length) return toPhoto(row);
      const saved = await tx
        .updateTable('draft_photos')
        .set(set)
        .where('id', '=', photoId)
        .returningAll()
        .executeTakeFirstOrThrow();
      return toPhoto(saved);
    });
  }

  async remove(userId: string, photoId: string): Promise<void> {
    await this.change(userId, photoId, async (tx, row) => {
      if (row.removed_at) return;
      await tx
        .updateTable('draft_photos')
        .set({ removed_at: this.runtime.now() })
        .where('id', '=', photoId)
        .execute();
      const [next] = await this.of(tx, row.trip_id);
      if (!row.is_cover || !next) return;
      await tx
        .updateTable('draft_photos')
        .set({ is_cover: true })
        .where('id', '=', next.id)
        .execute();
    });
  }

  /** The removed one was the cover if it says so: that is kept while it is away. */
  async restore(userId: string, photoId: string): Promise<DraftPhoto[]> {
    return this.change(userId, photoId, async (tx, row) => {
      if (row.removed_at) {
        const others = await this.of(tx, row.trip_id);
        if (others.length >= MOST_PHOTOS) throw full();
        if (row.is_cover) await this.clearCover(tx, row.trip_id);
        await tx
          .updateTable('draft_photos')
          .set({ removed_at: null, is_cover: row.is_cover || !others.length })
          .where('id', '=', photoId)
          .execute();
      }
      return (await this.of(tx, row.trip_id)).map(toPhoto);
    });
  }

  /** The picture itself, for its owner only. */
  async preview(userId: string, photoId: string): Promise<Buffer> {
    const row = await this.owned(this.db, userId, photoId);
    const bytes = await this.files.read('story-drafts', row.trip_id, row.id);
    if (!bytes) throw notFound('This photo');
    return bytes;
  }

  /** One change at a time per trip, so there is never a second cover. */
  private change<T>(
    userId: string,
    photoId: string,
    work: (tx: Tx, row: Row, items: Set<string>) => Promise<T>,
  ): Promise<T> {
    return this.units.run(async ({ tx }) => {
      const { trip_id: tripId } = await this.owned(tx, userId, photoId);
      const trip = await this.store.lock(tx, userId, tripId);
      const row = await this.owned(tx, userId, photoId);
      return work(tx, row, new Set(Object.keys(trip.doc.items)));
    });
  }

  private async owned(db: Db | Tx, userId: string, photoId: string): Promise<Row> {
    const row = await db
      .selectFrom('draft_photos')
      .innerJoin('trips', 'trips.id', 'draft_photos.trip_id')
      .selectAll('draft_photos')
      .where('draft_photos.id', '=', photoId)
      .where('trips.owner_id', '=', userId)
      .executeTakeFirst();
    if (!row) throw notFound('This photo');
    return row;
  }

  private async clearCover(tx: Tx, tripId: string): Promise<void> {
    await tx
      .updateTable('draft_photos')
      .set({ is_cover: false })
      .where('trip_id', '=', tripId)
      .where('removed_at', 'is', null)
      .execute();
  }

  /** A removed photo can be brought back for a day. */
  async sweep(): Promise<void> {
    const gone = await this.db
      .deleteFrom('draft_photos')
      .where('removed_at', '<', this.runtime.after(-DAY_MS))
      .returning(['id', 'trip_id'])
      .execute();
    for (const { id, trip_id: tripId } of gone) {
      await this.files.remove('story-drafts', tripId, id);
    }
  }
}

const full = () => new SnaptripError('VALIDATION', `A trip can have ${MOST_PHOTOS} photos`);

/** Drawn anew as WebP: upright, not too large, and without anything the camera wrote into it. */
async function reencoded(bytes: Uint8Array): Promise<{ bytes: Buffer; hadMetadata: boolean }> {
  const type = typeOf(bytes);
  if (!type || type === 'application/pdf') {
    throw new SnaptripError('VALIDATION', 'Upload a PNG, JPEG or WebP photo');
  }
  try {
    const picture = sharp(bytes, { limitInputPixels: MAX_PIXELS });
    const { exif, xmp, iptc } = await picture.metadata();
    const webp = await picture
      .rotate()
      .resize({
        width: LONGEST_SIDE,
        height: LONGEST_SIDE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 82 })
      .toBuffer();
    return { bytes: webp, hadMetadata: Boolean(exif ?? xmp ?? iptc) };
  } catch {
    throw new SnaptripError('VALIDATION', 'This photo could not be read. Try another one');
  }
}

const toPhoto = (row: Row): DraftPhoto => ({
  id: row.id,
  tripId: row.trip_id,
  fileName: row.file_name,
  previewUrl: `/api/photos/${row.id}/preview`,
  itemId: row.item_id,
  caption: row.caption,
  isCover: row.is_cover,
  hadMetadata: row.had_metadata,
});

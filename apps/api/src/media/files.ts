import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { HOUR_MS } from '../core/runtime.js';

/** Where a kind of file lives below the private folder: one directory per trip. */
export type Shelf = 'proofs' | 'story-drafts';
const SHELVES: Shelf[] = ['proofs', 'story-drafts'];

/** Ids are made by the server, but a path is no place to rely on that. */
const safe = (part: string): string => {
  if (!/^[\w-]{1,100}$/.test(part)) throw new Error('Not a name for a file');
  return part;
};

/** Files that only their owner may see. Nothing but the API can reach this folder. */
export class PrivateFiles {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private path(shelf: Shelf, tripId: string, id: string): string {
    return join(this.root, shelf, safe(tripId), safe(id));
  }

  async write(shelf: Shelf, tripId: string, id: string, bytes: Uint8Array): Promise<void> {
    await writeWhole(this.path(shelf, tripId, id), bytes, 0o600, 0o700);
  }

  /** The file, or null when it is gone. */
  async read(shelf: Shelf, tripId: string, id: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(shelf, tripId, id));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async remove(shelf: Shelf, tripId: string, id: string): Promise<void> {
    await rm(this.path(shelf, tripId, id), { force: true });
  }

  async removeTrip(tripId: string): Promise<void> {
    for (const shelf of SHELVES) {
      await rm(join(this.root, shelf, safe(tripId)), { recursive: true, force: true });
    }
  }

  /**
   * Deletes files that no row knows, such as those of a trip that was deleted while the disk did not
   * answer. Young ones are left alone: their row may be on its way.
   */
  async sweep(known: (shelf: Shelf, tripId: string) => Promise<Set<string>>): Promise<void> {
    for (const shelf of SHELVES) {
      for (const tripId of await list(join(this.root, shelf))) {
        const ids = await known(shelf, tripId);
        for (const name of await list(join(this.root, shelf, tripId))) {
          const path = join(this.root, shelf, tripId, name);
          if (ids.has(name) || !(await isOld(path))) continue;
          await rm(path, { force: true });
        }
        // Fails while there is something in it, which is right.
        await rmdir(join(this.root, shelf, tripId)).catch(() => undefined);
      }
    }
  }
}

/** Written next to its place and then moved, so nobody ever reads half a file. */
export async function writeWhole(
  path: string,
  bytes: Uint8Array,
  mode: number,
  dirMode: number,
): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: dirMode });
  const temporary = `${path}.${randomBytes(6).toString('hex')}.part`;
  try {
    await writeFile(temporary, bytes, { mode, flush: true });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

export async function list(directory: string): Promise<string[]> {
  try {
    return await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export async function isOld(path: string): Promise<boolean> {
  const found = await stat(path).catch(() => null);
  return found !== null && Date.now() - found.mtimeMs > HOUR_MS;
}

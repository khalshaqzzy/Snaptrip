import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../../src/core/db.js';
import { importSeed } from '../../src/feed/seed.js';
import { PublicFiles } from '../../src/media/public-files.js';
import type { TestDatabase } from './database.js';
import type { TestServer } from './server.js';

export const CONTENT = fileURLToPath(new URL('../../../../content/', import.meta.url));

/** Brings the curated trips in, as `pnpm seed:import` does. */
export async function seed(database: TestDatabase, server: TestServer, content = CONTENT) {
  const db = openDatabase(database.url);
  try {
    return await importSeed(db, new PublicFiles(join(server.uploads, 'public')), content);
  } finally {
    await db.destroy();
  }
}

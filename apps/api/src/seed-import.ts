import { fileURLToPath } from 'node:url';
import { readConfig } from './config.js';
import { openDatabase } from './core/db.js';
import { importSeed } from './feed/seed.js';
import { PublicFiles } from './media/public-files.js';

// `pnpm seed:import`: brings the curated trips into the database. Safe to run again at any time.

const config = readConfig(process.env);
const content = fileURLToPath(new URL('../../../content/', import.meta.url));
const db = openDatabase(config.databaseUrl);
try {
  const done = await importSeed(db, new PublicFiles(config.publicDir), content);
  console.log(
    `${done.stories} curated trips, ${done.entries} cards, ${done.photos} new photos, ${done.withdrawn} withdrawn`,
  );
} finally {
  await db.destroy();
}

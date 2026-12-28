import { sql } from 'kysely';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config } from '../config.js';
import type { Db } from '../core/db.js';
import type { Log } from '../core/log.js';

const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url));

export class Readiness {
  constructor(
    private readonly db: Db,
    private readonly config: Config,
    private readonly log: Log,
  ) {}

  get release(): string {
    return this.config.release;
  }

  /** Null when the API can serve; otherwise a few words without details of the database. */
  async check(): Promise<string | null> {
    try {
      const { rows } = await sql<{ name: string; checksum: string }>`
        SELECT name, checksum FROM schema_migrations`.execute(this.db);
      const applied = new Map(rows.map((r) => [r.name, r.checksum]));
      for (const name of await readdir(MIGRATIONS)) {
        if (!name.endsWith('.sql')) continue;
        const text = await readFile(join(MIGRATIONS, name), 'utf8');
        const checksum = createHash('sha256').update(text).digest('hex');
        if (applied.get(name) !== checksum) return 'migrations do not match this release';
      }
      return null;
    } catch (error) {
      this.log.error('not ready', error);
      return 'database unavailable';
    }
  }
}

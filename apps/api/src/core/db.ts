import { Kysely, PostgresDialect, type Transaction } from 'kysely';
import pg from 'pg';
import type { Database } from './schema.js';

export type Db = Kysely<Database>;
export type Tx = Transaction<Database>;

// Counts and rupiah amounts fit a double exactly; the identity columns are only sorted by.
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
// A date without a time has no zone, so it stays text.
pg.types.setTypeParser(pg.types.builtins.DATE, String);

export function openDatabase(url: string): Db {
  const pool = new pg.Pool({
    connectionString: url,
    max: 12,
    // A request waits for a lock, not for ever.
    options:
      '-c lock_timeout=10000 -c statement_timeout=30000 -c idle_in_transaction_session_timeout=30000',
  });
  // Without a listener an idle connection that drops would end the process.
  pool.on('error', () => undefined);
  // The same for one that drops while it is in use. The query on it fails and is handled there.
  pool.on('connect', (client) => client.on('error', () => undefined));
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

export const json = (value: unknown): string => JSON.stringify(value);

const UNIQUE_VIOLATION = '23505';
export const isDuplicateKey = (error: unknown): boolean =>
  (error as { code?: unknown }).code === UNIQUE_VIOLATION;

import { randomBytes } from 'node:crypto';
import pg from 'pg';

const DEADLOCK = '40P01';
const template =
  process.env.TEST_DATABASE_URL ?? 'postgres://snaptrip:snaptrip@127.0.0.1:54329/snaptrip_test';

async function asAdmin(run: (client: pg.Client) => Promise<unknown>): Promise<void> {
  const url = new URL(template);
  url.pathname = '/postgres';
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

/** A copy of the migrated test database for one test file, so files can run side by side. */
export async function createTestDatabase() {
  const url = new URL(template);
  const source = url.pathname.slice(1);
  if (!source.endsWith('_test')) throw new Error('Tests only run on a database named *_test');
  const name = `snaptrip_${randomBytes(6).toString('hex')}_test`;
  await asAdmin(async (client) => {
    // Copies wait for each other here instead of failing on the busy template.
    await client.query('SELECT pg_advisory_lock(727002)');
    await client.query(`CREATE DATABASE "${name}" TEMPLATE "${source}"`);
  });
  url.pathname = `/${name}`;
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  const { rows } = await client.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`,
  );
  const tables = rows.map((r) => `"${r.tablename}"`).join(', ');
  return {
    url: url.toString(),
    client,
    /** A run of the last test may still be writing its end, and both wait for the same tables. */
    empty: async () => {
      for (let i = 0; ; i++) {
        try {
          return void (await client.query(`TRUNCATE ${tables} CASCADE`));
        } catch (error) {
          if ((error as { code?: string }).code !== DEADLOCK || i === 5) throw error;
        }
      }
    },
    drop: async () => {
      await client.end();
      await asAdmin((admin) => admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`));
    },
  };
}
export type TestDatabase = Awaited<ReturnType<typeof createTestDatabase>>;

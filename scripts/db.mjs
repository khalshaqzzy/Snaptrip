import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { migrate } from './migrate.mjs';

const LOCAL = 'postgres://snaptrip:snaptrip@127.0.0.1:54329';
const databaseUrl = process.env.DATABASE_URL ?? `${LOCAL}/snaptrip`;
const testUrl = process.env.TEST_DATABASE_URL ?? `${LOCAL}/snaptrip_test`;
const migrations = fileURLToPath(new URL('../apps/api/migrations', import.meta.url));

async function resetTestDatabase() {
  const url = new URL(testUrl);
  const name = url.pathname.slice(1);
  if (!/^[a-z0-9_]+_test$/.test(name))
    throw new Error('Refusing to reset a database not named *_test');
  url.pathname = '/postgres';
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS ${client.escapeIdentifier(name)} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
  } finally {
    await client.end();
  }
}

const command = process.argv[2];
if (command === 'migrate') console.log('Applied:', await migrate(databaseUrl, migrations));
else if (command === 'test-reset') await resetTestDatabase();
else if (command === 'test-migrate') console.log('Applied:', await migrate(testUrl, migrations));
else throw new Error(`Unknown command: ${command}`);

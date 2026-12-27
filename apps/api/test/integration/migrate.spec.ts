import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrate } from '../../../../scripts/migrate.mjs';

const url =
  process.env.TEST_DATABASE_URL ?? 'postgres://snaptrip:snaptrip@127.0.0.1:54329/snaptrip_test';
const client = new pg.Client({ connectionString: url });
let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'snaptrip-migrations-'));
  await client.connect();
});
afterAll(async () => {
  await client.query('DROP TABLE IF EXISTS migrate_probe');
  await client.query("DELETE FROM schema_migrations WHERE name LIKE '900%'");
  await client.end();
  await rm(dir, { recursive: true });
});

it('runs on PostgreSQL 17', async () => {
  const { rows } = await client.query('SHOW server_version_num');
  expect(Math.floor(Number(rows[0].server_version_num) / 10_000)).toBe(17);
});

it('applies each migration once, rolls back failures and detects edits', async () => {
  const file = join(dir, '9001_probe.sql');
  await writeFile(file, 'CREATE TABLE migrate_probe (id int);');
  expect(await migrate(url, dir)).toEqual(['9001_probe.sql']);
  expect(await migrate(url, dir)).toEqual([]);

  await writeFile(join(dir, '9002_bad.sql'), 'INSERT INTO migrate_probe VALUES (1); SELECT nope;');
  await expect(migrate(url, dir)).rejects.toThrow();
  expect((await client.query('SELECT * FROM migrate_probe')).rows).toEqual([]);
  await rm(join(dir, '9002_bad.sql'));

  await writeFile(file, 'CREATE TABLE migrate_probe (id bigint);');
  await expect(migrate(url, dir)).rejects.toThrow('changed after it was applied');
});

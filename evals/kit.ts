// Runs one conversation against one checkout of Snaptrip: the real API with its database, over HTTP.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { World, type WorldSpec } from './world.ts';

const NOW = Date.parse('2027-01-02T03:00:00Z');
const ORIGIN = 'http://localhost:5173';
const POSTGRES = process.env.EVAL_POSTGRES ?? 'postgres://snaptrip:snaptrip@127.0.0.1:54329';

export type Doc = any;
export type Op = any;
export interface Kit {
  root: string;
  world: World;
  shared: any;
  /** Whether this version takes messages while it works. */
  steers: boolean;
  call: (method: string, path: string, body?: unknown) => Promise<any>;
  db: { query: (sql: string, values?: unknown[]) => Promise<{ rows: any[] }> };
  logs: string[];
  close: () => Promise<void>;
}

export async function open(root: string, spec: WorldSpec): Promise<Kit> {
  root = resolve(root);
  const from = (path: string) => import(pathToFileURL(join(root, path)).href);
  const require = createRequire(join(root, 'package.json'));
  const pg = require('pg');
  const name = `snaptrip_eval_${randomBytes(6).toString('hex')}`;
  const admin = async (sql: string) => {
    const client = new pg.Client({ connectionString: `${POSTGRES}/postgres` });
    await client.connect();
    await client.query(sql).finally(() => client.end());
  };
  await admin(`CREATE DATABASE "${name}"`);
  const url = `${POSTGRES}/${name}`;
  await (await from('scripts/migrate.mjs')).migrate(url, join(root, 'apps/api/migrations'));

  const dist = 'apps/api/dist';
  const [
    { createApp },
    { readConfig },
    { Runtime },
    { Web },
    { Log },
    { IdentityProvider },
    { provideValue },
  ] = await Promise.all(
    [
      'app.module',
      'config',
      'core/runtime',
      'core/web',
      'core/log',
      'auth/google',
      'core/provide',
    ].map((file) => from(`${dist}/${file}.js`)),
  );
  const shared = await from('packages/shared/dist/index.js');
  const started = Date.now();
  // A fixed first day for every run. Waiting takes as long as it does in production.
  class EvalRuntime extends Runtime {
    now() {
      return new Date(NOW + (Date.now() - started));
    }
  }
  const world = new World(spec);
  class EvalWeb extends Web {
    fetch(address: string, init?: RequestInit) {
      return world.fetch(address, init);
    }
  }
  class Known extends IdentityProvider {
    ready = true;
    authorizeUrl({ state }: { state: string }) {
      return `https://accounts.example.test/?state=${state}`;
    }
    async identify() {
      return { sub: 'eval', name: 'Traveler', picture: null, email: 'traveler@example.test' };
    }
  }
  const uploads = await mkdtemp(join(tmpdir(), 'snaptrip-eval-'));
  const settings = readConfig({
    NODE_ENV: 'test',
    DATABASE_URL: url,
    APP_ORIGIN: ORIGIN,
    SESSION_SECRET: 'an eval secret that is long enough to pass',
    UPLOADS_PRIVATE_DIR: join(uploads, 'private'),
    UPLOADS_PUBLIC_DIR: join(uploads, 'public'),
    GOOGLE_CLOUD_PROJECT: process.env.GOOGLE_CLOUD_PROJECT,
    GOOGLE_CLOUD_LOCATION: process.env.GOOGLE_CLOUD_LOCATION,
    VERTEX_MODEL: process.env.VERTEX_MODEL,
    VERTEX_THINKING_LEVEL: process.env.VERTEX_THINKING_LEVEL,
    GOOGLE_MAPS_SERVER_API_KEY: 'not-a-key',
    // The same high limits for both versions: this is about conversations, not about quotas.
    AI_DAILY_LIMIT_USD: '1000',
    RUNS_PER_HOUR: '1000',
  });
  const logs: string[] = [];
  const app = await createApp(settings, [
    provideValue(Runtime, new EvalRuntime()),
    provideValue(IdentityProvider, new Known()),
    provideValue(Web, new EvalWeb()),
    provideValue(Log, new Log((line: string) => logs.push(line))),
  ]);
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  const cookies = new Map<string, string>();
  const request = async (method: string, path: string, body?: unknown) => {
    const answer = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: {
        origin: ORIGIN,
        cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    for (const line of answer.headers.getSetCookie()) {
      const [pair] = line.split(';');
      cookies.set(pair!.slice(0, pair!.indexOf('=')), pair!.slice(pair!.indexOf('=') + 1));
    }
    return answer;
  };
  const call = async (method: string, path: string, body?: unknown) => {
    const answer = await request(method, path, body);
    const said = await answer.text();
    if (!answer.ok)
      throw Object.assign(new Error(`${method} ${path}: ${answer.status} ${said}`), {
        status: answer.status,
      });
    return said ? JSON.parse(said) : null;
  };
  const { redirectUrl } = await call('POST', '/api/auth/google/start', {
    returnTo: '/trips',
    intentId: null,
  });
  await request(
    'GET',
    `/api/auth/google/callback?state=${new URL(redirectUrl).searchParams.get('state')}&code=x`,
  );
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return {
    root,
    world,
    shared,
    steers: Boolean(shared.EndpointRegistry.runs.steer),
    call,
    db: client,
    logs,
    close: async () => {
      await client.end();
      await app.close();
      await rm(uploads, { recursive: true, force: true });
      await admin(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    },
  };
}

export const commitOf = (root: string) =>
  execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
let count = 0;
export const id = (prefix: string) => `${prefix}-${++count}-${randomBytes(4).toString('hex')}`;

import type { FactoryProvider } from '@nestjs/common';
import type { AddressInfo } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../src/app.module.js';
import { IdentityProvider, type Identity } from '../../src/auth/google.js';
import { readConfig } from '../../src/config.js';
import { Log } from '../../src/core/log.js';
import { provideValue } from '../../src/core/provide.js';
import { Runtime } from '../../src/core/runtime.js';
import { Agent, type Finished } from '../../src/runs/agent.js';
import type { Turn } from '../../src/runs/turn.js';
import { APP_ORIGIN, TestBrowser } from './browser.js';
import type { TestDatabase } from './database.js';
import { FakeReader } from './reader.js';
import { CloudAuth } from '../../src/ai/cloud-auth.js';
import { Reader } from '../../src/ai/reader.js';
import { FakeWeb } from './web.js';
import { Web } from '../../src/core/web.js';

/** Runs on from a fixed date, so trips of early 2027 stay in the future. */
export class TestRuntime extends Runtime {
  private readonly started = Date.now();
  private skipped = 0;

  override now(): Date {
    const start = Date.parse('2027-01-02T03:00:00Z');
    return new Date(start + (Date.now() - this.started) + this.skipped);
  }

  /** Waiting for a provider to recover is not worth the time in a test. */
  override pause(ms: number, signal?: AbortSignal): Promise<void> {
    return super.pause(Math.min(ms, 5), signal);
  }

  skip(ms: number): void {
    this.skipped += ms;
  }
}

/** Signs in whoever the code names, once per code and sign-in, as Google does. */
export class FakeGoogle extends IdentityProvider {
  readonly ready = true;
  asked = 0;
  delayMs = 0;
  failing = false;

  authorizeUrl({ state }: { state: string }): string {
    return `https://accounts.example.test/authorize?state=${state}`;
  }

  async identify(code: string): Promise<Identity> {
    this.asked += 1;
    await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    if (this.failing) throw new Error('refused');
    const name = code.replace('code-of-', '');
    return { sub: `google-${name}`, name, picture: null, email: `${name}@example.test` };
  }
}

/** Does what the test says, turn by turn. */
export class ScriptedAgent extends Agent {
  script: (turn: Turn) => Promise<Partial<Finished> | void> = async () => undefined;

  async work(turn: Turn): Promise<Finished> {
    return { headline: null, suggestions: [], ...(await this.script(turn)) };
  }
}

export interface TestServer {
  baseUrl: string;
  runtime: TestRuntime;
  google: FakeGoogle;
  agent: ScriptedAgent;
  web: FakeWeb;
  reader: FakeReader;
  /** Its folder for files, with `private` and `public` in it. */
  uploads: string;
  /** Everything the API logged. */
  logs: string[];
  get<T>(token: abstract new (...args: never[]) => T): T;
  browser(): TestBrowser;
  close(): Promise<void>;
}

export async function startServer(
  database: TestDatabase,
  options: {
    env?: Record<string, string>;
    replaced?: FactoryProvider[];
    /** The real agent, on a replaced model. */
    koper?: boolean;
    /** Another clock than the one of tests, for a browser that has its own. */
    runtime?: Runtime;
    port?: number;
  } = {},
): Promise<TestServer> {
  const runtime = new TestRuntime();
  const google = new FakeGoogle();
  const agent = new ScriptedAgent();
  const web = new FakeWeb();
  const reader = new FakeReader();
  const logs: string[] = [];
  const uploads = await mkdtemp(join(tmpdir(), 'snaptrip-test-'));
  const settings = readConfig({
    NODE_ENV: 'test',
    DATABASE_URL: database.url,
    APP_ORIGIN,
    SESSION_SECRET: 'a test secret that is long enough to pass',
    OPERATOR_EMAILS: 'operator@example.test',
    UPLOADS_PRIVATE_DIR: join(uploads, 'private'),
    UPLOADS_PUBLIC_DIR: join(uploads, 'public'),
    ...options.env,
  });
  const app = await createApp(settings, [
    provideValue(Runtime, options.runtime ?? runtime),
    provideValue(IdentityProvider, google),
    ...(options.koper ? [] : [provideValue(Agent, agent)]),
    provideValue(Reader, reader),
    provideValue(CloudAuth, { token: () => Promise.resolve('test-token') }),
    provideValue(Web, web),
    provideValue(Log, new Log((line) => logs.push(line))),
    ...(options.replaced ?? []),
  ]);
  await app.listen(options.port ?? 0, '127.0.0.1');
  const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    runtime,
    google,
    agent,
    web,
    reader,
    logs,
    get: (token) => app.get(token),
    browser: () => new TestBrowser(baseUrl),
    uploads,
    close: async () => {
      await app.close();
      await rm(uploads, { recursive: true, force: true });
    },
  };
}

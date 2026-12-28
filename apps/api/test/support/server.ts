import type { FactoryProvider } from '@nestjs/common';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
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

/** Runs on from a fixed date, so trips of early 2027 stay in the future. */
export class TestRuntime extends Runtime {
  private readonly started = Date.now();
  private skipped = 0;

  override now(): Date {
    const start = Date.parse('2027-01-02T03:00:00Z');
    return new Date(start + (Date.now() - this.started) + this.skipped);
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
  /** Everything the API logged. */
  logs: string[];
  get<T>(token: abstract new (...args: never[]) => T): T;
  browser(): TestBrowser;
  close(): Promise<void>;
}

export async function startServer(
  database: TestDatabase,
  options: { env?: Record<string, string>; replaced?: FactoryProvider[] } = {},
): Promise<TestServer> {
  const runtime = new TestRuntime();
  const google = new FakeGoogle();
  const agent = new ScriptedAgent();
  const logs: string[] = [];
  const settings = readConfig({
    NODE_ENV: 'test',
    DATABASE_URL: database.url,
    APP_ORIGIN,
    SESSION_SECRET: 'a test secret that is long enough to pass',
    OPERATOR_EMAILS: 'operator@example.test',
    ...options.env,
  });
  const app = await createApp(settings, [
    provideValue(Runtime, runtime),
    provideValue(IdentityProvider, google),
    provideValue(Agent, agent),
    provideValue(Log, new Log((line) => logs.push(line))),
    ...(options.replaced ?? []),
  ]);
  await app.listen(0, '127.0.0.1');
  const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    runtime,
    google,
    agent,
    logs,
    get: (token) => app.get(token),
    browser: () => new TestBrowser(baseUrl),
    close: () => app.close(),
  };
}

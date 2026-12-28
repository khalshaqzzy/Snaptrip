import { SnaptripError, type RunEvent, type TripDocument } from '@snaptrip/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TestBrowser } from '../support/browser.js';
import { createTestDatabase, type TestDatabase } from '../support/database.js';
import { RunLog } from '../../src/runs/run-log.js';
import { startServer, type ScriptedAgent, type TestServer } from '../support/server.js';
import { apply, newId, plannedTrip, stop } from '../support/trips.js';

let database: TestDatabase;
let server: TestServer;
let ana: TestBrowser;
let trip: TripDocument;

beforeAll(async () => {
  database = await createTestDatabase();
  server = await startServer(database);
});
afterAll(async () => {
  await server.close();
  await database.drop();
});
beforeEach(async () => {
  await database.empty();
  server.agent.script = async () => undefined;
  ana = server.browser();
  await ana.signIn('ana');
  trip = await plannedTrip(ana.provider);
});

const start = (prompt = 'x', clientRequestId = newId('r')) =>
  ana.provider.runs.start({ tripId: trip.id, clientRequestId, prompt, scope: null });
const collect = async (runId: string, afterSeq = 0, browser = ana) => {
  const events: RunEvent[] = [];
  for await (const event of browser.provider.runs.events({ runId, afterSeq })) events.push(event);
  return events;
};
const say = (text: string) => ({ type: 'text.delta' as const, data: { text } });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const forEver: ScriptedAgent['script'] = async (turn) => {
  await turn.read();
  await turn.edit([stop(trip, 'first')]);
  await new Promise(() => undefined);
};

describe('events of a run', () => {
  it('are the same live, read again and picked up at any place', async () => {
    server.agent.script = async (turn) => {
      await turn.read();
      await Promise.all([turn.emit(say('a')), turn.emit(say('b')), turn.edit([stop(trip, 'a')])]);
      await wait(30);
      await turn.emit(say('c'), say('d'));
      return { headline: 'Done', suggestions: ['One', 'Two', 'Three'] };
    };
    const run = await start();
    const live = await collect(run.id);
    expect(live.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(live.map((e) => e.type)).toEqual([
      'text.delta',
      'text.delta',
      'ops.applied',
      'text.delta',
      'text.delta',
      'run.finished',
    ]);
    expect(live.at(-1)).toMatchObject({
      data: { status: 'completed', message: 'Done', suggestions: ['One', 'Two'] },
    });
    for (let after = 0; after <= live.length; after++) {
      const answer = await ana.get(`/api/runs/${run.id}/events?afterSeq=${after}`);
      const seqs = [...(await answer.text()).matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1]));
      expect(seqs).toEqual(live.slice(after).map((e) => e.seq));
    }
  });

  it('never tell of a version that cannot be read yet', async () => {
    server.agent.script = async (turn) => {
      await turn.read();
      for (let i = 0; i < 6; i++) await turn.edit([stop(trip, `s${i}`, `1${i}:00`)]);
    };
    const run = await start();
    for await (const event of ana.provider.runs.events({ runId: run.id, afterSeq: 0 })) {
      if (event.type !== 'ops.applied') continue;
      const { version } = await ana.provider.trips.get({ tripId: trip.id });
      expect(version).toBeGreaterThanOrEqual(event.data.version);
    }
  });

  it('refuse a payload that is not in the contract', async () => {
    server.agent.script = async (turn) => {
      await turn.emit({
        type: 'tool.finished',
        data: { callId: 'c', tool: 't', outcome: 'ok', summary: 's', displayName: 'x' },
      } as never);
    };
    const events = await collect((await start()).id);
    expect(events.map((e) => e.type)).toEqual(['run.error']);
  });

  it('go on when every page is closed', async () => {
    server.agent.script = async (turn) => {
      await wait(60);
      await turn.emit(say('still here'));
    };
    const run = await start();
    const left = new AbortController();
    const reading = ana.get(`/api/runs/${run.id}/events`, { signal: left.signal });
    await reading;
    left.abort();
    await wait(120);
    expect((await collect(run.id)).map((e) => e.type)).toEqual(['text.delta', 'run.finished']);
  });
});

describe('readers that leave', () => {
  const readers = () =>
    (server.get(RunLog) as unknown as { readers: Map<string, unknown> }).readers.size;

  it('are forgotten, also in the middle of a long answer', async () => {
    server.agent.script = async (turn) => {
      for (let i = 0; i < 30; i++) await turn.emit(say('x'.repeat(300_000)));
    };
    const run = await start();
    await collect(run.id);
    for (let i = 0; i < 4; i++) {
      const left = new AbortController();
      const answer = await ana.get(`/api/runs/${run.id}/events`, { signal: left.signal });
      await answer.body!.getReader().read();
      left.abort();
    }
    await wait(200);
    expect(readers()).toBe(0);
  });
});

describe('a database that goes away', () => {
  const cutConnections = () =>
    database.client.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()`,
    );

  it('does not end the server, and the run still gets its end', async () => {
    server.agent.script = async (turn) => {
      await turn.read();
      await turn.edit([stop(trip, 'a')]);
      await cutConnections();
      await database.client.query('ALTER TABLE run_events RENAME TO run_events_away');
      setTimeout(
        () => void database.client.query('ALTER TABLE run_events_away RENAME TO run_events'),
        400,
      );
    };
    const run = await start();
    expect((await collect(run.id)).map((e) => e.type)).toEqual(['ops.applied', 'run.finished']);
    expect(await ana.provider.runs.active({ tripId: trip.id })).toBeNull();
  });
});

describe('one run at a time', () => {
  it('lets one of two messages through that arrive together', async () => {
    server.agent.script = forEver;
    const answers = await Promise.allSettled([start(), start(), start()]);
    expect(answers.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    for (const answer of answers) {
      if (answer.status === 'rejected') expect(answer.reason).toMatchObject({ code: 'CONFLICT' });
    }
    const active = await ana.provider.runs.active({ tripId: trip.id });
    await ana.provider.runs.stop({ runId: active!.id });
  });

  it('starts one run for a message that arrives twice at once', async () => {
    const [a, b] = await Promise.all([start('x', 'same'), start('x', 'same')]);
    expect(a.id).toBe(b.id);
    await collect(a.id);
  });
});

describe('stopping', () => {
  it('ends within two seconds, keeps what was added and refuses what comes later', async () => {
    let late: Promise<string> | undefined;
    server.agent.script = async (turn) => {
      await turn.read();
      await turn.edit([stop(trip, 'kept')]);
      late = wait(150).then(() =>
        turn.edit([stop(trip, 'late', '12:00')]).then(
          () => 'applied',
          () => 'refused',
        ),
      );
      await new Promise(() => undefined);
    };
    const run = await start();
    await wait(60);
    const before = performance.now();
    const stopped = await ana.provider.runs.stop({ runId: run.id });
    expect(performance.now() - before).toBeLessThan(2_000);
    expect(stopped).toMatchObject({ status: 'stopped' });
    expect(stopped.endedAt).not.toBeNull();
    expect(await late).toBe('refused');
    expect(Object.keys((await ana.provider.trips.get({ tripId: trip.id })).items)).toEqual([
      'kept',
    ]);
    const events = await collect(run.id);
    expect(events.filter((e) => e.type === 'run.finished')).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({
      data: { status: 'stopped', message: 'Stopped. Everything already added is saved.' },
    });
    // Pressed a moment too late.
    expect((await ana.provider.runs.stop({ runId: run.id })).endedAt).toBe(stopped.endedAt);
  });
});

describe('stop and send', () => {
  it('keeps the answer under way when the new message is refused', async () => {
    const strict = await startServer(database, { env: { RUNS_PER_HOUR: '1' } });
    try {
      strict.agent.script = forEver;
      const browser = strict.browser();
      for (const [k, v] of ana.cookies) browser.cookies.set(k, v);
      const first = await browser.provider.runs.start({
        tripId: trip.id,
        clientRequestId: newId('r'),
        prompt: 'x',
        scope: null,
      });
      await expect(
        browser.provider.runs.stopAndSend({
          runId: first.id,
          clientRequestId: newId('r'),
          prompt: 'y',
          scope: null,
        }),
      ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
      expect((await browser.provider.runs.active({ tripId: trip.id }))?.id).toBe(first.id);
    } finally {
      await strict.close();
    }
  });
});

describe('the receipt of a turn', () => {
  it('leaves out what the traveler did meanwhile', async () => {
    const price = (bookingId: string, amountIdr: number) => ({
      type: 'upsert_booking' as const,
      bookingId,
      patch: { title: bookingId, category: 'food' as const, amountIdr },
    });
    const link = (itemId: string, bookingId: string) => ({
      type: 'link_booking' as const,
      target: { kind: 'item' as const, itemId },
      bookingId,
    });
    server.agent.script = async (turn) => {
      const { doc } = await turn.read();
      await turn.edit([stop(trip, 'a'), price('ba', 50_000), link('a', 'ba')]);
      await apply(ana.provider, doc, [
        stop(trip, 'b', '19:00'),
        price('bb', 2_000_000),
        link('b', 'bb'),
      ]);
    };
    const events = await collect((await start()).id);
    expect(events.at(-1)).toMatchObject({
      data: { receipt: { projectedDeltaIdr: 50_000, projectedIdr: 2_050_000 } },
    });
  });

  it('keeps what an agent sent last without waiting for it', async () => {
    server.agent.script = async (turn) => {
      for (const text of ['a', 'b', 'c']) void turn.emit(say(text));
    };
    expect((await collect((await start()).id)).map((e) => e.type)).toEqual([
      'text.delta',
      'text.delta',
      'text.delta',
      'run.finished',
    ]);
  });
});

describe('failing', () => {
  it('tells known reasons and hides the others', async () => {
    server.agent.script = async () => {
      throw new SnaptripError('UPSTREAM_DEGRADED', 'Koper needs a break');
    };
    expect(await collect((await start()).id)).toMatchObject([
      { type: 'run.error', data: { error: { message: 'Koper needs a break' }, retryable: true } },
    ]);
    server.agent.script = async () => {
      throw new Error('password=hunter2');
    };
    const [event] = await collect((await start()).id);
    expect(event).toMatchObject({
      data: { error: { code: 'UPSTREAM_DEGRADED', message: 'Koper stopped unexpectedly' } },
    });
    expect(server.logs.join()).not.toContain('hunter2');
    expect((await ana.provider.runs.list({ tripId: trip.id })).map((r) => r.status)).toEqual([
      'failed',
      'failed',
    ]);
  });
});

describe('a restart', () => {
  it('ends what was at work, once, and lets the traveler go on', async () => {
    server.agent.script = forEver;
    const run = await start('4 days in Bali');
    await wait(60);
    // As after a crash: the row still says that it is running.
    const second = await startServer(database);
    try {
      const browser = second.browser();
      for (const [k, v] of ana.cookies) browser.cookies.set(k, v);
      const events = await collect(run.id, 0, browser);
      expect(events.map((e) => e.type)).toEqual(['ops.applied', 'run.finished']);
      expect(events.at(-1)).toMatchObject({ data: { status: 'interrupted' } });
      const [listed] = await browser.provider.runs.list({ tripId: trip.id });
      expect(listed).toMatchObject({ status: 'interrupted', lastSeq: 2 });
      expect(listed!.endedAt).not.toBeNull();
      const seen: boolean[] = [];
      second.agent.script = async (turn) => {
        seen.push(turn.resumes);
        expect(turn.prompt).toBe('4 days in Bali');
      };
      const [a, b] = await Promise.all([
        browser.provider.runs.resume({ runId: run.id }),
        browser.provider.runs.resume({ runId: run.id }),
      ]);
      expect(a.id).toBe(b.id);
      expect((await collect(a.id, 0, browser)).at(-1)).toMatchObject({
        data: { status: 'completed' },
      });
      expect(seen).toEqual([true]);
      await expect(browser.provider.runs.resume({ runId: a.id })).rejects.toMatchObject({
        code: 'CONFLICT',
      });
    } finally {
      await second.close();
    }
    await ana.provider.runs.stop({ runId: run.id });
  });

  it('closes its runs before it goes', async () => {
    const second = await startServer(database);
    second.agent.script = forEver;
    const browser = second.browser();
    for (const [k, v] of ana.cookies) browser.cookies.set(k, v);
    const run = await browser.provider.runs.start({
      tripId: trip.id,
      clientRequestId: newId('r'),
      prompt: 'x',
      scope: null,
    });
    const reading = collect(run.id, 0, browser);
    await wait(60);
    await second.close();
    expect((await reading).at(-1)).toMatchObject({ data: { status: 'interrupted' } });
  });
});

describe('working around a proposal', () => {
  it('declines it and starts in one step, or leaves it as it was', async () => {
    const locked = await ana.provider.trips.applyOps({
      tripId: trip.id,
      clientMutationId: newId('m'),
      baseVersion: trip.version,
      ops: [stop(trip, 'a'), { type: 'set_lock', itemId: 'a', locked: true }],
    });
    expect(locked.status).toBe('applied');
    server.agent.script = async (turn) => {
      await turn.read();
      await turn.edit([{ type: 'update_item', itemId: 'a', patch: { startTime: '15:00' } }]);
    };
    await collect((await start()).id);
    const [approval] = await ana.provider.approvals.list({ tripId: trip.id });
    server.agent.script = async () => void (await new Promise(() => undefined));
    const busy = await start();
    const adapt = () => ana.provider.approvals.adapt({ approvalId: approval!.id });
    await expect(adapt()).rejects.toMatchObject({ code: 'CONFLICT' });
    const status = async () =>
      (await ana.provider.approvals.list({ tripId: trip.id })).map((a) => a.status);
    expect(await status()).toEqual(['pending']);
    await ana.provider.runs.stop({ runId: busy.id });
    let declined = 0;
    server.agent.script = async (turn) => void (declined = turn.declined.length);
    const run = await adapt();
    expect(await status()).toEqual(['rejected']);
    await collect(run.id);
    expect(declined).toBe(1);
    expect((await adapt()).id).toBe(run.id);
  });
});

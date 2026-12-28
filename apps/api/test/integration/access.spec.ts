import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { APP_ORIGIN } from '../support/browser.js';
import { createTestDatabase, type TestDatabase } from '../support/database.js';
import { startServer, type TestServer } from '../support/server.js';
import { apply, newId, plannedTrip, stop } from '../support/trips.js';

let database: TestDatabase;
let server: TestServer;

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
  server.google.delayMs = 0;
  server.google.failing = false;
  server.google.asked = 0;
  server.agent.script = async () => undefined;
});

const prompt = { kind: 'plan_prompt' as const, prompt: '3 days in Bali', setup: null };
const countOf = async (table: string) =>
  Number((await database.client.query(`SELECT count(*) FROM ${table}`)).rows[0].count);

describe('signing in', () => {
  it('sets a cookie that scripts cannot read and stores only its hash', async () => {
    const browser = server.browser();
    const { redirectUrl } = await browser.provider.session.signIn({
      returnTo: '/trips',
      intentId: null,
    });
    const state = new URL(redirectUrl).searchParams.get('state')!;
    const answer = await browser.get(`/api/auth/google/callback?state=${state}&code=code-of-ana`);
    expect(answer.status).toBe(303);
    const cookie = answer.headers.getSetCookie().find((c) => c.startsWith('snaptrip_session='))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    const token = browser.cookies.get('snaptrip_session')!.split('.')[0]!;
    const stored = await database.client.query('SELECT * FROM sessions, users, oauth_states');
    expect(JSON.stringify(stored.rows)).not.toContain(token);
    expect(JSON.stringify(stored.rows)).not.toContain('@example.test');
    expect(await browser.provider.session.get({})).toMatchObject({ displayName: 'ana' });
  });

  it('refuses a session that was changed, signed out or is too old', async () => {
    const browser = server.browser();
    await browser.signIn('ana');
    const cookie = browser.cookies.get('snaptrip_session')!;
    browser.cookies.set('snaptrip_session', `x${cookie}`);
    expect(await browser.provider.session.get({})).toBeNull();
    browser.cookies.set('snaptrip_session', cookie);
    expect(await browser.provider.session.get({})).not.toBeNull();
    await browser.provider.session.signOut({});
    browser.cookies.set('snaptrip_session', cookie);
    expect(await browser.provider.session.get({})).toBeNull();
    await browser.signIn('ana');
    server.runtime.skip(31 * 24 * 3_600_000);
    expect(await browser.provider.session.get({})).toBeNull();
  });

  it('leads back to the page and says whether it was cancelled or went wrong', async () => {
    const browser = server.browser();
    const leave = () =>
      browser.provider.session.signIn({ returnTo: '/new?place=Bali', intentId: null });
    const state = async () => new URL((await leave()).redirectUrl).searchParams.get('state')!;
    const come = async (query: string) =>
      (await browser.get(`/api/auth/google/callback?${query}`)).headers.get('location');
    const back = (how: string) => `/new?place=Bali&signin=${how}`;
    expect(await come(`state=${await state()}&error=access_denied`)).toBe(back('cancelled'));
    expect(await come(`state=${await state()}&error=server_error`)).toBe(back('failed'));
    expect(await come(`state=unknown&code=code-of-ana`)).toBe('/?signin=failed');
    server.google.failing = true;
    expect(await come(`state=${await state()}&code=code-of-ana`)).toBe(back('failed'));
    server.google.failing = false;
    const old = await state();
    server.runtime.skip(16 * 60_000);
    expect(await come(`state=${old}&code=code-of-ana`)).toBe('/?signin=failed');
    expect(await browser.provider.session.get({})).toBeNull();
  });

  it('does not sign in a browser that did not ask for it', async () => {
    const attacker = server.browser();
    const { redirectUrl } = await attacker.provider.session.signIn({
      returnTo: '/trips',
      intentId: null,
    });
    const victim = server.browser();
    expect(await victim.comeBack(redirectUrl, 'mallory')).toBe('/trips?signin=failed');
    expect(await victim.provider.session.get({})).toBeNull();
  });

  it('does not sign in again when the callback is opened after signing out', async () => {
    const browser = server.browser();
    const { redirectUrl } = await browser.provider.session.signIn({
      returnTo: '/trips',
      intentId: null,
    });
    await browser.comeBack(redirectUrl, 'ana');
    await browser.provider.session.signOut({});
    await browser.comeBack(redirectUrl, 'ana');
    expect(await browser.provider.session.get({})).toBeNull();
  });

  it.each(['//evil.test', '/\\evil.test', '/\t/evil.test', 'https://evil.test'])(
    'never returns to %j',
    async (returnTo) => {
      await expect(
        server.browser().provider.session.signIn({ returnTo, intentId: null }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    },
  );
});

describe('a request made before signing in', () => {
  it('becomes exactly one trip when Google comes back twice at once', async () => {
    const browser = server.browser();
    const { intentId } = await browser.provider.intents.create({ action: prompt });
    const { redirectUrl } = await browser.provider.session.signIn({ returnTo: '/', intentId });
    server.google.delayMs = 50;
    const [a, b] = await Promise.all([
      browser.comeBack(redirectUrl, 'ana'),
      browser.comeBack(redirectUrl, 'ana'),
    ]);
    expect(a).toMatch(/^\/trip\/trip_/);
    expect(b).toBe(a);
    expect(await browser.comeBack(redirectUrl, 'ana')).toBe(a);
    expect(await countOf('trips')).toBe(1);
    expect(await countOf('agent_runs')).toBe(1);
    expect(server.google.asked).toBe(1);
  });

  it('is carried out once when it is claimed twice at once', async () => {
    const browser = server.browser();
    const { intentId } = await browser.provider.intents.create({ action: prompt });
    await browser.signIn('ana');
    const claims = await Promise.all(
      Array.from({ length: 4 }, () => browser.provider.intents.claim({ intentId })),
    );
    expect(new Set(claims.map((c) => c.resultTripId)).size).toBe(1);
    expect(await countOf('trips')).toBe(1);
  });

  it('survives a cancelled sign-in and belongs to whoever claims it first', async () => {
    const browser = server.browser();
    const { intentId } = await browser.provider.intents.create({ action: prompt });
    const { redirectUrl } = await browser.provider.session.signIn({ returnTo: '/', intentId });
    const state = new URL(redirectUrl).searchParams.get('state')!;
    await browser.get(`/api/auth/google/callback?state=${state}&error=access_denied`);
    expect(await browser.provider.intents.get({ intentId })).toMatchObject({ status: 'created' });
    // Copied into another browser, as the page offers inside social apps.
    const phone = server.browser();
    expect(await phone.signIn('ana', intentId, '/')).toMatch(/^\/trip\//);
    const other = server.browser();
    await other.signIn('budi');
    const calls = await Promise.allSettled([
      other.provider.intents.claim({ intentId }),
      other.provider.intents.get({ intentId }),
      browser.provider.intents.get({ intentId }),
    ]);
    for (const call of calls) expect(call).toMatchObject({ reason: { code: 'NOT_FOUND' } });
  });

  it('signs in and leads back with the request when it cannot be carried out', async () => {
    const browser = server.browser();
    const { intentId } = await browser.provider.intents.create({ action: prompt });
    const { redirectUrl } = await browser.provider.session.signIn({
      returnTo: '/new?x=1',
      intentId,
    });
    await database.client.query(
      `UPDATE pending_intents SET expires_at = now() - interval '9 years'`,
    );
    expect(await browser.comeBack(redirectUrl, 'ana')).toBe(`/new?x=1&intent=${intentId}`);
    expect(await browser.provider.session.get({})).not.toBeNull();
    await expect(browser.provider.intents.claim({ intentId })).rejects.toMatchObject({
      code: 'GONE',
    });
    expect(await countOf('trips')).toBe(0);
  });
});

describe('requests', () => {
  it('answers every error in one format, in words for the traveler', async () => {
    const browser = server.browser();
    await browser.signIn('ana');
    const expectError = async (answer: Response, status: number, code: string) => {
      expect(answer.status).toBe(status);
      const body = (await answer.json()) as { code: string; message: string };
      expect(body).toMatchObject({ code });
      expect(body.message).toMatch(/^[A-Z][^{}[\]_]+$/);
    };
    await expectError(await browser.post('/api/trips', '{"broken'), 400, 'VALIDATION');
    await expectError(await browser.post('/api/trips', '[]'), 400, 'VALIDATION');
    await expectError(await browser.post('/api/trips', { extra: 1 }), 400, 'VALIDATION');
    await expectError(
      await browser.post('/api/trips', { pad: 'x'.repeat(1_100_000) }),
      400,
      'VALIDATION',
    );
    await expectError(await browser.get('/api/trips/%zz'), 404, 'NOT_FOUND');
    await expectError(await browser.get('/api/nothing'), 404, 'NOT_FOUND');
    await expectError(await browser.get('/api/trips/none'), 404, 'NOT_FOUND');
    await expectError(await server.browser().get('/api/trips'), 401, 'UNAUTHORIZED');
  });

  it('takes out a character that the database cannot store', async () => {
    const action = { ...prompt, prompt: 'Bali\u0000 please' };
    const answer = await server.browser().post('/api/intents', { action });
    expect(await answer.json()).toMatchObject({ action: { prompt: 'Bali please' } });
  });

  it('refuses writes that another site sends', async () => {
    const browser = server.browser();
    await browser.signIn('ana');
    const body = { clientMutationId: newId('t'), setup: null };
    for (const headers of [
      { origin: 'https://evil.test' },
      { origin: APP_ORIGIN, 'sec-fetch-site': 'cross-site' },
      { origin: 'null' },
    ]) {
      expect((await browser.post('/api/trips', body, headers as never)).status).toBe(400);
    }
    expect((await browser.post('/api/trips', body)).status).toBe(200);
  });

  it('slows down a script and says how long to wait', async () => {
    const guest = server.browser();
    let refused: Response | undefined;
    for (let i = 0; i < 220 && !refused; i++) {
      const answer = await guest.post('/api/intents', { action: prompt });
      if (answer.status === 429) refused = answer;
    }
    expect(Number(refused!.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await refused!.json()).toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('hides everything of another traveler behind the same answer', async () => {
    const ana = server.browser();
    await ana.signIn('ana');
    const planned = await plannedTrip(ana.provider);
    const trip = await apply(ana.provider, planned, [
      stop(planned, 'a'),
      { type: 'set_lock', itemId: 'a', locked: true },
    ]);
    server.agent.script = async (turn) => {
      await turn.read();
      await turn.edit([{ type: 'remove_item', itemId: 'a' }]);
    };
    const run = await ana.provider.runs.start({
      tripId: trip.id,
      clientRequestId: newId('r'),
      prompt: 'x',
      scope: null,
    });
    for await (const _ of ana.provider.runs.events({ runId: run.id, afterSeq: 0 }));
    const [approval] = await ana.provider.approvals.list({ tripId: trip.id });
    const budi = server.browser();
    await budi.signIn('budi');
    const of = (tripId: string, runId: string, approvalId: string) => [
      budi.get(`/api/trips/${tripId}`),
      budi.get(`/api/trips/${tripId}/runs`),
      budi.get(`/api/trips/${tripId}/runs/active`),
      budi.get(`/api/trips/${tripId}/approvals`),
      budi.get(`/api/runs/${runId}/events`),
      budi.post(`/api/runs/${runId}/stop`, {}),
      budi.post(`/api/runs/${runId}/resume`, {}),
      ...['approve', 'reject', 'adapt'].map((how) =>
        budi.post(`/api/approvals/${approvalId}/${how}`, {}),
      ),
    ];
    const answers = async (all: Promise<Response>[]) =>
      Promise.all((await Promise.all(all)).map(async (r) => [r.status, await r.text()]));
    const theirs = await answers(of(trip.id, run.id, approval!.id));
    expect(theirs).toEqual(await answers(of('trip_none', 'run_none', 'approval_none')));
    expect(theirs.every(([status]) => status === 404)).toBe(true);
  });

  it('logs no text of travelers, no cookies and no addresses', async () => {
    const browser = server.browser();
    await browser.signIn('ana');
    const trip = await plannedTrip(browser.provider);
    await browser.provider.runs.start({
      tripId: trip.id,
      clientRequestId: newId('r'),
      prompt: 'SECRET-WORDS',
      scope: null,
    });
    const all = server.logs.join('\n');
    expect(all).toContain('trips.create');
    expect(all).not.toMatch(/SECRET-WORDS|example\.test|127\.0\.0\.1|snaptrip_session/);
  });
});

describe('health', () => {
  it('is ready only when the migrations are those of this release', async () => {
    const browser = server.browser();
    const ready = await browser.get('/api/ready');
    expect([ready.status, await ready.json()]).toEqual([200, { status: 'ok', release: 'dev' }]);
    await database.client.query(`UPDATE schema_migrations SET checksum = 'x' || checksum`);
    // The answer is kept for a moment.
    await new Promise((resolve) => setTimeout(resolve, 2_100));
    expect((await browser.get('/api/ready')).status).toBe(503);
    await database.client.query(`UPDATE schema_migrations SET checksum = substr(checksum, 2)`);
    expect((await browser.get('/api/health')).status).toBe(200);
  });
});

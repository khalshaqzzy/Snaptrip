import type { TripDocument } from '@snaptrip/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TestBrowser } from '../support/browser.js';
import { createTestDatabase, type TestDatabase } from '../support/database.js';
import { startServer, type TestServer } from '../support/server.js';
import { apply, newId, plannedTrip, rename, stop } from '../support/trips.js';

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
  ana = server.browser();
  await ana.signIn('ana');
  trip = await plannedTrip(ana.provider);
});

const edit = (t: TripDocument, ops: Parameters<typeof apply>[2], id = newId('m')) =>
  ana.provider.trips.applyOps({
    tripId: t.id,
    clientMutationId: id,
    baseVersion: t.version,
    ops,
  });

describe('editing a trip', () => {
  it('stores the version, the log and the index of bookings together', async () => {
    const next = await apply(ana.provider, trip, [
      stop(trip, 'a'),
      {
        type: 'upsert_booking',
        bookingId: 'bk',
        patch: { title: 'Dinner', category: 'food', amountIdr: 300_000 },
      },
      { type: 'link_booking', target: { kind: 'item', itemId: 'a' }, bookingId: 'bk' },
    ]);
    expect(next.version).toBe(trip.version + 1);
    const { rows } = await database.client.query(
      'SELECT t.version, o.actor, o.version AS logged, b.amount_idr FROM trips t JOIN trip_ops o ON o.trip_id = t.id JOIN bookings b ON b.trip_id = t.id ORDER BY o.seq DESC LIMIT 1',
    );
    expect(rows).toEqual([
      { version: next.version, actor: 'user', logged: next.version, amount_idr: 300_000 },
    ]);
    await apply(ana.provider, next, [{ type: 'remove_item', itemId: 'a' }]);
    const { rows: left } = await database.client.query('SELECT booking_id FROM bookings');
    expect(left).toEqual([]);
  });

  it('applies edits that arrive together one after the other', async () => {
    const ids = Array.from({ length: 8 }, (_, i) => `s${i}`);
    const results = await Promise.all(
      ids.map((id, i) => edit(trip, [stop(trip, id, `${String(8 + i).padStart(2, '0')}:00`)])),
    );
    expect(results.map((r) => r.status)).toEqual(ids.map(() => 'applied'));
    const stored = await ana.provider.trips.get({ tripId: trip.id });
    expect(Object.keys(stored.items).sort()).toEqual(ids);
    expect(stored.version).toBe(trip.version + ids.length);
  });

  it('knows a repeated edit long after the list in the trip forgot it', async () => {
    const id = newId('m');
    let now = await apply(ana.provider, trip, [stop(trip, 'a')], id);
    for (let i = 0; i < 55; i++) now = await apply(ana.provider, now, [rename('a', `Name ${i}`)]);
    expect(now.recentMutationIds).not.toContain(id);
    expect(await edit(now, [stop(trip, 'a')], id)).toMatchObject({
      status: 'duplicate',
      trip: { version: now.version },
    });
  });

  it('answers a refused edit as a result, so it cannot block the next one', async () => {
    const answer = await ana.post(`/api/trips/${trip.id}/ops`, {
      clientMutationId: newId('m'),
      baseVersion: trip.version,
      ops: [rename('missing', 'x')],
    });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ status: 'error' });
  });

  it('keeps the order in which stops were added', async () => {
    const next = await apply(
      ana.provider,
      trip,
      ['zebra', 'b', 'aa', 'c'].map((id) => stop(trip, id)),
    );
    const stored = await ana.provider.trips.get({ tripId: trip.id });
    expect(Object.keys(stored.items)).toEqual(['zebra', 'b', 'aa', 'c']);
    expect(Object.keys(next.items)).toEqual(Object.keys(stored.items));
  });

  it('saves within half a second', async () => {
    let now = trip;
    const took: number[] = [];
    for (let i = 0; i < 40; i++) {
      const before = performance.now();
      now = await apply(ana.provider, now, [stop(trip, `s${i}`, '10:00', i % 4)]);
      took.push(performance.now() - before);
    }
    expect(took.sort((a, b) => a - b)[Math.floor(took.length * 0.95)]).toBeLessThan(500);
  });
});

describe('undo', () => {
  it('answers a repeated undo with the first outcome', async () => {
    const id = newId('m');
    await apply(ana.provider, trip, [stop(trip, 'a')], id);
    const undo = { tripId: trip.id, mutationId: id, clientMutationId: newId('u') };
    const first = await ana.provider.trips.undoMutation(undo);
    expect(first).toMatchObject({ revertedCount: 1, keptCount: 0 });
    expect(first.trip.version).toBe(trip.version + 2);
    expect(await ana.provider.trips.undoMutation(undo)).toEqual(first);
  });

  it('does not know a change that never happened', async () => {
    await expect(
      ana.provider.trips.undoMutation({
        tripId: trip.id,
        mutationId: 'never',
        clientMutationId: newId('u'),
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('proposals of the agent', () => {
  const work = async (script: typeof server.agent.script) => {
    server.agent.script = script;
    const run = await ana.provider.runs.start({
      tripId: trip.id,
      clientRequestId: newId('r'),
      prompt: 'Change something',
      scope: null,
    });
    const events = [];
    for await (const event of ana.provider.runs.events({ runId: run.id, afterSeq: 0 })) {
      events.push(event);
    }
    return { run, events };
  };
  const later = (itemId: string, startTime: string) => ({
    type: 'update_item' as const,
    itemId,
    patch: { startTime },
  });

  beforeEach(async () => {
    trip = await apply(ana.provider, trip, [
      stop(trip, 'a'),
      { type: 'set_lock', itemId: 'a', locked: true },
    ]);
  });

  it('holds back what the traveler protected and applies it after a yes', async () => {
    const { run, events } = await work(async (turn) => {
      await turn.read();
      expect((await turn.edit([later('a', '15:00')])).status).toBe('held');
    });
    expect(events.map((e) => e.type)).toEqual(['approval.requested', 'run.finished']);
    expect((await ana.provider.trips.get({ tripId: trip.id })).items.a!.startTime).toBe('10:00');
    const [approval] = await ana.provider.approvals.list({ tripId: trip.id });
    expect(approval).toMatchObject({ status: 'pending', runId: run.id });
    expect((await ana.provider.trips.list({}))[0]!.attention).toBe('needs_approval');
    const [first, second] = await Promise.all([
      ana.provider.approvals.approve({ approvalId: approval!.id }),
      ana.provider.approvals.approve({ approvalId: approval!.id }),
    ]);
    expect(first.trip.items.a!.startTime).toBe('15:00');
    expect(second.trip.version).toBe(first.trip.version);
    // Undo of the turn also takes back what was approved after it.
    const undone = await ana.provider.trips.undoTurn({
      tripId: trip.id,
      turnId: run.turnId,
      clientMutationId: newId('u'),
    });
    expect(undone.trip.items.a!.startTime).toBe('10:00');
  });

  it('is outdated once the traveler changed the same thing, and replaced by a newer one', async () => {
    await work(async (turn) => {
      await turn.read();
      await turn.edit([later('a', '15:00')]);
    });
    await work(async (turn) => {
      await turn.read();
      await turn.edit([later('a', '16:00')]);
    });
    const statuses = async () =>
      (await ana.provider.approvals.list({ tripId: trip.id })).map((a) => a.status);
    expect(await statuses()).toEqual(['stale', 'pending']);
    const now = await ana.provider.trips.get({ tripId: trip.id });
    await apply(ana.provider, now, [later('a', '09:00')]);
    expect(await statuses()).toEqual(['stale', 'stale']);
    const [, approval] = await ana.provider.approvals.list({ tripId: trip.id });
    const answer = await ana.provider.approvals.approve({ approvalId: approval!.id });
    expect(answer).toMatchObject({
      approval: { status: 'stale' },
      trip: { items: { a: { startTime: '09:00' } } },
    });
    expect((await ana.provider.trips.list({}))[0]!.attention).toBeNull();
  });

  it('expires after a day', async () => {
    await work(async (turn) => {
      await turn.read();
      await turn.edit([later('a', '15:00')]);
    });
    server.runtime.skip(25 * 3_600_000);
    const [approval] = await ana.provider.approvals.list({ tripId: trip.id });
    expect(approval!.status).toBe('expired');
  });

  it('never lets the agent unlock, pay or replace most of a plan', async () => {
    trip = await apply(ana.provider, trip, [
      ...['b', 'c', 'd', 'e'].map((id, i) => stop(trip, id, `1${i + 1}:00`)),
      {
        type: 'upsert_booking',
        bookingId: 'bk',
        patch: { title: 'B', category: 'activity', amountIdr: 100_000 },
      },
      { type: 'link_booking', target: { kind: 'item', itemId: 'b' }, bookingId: 'bk' },
    ]);
    const outcomes: string[] = [];
    await work(async (turn) => {
      await turn.read();
      const paid = { type: 'upsert_booking', bookingId: 'bk', patch: { paymentStatus: 'paid' } };
      outcomes.push((await turn.edit([{ type: 'set_lock', itemId: 'a', locked: false }])).status);
      outcomes.push((await turn.edit([paid as never])).status);
      // One stop at a time stays below the limit, until together they do not.
      for (const itemId of ['c', 'd', 'e']) {
        outcomes.push((await turn.edit([{ type: 'remove_item', itemId }])).status);
      }
    });
    expect(outcomes).toEqual(['error', 'error', 'applied', 'applied', 'held']);
  });

  it('takes nothing more in once a change waits for the traveler', async () => {
    const outcomes: string[] = [];
    await work(async (turn) => {
      await turn.read();
      outcomes.push((await turn.edit([later('a', '15:00')])).status);
      outcomes.push((await turn.edit([stop(trip, 'z', '18:00')])).status);
    });
    expect(outcomes).toEqual(['held', 'error']);
  });

  it('does not let a read that overtakes an edit hide a newer one of the traveler', async () => {
    trip = await apply(ana.provider, trip, [stop(trip, 'b', '13:00')]);
    let status = '';
    await work(async (turn) => {
      await turn.read();
      await apply(ana.provider, trip, [rename('b', 'Mine')]);
      const edit = turn.edit([rename('b', 'Agent')]);
      await Promise.all([turn.read(), edit.then((outcome) => (status = outcome.status))]);
    });
    expect(status).toBe('conflict');
  });

  it('can be taken back again after an approval that came after an undo', async () => {
    const { run } = await work(async (turn) => {
      await turn.read();
      await turn.edit([stop(trip, 'z', '18:00')]);
      await turn.edit([later('a', '15:00')]);
    });
    const undo = () =>
      ana.provider.trips.undoTurn({
        tripId: trip.id,
        turnId: run.turnId,
        clientMutationId: newId('u'),
      });
    const undone = async () => (await ana.provider.runs.list({ tripId: trip.id })).at(-1)!.undone;
    await undo();
    expect(await undone()).toEqual({ reverted: 1, kept: 0 });
    const [approval] = await ana.provider.approvals.list({ tripId: trip.id });
    await ana.provider.approvals.approve({ approvalId: approval!.id });
    expect(await undone()).toBeNull();
    expect((await undo()).trip.items.a!.startTime).toBe('10:00');
  });

  it('lets an edit of the traveler win over an agent that has not seen it', async () => {
    trip = await apply(ana.provider, trip, [stop(trip, 'b', '13:00')]);
    const outcomes: string[] = [];
    await work(async (turn) => {
      await turn.read();
      await apply(ana.provider, trip, [rename('b', 'Mine')]);
      outcomes.push((await turn.edit([rename('b', 'Agent')])).status);
      await turn.read();
      outcomes.push((await turn.edit([later('b', '14:00')])).status);
    });
    expect(outcomes).toEqual(['conflict', 'applied']);
    const { items } = await ana.provider.trips.get({ tripId: trip.id });
    expect(items.b).toMatchObject({ label: 'Mine', startTime: '14:00' });
  });
});

describe('a trip that grows without end', () => {
  // Four large writes take a while on a busy machine.
  it('is full at some point, and can still be made smaller', { timeout: 20_000 }, async () => {
    let now = trip;
    const add = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => stop(trip, `s${from + i}`));
    for (let i = 0; i < 4; i++) now = await apply(ana.provider, now, add(i * 100, 100));
    expect(await edit(now, add(400, 1))).toMatchObject({
      status: 'error',
      error: { message: 'This trip is full. Remove something first' },
    });
    await apply(ana.provider, now, [{ type: 'remove_item', itemId: 's0' }]);
  });
});

describe('deleting a trip', () => {
  it('leaves no agent at work, even for a message that came at the same moment', async () => {
    const aborted: Promise<void>[] = [];
    let begun = 0;
    server.agent.script = async ({ signal }) => {
      begun += 1;
      const gone = new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve()),
      );
      aborted.push(gone);
      await gone;
    };
    for (let i = 0; i < 8; i++) {
      const t = await plannedTrip(ana.provider);
      await Promise.allSettled([
        ana.provider.runs.start({
          tripId: t.id,
          clientRequestId: newId('r'),
          prompt: 'x',
          scope: null,
        }),
        ana.provider.trips.delete({ tripId: t.id }),
      ]);
    }
    await Promise.all(aborted);
    expect(aborted).toHaveLength(begun);
  });

  it('takes its public page offline', async () => {
    const story = JSON.stringify({ title: 'x' });
    await database.client.query(
      `INSERT INTO stories (slug, trip_id, provenance, status, story, published_at)
       VALUES ('mine', $1, 'community', 'public', $2, now())`,
      [trip.id, story],
    );
    await ana.provider.trips.delete({ tripId: trip.id });
    await expect(ana.provider.stories.get({ slug: 'mine' })).rejects.toMatchObject({
      code: 'GONE',
    });
  });

  it('stops the run at work and removes every row of it', async () => {
    server.agent.script = async (turn) => {
      await turn.read();
      await turn.edit([stop(trip, 'z')]);
      await new Promise(() => undefined);
    };
    await ana.provider.runs.start({
      tripId: trip.id,
      clientRequestId: newId('r'),
      prompt: 'x',
      scope: null,
    });
    await ana.provider.trips.delete({ tripId: trip.id });
    const { rows } = await database.client.query(
      `SELECT (SELECT count(*) FROM trips) + (SELECT count(*) FROM trip_ops) +
              (SELECT count(*) FROM agent_runs) + (SELECT count(*) FROM run_events) AS left`,
    );
    expect(rows).toEqual([{ left: 0 }]);
  });
});

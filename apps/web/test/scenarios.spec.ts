import {
  computeLedger,
  diagnoseTrip,
  itemsInDay,
  type RunEvent,
  type SnaptripDataProvider,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLUEPRINTS } from '../src/lib/data/mock/blueprints.js';
import { parseTripPrompt } from '@snaptrip/shared';
import { sensibleStart } from '../src/lib/data/mock/scenarios.js';
import { memoryFlags } from '../src/lib/data/mock/state.js';
import { createMockHarness } from './mockHarness.js';
import { PDF_BYTES, PNG_BYTES } from './contract/providerContract.js';

// The numbers match the scenario list in .agents/implementationPhases.md, section 0.4.

let h: ReturnType<typeof createMockHarness>;
let p: SnaptripDataProvider;
let trip: TripDocument;
let n = 0;
const id = () => `m-${++n}`;

const apply = async (ops: TripOp[], mutationId = id()) => {
  const current = await p.trips.get({ tripId: trip.id });
  const result = await p.trips.applyOps({
    tripId: trip.id,
    clientMutationId: mutationId,
    baseVersion: current.version,
    ops,
  });
  if (result.status !== 'applied') throw new Error(JSON.stringify(result));
  return (trip = result.trip);
};
const stop = (itemId: string, startTime = '10:00', day = 0): TripOp => ({
  type: 'add_item',
  itemId,
  dayId: trip.days[day]!.id,
  item: { type: 'activity', label: `Stop ${itemId}`, startTime, durationMin: 60 },
});
const start = (prompt: string) =>
  p.runs.start({ clientRequestId: crypto.randomUUID(), tripId: trip.id, prompt, scope: null });

/** Reads a run in the background, recording when each event arrived. */
function follow(runId: string, afterSeq = 0) {
  const events: (RunEvent & { at: number })[] = [];
  const signal = new AbortController();
  const done = (async () => {
    for await (const e of p.runs.events({ runId, afterSeq, signal: signal.signal }))
      events.push({ ...e, at: Date.now() });
  })();
  return { events, done, disconnect: () => signal.abort() };
}
async function finish(prompt: string) {
  const run = await start(prompt);
  const stream = follow(run.id);
  await h.advance(60_000);
  await stream.done;
  return { run, events: stream.events, types: stream.events.map((e) => e.type) };
}

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2027-01-02T03:00:00Z') });
  h = createMockHarness();
  p = h.provider;
  await h.completeSignIn(
    (await p.session.signIn({ returnTo: '/', intentId: null })).redirectUrl,
    'user-1',
  );
  trip = await p.trips.create({ clientMutationId: id(), setup: null });
});
afterEach(() => h.dispose());

const setDates = () =>
  apply([
    {
      type: 'set_meta',
      patch: {
        origin: { value: 'Jakarta' },
        destinations: { value: ['Bali'] },
        dates: { value: { startDate: '2027-02-12', endDate: '2027-02-15' } },
        timeZone: { value: 'Asia/Makassar' },
      },
    },
  ]);

describe('run scenarios', () => {
  it('1: cold start shows progress, commits the brief early and overlaps its reads', async () => {
    const { events, types } = await finish('4 days in Bali');
    const startedAt = Date.parse('2027-01-02T03:00:00Z');
    expect(events[0]).toMatchObject({ type: 'plan' });
    expect(events[0]!.at - startedAt).toBeLessThanOrEqual(2000);
    expect(events.find((e) => e.type === 'ops.applied')!.at - startedAt).toBeLessThanOrEqual(5000);
    const firstFinish = types.indexOf('tool.finished');
    expect(
      types.slice(0, firstFinish).filter((t) => t === 'tool.started').length,
    ).toBeGreaterThanOrEqual(2);
    const doc = await p.trips.get({ tripId: trip.id });
    expect(doc.brief.origin.provenance).toBe('assumed');
    expect(doc.brief.destinations.provenance).toBe('stated');
    expect(Object.keys(doc.items).length).toBeGreaterThanOrEqual(6);
    expect(events.at(-1)!.at - startedAt).toBeGreaterThanOrEqual(8_000);
    expect(events.at(-1)!.at - startedAt).toBeLessThanOrEqual(14_000);
  });

  it('2: a 25 second tool never leaves a gap over 10 seconds', async () => {
    const { events, types } = await finish('[slow]');
    expect(types.filter((t) => t === 'heartbeat')).toHaveLength(3);
    const gaps = events.slice(1).map((e, i) => e.at - events[i]!.at);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(10_000);
    expect(events.at(-1)!.at - events[0]!.at).toBeGreaterThanOrEqual(25_000);
  });

  it('3: a traveler edit during a run wins and the agent adapts', async () => {
    await setDates();
    await apply([stop('a')]);
    const run = await start('[concurrent]');
    const stream = follow(run.id);
    await h.advance(1000);
    await apply([{ type: 'update_item', itemId: 'a', patch: { label: 'My choice' } }]);
    await h.advance(10_000);
    await stream.done;
    expect((await p.trips.get({ tripId: trip.id })).items.a!.label).toBe('My choice');
    expect(
      stream.events.some(
        (e) => e.type === 'text.delta' && e.data.text.includes('Kept your "My choice"'),
      ),
    ).toBe(true);
    expect(stream.events.some((e) => e.type === 'ops.applied')).toBe(false);
  });

  it('4: approvals can be approved, rejected, expire or go stale', async () => {
    await setDates();
    await apply([stop('a'), { type: 'set_lock', itemId: 'a', locked: true }]);
    const request = async () => {
      await finish('[approval]');
      return (await p.approvals.list({ tripId: trip.id })).at(-1)!;
    };
    const rejected = await request();
    expect((await p.approvals.reject({ approvalId: rejected.id })).approval.status).toBe(
      'rejected',
    );

    const stale = await request();
    await apply([{ type: 'update_item', itemId: 'a', patch: { startTime: '11:00' } }]);
    const late = await p.approvals.approve({ approvalId: stale.id });
    expect(late).toMatchObject({
      approval: { status: 'stale' },
      trip: { items: { a: { startTime: '11:00' } } },
    });

    const expired = await request();
    await h.advance(25 * 3_600_000);
    expect((await p.approvals.approve({ approvalId: expired.id })).approval.status).toBe('expired');

    const approved = await request();
    expect(await p.approvals.approve({ approvalId: approved.id })).toMatchObject({
      approval: { status: 'approved' },
      trip: { items: { a: { startTime: '15:00' } } },
    });
  });

  it('5: Stop settles at once and keeps committed work', async () => {
    const run = await start('Bali');
    const stream = follow(run.id);
    await h.advance(4500);
    const before = await p.trips.get({ tripId: trip.id });
    expect(Object.keys(before.items).length).toBeGreaterThan(0);
    expect((await p.runs.stop({ runId: run.id })).status).toBe('stopped');
    await h.advance(10_000);
    await stream.done;
    expect(stream.events.at(-1)).toMatchObject({
      type: 'run.finished',
      data: { status: 'stopped' },
    });
    expect(await p.trips.get({ tripId: trip.id })).toEqual(before);
  });

  it.each([4500, 5300, 6100])(
    'a fact given while the first draft is under way (%i ms) changes that draft',
    async (at) => {
      const run = await start('4 days in Bali');
      await h.advance(at);
      await p.runs.stop({ runId: run.id });
      await finish('Make it 5 days instead');
      const doc = await p.trips.get({ tripId: trip.id });
      expect(doc.days).toHaveLength(5);
      const planned = doc.days.map((d) =>
        itemsInDay(doc, d.id).some((i) => i.type === 'activity' || i.type === 'food'),
      );
      expect(planned).toEqual([true, true, true, true, true]);
    },
  );

  it('takes a number of days on its own as the new length of the draft', async () => {
    const run = await start('4 days in Bali');
    await h.advance(4500);
    await p.runs.stop({ runId: run.id });
    await finish('Only 3 days please');
    const doc = await p.trips.get({ tripId: trip.id });
    expect(doc.days).toHaveLength(3);
    for (const day of doc.days) expect(itemsInDay(doc, day.id).length).toBeGreaterThan(0);
  });

  it('only checks a draft that was stopped after its last day', async () => {
    const run = await start('4 days in Bali');
    await h.advance(8600);
    await p.runs.stop({ runId: run.id });
    const before = await p.trips.get({ tripId: trip.id });
    const { events } = await finish('Check times and budget');
    expect(events.at(-1)).toMatchObject({
      data: { status: 'completed', message: 'Every day fits, with time for the rides' },
    });
    expect(Object.keys((await p.trips.get({ tripId: trip.id })).items)).toEqual(
      Object.keys(before.items),
    );
  });

  it('6: a dropped connection resumes without losing or repeating events', async () => {
    const { events } = await finish('[disconnect] Bali');
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    expect(events.at(-1)!.type).toBe('run.finished');
  });

  it('7: a restart interrupts the run and it can be resumed', async () => {
    const run = await start('[slow] Bali');
    await h.advance(1000);
    h.reload();
    const stream = follow(run.id);
    await h.advance(1000);
    await stream.done;
    expect(stream.events.at(-1)).toMatchObject({ data: { status: 'interrupted' } });
    const resumed = await p.runs.resume({ runId: run.id });
    const next = follow(resumed.id);
    await h.advance(30_000);
    await next.done;
    expect(next.events.at(-1)).toMatchObject({ data: { status: 'completed' } });
  });

  it.each([4500, 5300, 6100])(
    'a first draft that is resumed after %i ms plans nothing twice',
    async (at) => {
      await start('4 days in Bandung');
      await h.advance(at);
      h.reload();
      const [run] = await p.runs.list({ tripId: trip.id });
      const resumed = await p.runs.resume({ runId: run!.id });
      const next = follow(resumed.id);
      await h.advance(30_000);
      await next.done;
      const doc = await p.trips.get({ tripId: trip.id });
      const labels = Object.values(doc.items).map((i) => i.label);
      expect(new Set(labels).size).toBe(labels.length);
      for (const day of doc.days) {
        expect(itemsInDay(doc, day.id).some((i) => i.type === 'activity')).toBe(true);
      }
    },
  );

  it('8: throttling is retryable and editing still works', async () => {
    await setDates();
    const { events } = await finish('[throttled]');
    expect(events.at(-1)).toMatchObject({
      type: 'run.error',
      data: { retryable: true, error: { code: 'RATE_LIMITED' } },
    });
    expect((await apply([stop('a')])).items.a).toBeDefined();
    expect((await finish('[ask]')).events.at(-1)).toMatchObject({ data: { status: 'completed' } });
  });

  it('9: without Kiwi, older fares are shown as cached, or none at all', async () => {
    await setDates();
    const offers = async () =>
      (await finish('[kiwi-down]')).events.find((e) => e.type === 'flight_offers')!.data;
    expect(await offers()).toEqual({ source: 'unavailable', offers: [] });
    const { offers: live } = await p.travel.searchFlights({ tripId: trip.id });
    expect(await offers()).toEqual({ source: 'cached', offers: live });
    expect(live[0]!.capturedAt).toBeTruthy();
  });

  it('10 and 11: questions offer choices and research keeps its sources', async () => {
    const asked = (await finish('[ask]')).events.find((e) => e.type === 'ask_user');
    expect(asked).toMatchObject({ data: { choices: [{ id: 'ubud' }, { id: 'sanur' }] } });
    const cited = (await finish('[research]')).events.find((e) => e.type === 'research_citations');
    expect(cited).toMatchObject({
      data: {
        citations: [{ url: 'https://example.com/advice' }],
        searchSuggestionsHtml: expect.any(String),
      },
    });
  });

  it('12: turn undo keeps the item the traveler edited', async () => {
    const { run } = await finish('Bali');
    const doc = await p.trips.get({ tripId: trip.id });
    const mine = Object.keys(doc.items)[0]!;
    trip = doc;
    await apply([{ type: 'update_item', itemId: mine, patch: { label: 'Mine' } }]);
    const result = await p.trips.undoTurn({
      tripId: trip.id,
      turnId: run.turnId,
      clientMutationId: id(),
    });
    expect(Object.values(result.trip.items).map((i) => i.label)).toEqual(['Mine']);
    expect(result.keptCount).toBeGreaterThanOrEqual(1);
    expect(result.revertedCount).toBeGreaterThan(4);
  });
});

describe('booking proofs', () => {
  const upload = (fileName: string, bytes = PDF_BYTES) =>
    p.proofs.upload({ tripId: trip.id, fileName, bytes });
  const confirm = (proofId: string, over: object = {}) =>
    p.proofs.confirm({
      proofId,
      bookingIndex: 0,
      paymentStatus: 'paid',
      itemIds: null,
      amountIdr: null,
      clientMutationId: id(),
      baseVersion: trip.version,
      ...over,
    });

  it('13: a round trip is one booking and exposes a new conflict with lunch', async () => {
    await setDates();
    await apply([
      {
        type: 'add_item',
        itemId: 'out',
        dayId: trip.days[0]!.id,
        item: {
          type: 'flight',
          label: 'Out',
          startTime: '07:00',
          endTime: '09:55',
          startZone: 'Asia/Jakarta',
          endZone: 'Asia/Makassar',
          flight: { from: 'CGK', to: 'DPS', number: null, international: false },
        },
      },
      {
        type: 'add_item',
        itemId: 'back',
        dayId: trip.days[3]!.id,
        item: {
          type: 'flight',
          label: 'Back',
          startTime: '18:00',
          flight: { from: 'DPS', to: 'CGK', number: null, international: false },
        },
      },
      stop('lunch', '12:30'),
    ]);
    const conflicts = async (doc: TripDocument) =>
      diagnoseTrip(doc, await p.trips.getLiveContext({ tripId: doc.id }))
        .filter((d) => d.severity === 'error')
        .map((d) => d.code);
    expect(await conflicts(trip)).toEqual([]);
    const proof = await upload('round-trip.pdf');
    expect(proof.matches).toEqual([['back', 'out']]);
    const result = await confirm(proof.id, { itemIds: ['out', 'back'] });
    if (result.status !== 'applied') throw new Error(JSON.stringify(result));
    expect(Object.keys(result.trip.items)).toHaveLength(3);
    expect(computeLedger(result.trip)).toMatchObject({
      projectedIdr: 3_450_000,
      paidIdr: 3_450_000,
    });
    expect(await conflicts(result.trip)).toEqual(['FLIGHT_BUFFER_MISSED']);
  });

  it('14: reports unusable files, unknown payment and ambiguous matches', async () => {
    await setDates();
    expect(await upload('encrypted.pdf')).toMatchObject({ status: 'failed', failure: 'ENCRYPTED' });
    expect(await upload('photo.png', new TextEncoder().encode('<svg/>'))).toMatchObject({
      failure: 'UNSUPPORTED',
    });
    expect((await upload('unknown-payment.pdf')).extraction!.bookings[0]!.paymentStatus).toBe(
      'unknown',
    );
    const flight = (itemId: string): TripOp => ({
      type: 'add_item',
      itemId,
      dayId: trip.days[0]!.id,
      item: {
        type: 'flight',
        label: itemId,
        flight: { from: 'CGK', to: 'DPS', number: null, international: false },
      },
    });
    await apply([flight('f1'), flight('f2')]);
    expect((await upload('ambiguous.pdf')).matches).toEqual([['f1', 'f2']]);
  });

  it('leaves a foreign total unpriced until the traveler enters rupiah', async () => {
    await setDates();
    const result = await confirm((await upload('foreign.pdf')).id);
    if (result.status !== 'applied') throw new Error(JSON.stringify(result));
    expect(Object.values(result.trip.bookings)).toMatchObject([
      { amountIdr: null, originalAmount: 320, originalCurrency: 'SGD' },
    ]);
  });
});

it('15: a remix stopped early leaves the rest marked as not checked', async () => {
  const setup = {
    origin: 'Surabaya',
    startDate: '2027-03-01',
    travelers: { adults: 1, children: 0, infants: 0 },
    targetBudgetIdr: null,
    transportPreference: 'AUTO' as const,
    note: '',
  };
  const { trip: remix, run } = await p.remix.start({
    clientRequestId: crypto.randomUUID(),
    slug: 'bali-temples-and-coffee',
    setup,
  });
  await h.advance(4000);
  await p.runs.stop({ runId: run.id });
  const { entries } = await p.remix.diff({ tripId: remix.id });
  const changed = entries.findIndex((e) => e.state === 'adapted');
  expect(changed).toBeGreaterThan(0);
  expect(entries.map((e) => [e.state, e.progress])).toEqual([
    ...Array.from({ length: changed }, () => ['kept', 'checked']),
    ['adapted', 'adapted'],
    ...Array.from({ length: entries.length - changed - 1 }, () => [
      'needs_attention',
      'not_checked',
    ]),
  ]);
  // A coffee stop is only ever traded for another one.
  expect(entries[changed]).toMatchObject({
    label: expect.stringMatching(/coffee/i) as string,
    originalLabel: expect.stringMatching(/coffee|pour-over/i) as string,
  });
});

describe('a first draft', () => {
  it.each([
    '4 days in Bali for 2 from Jakarta, budget 8jt, temples and coffee',
    'A long weekend in Yogyakarta with street food, budget 3jt',
    '6 days in Tokyo for 2 from Jakarta, small neighbourhoods',
    '3 days in Singapore for 2 from Jakarta by train',
    'A weekend in Yogyakarta from Jakarta by train',
    '4 days in Seoul for two from Surabaya',
    '5 days in Tokyo from Jakarta for 2 people, 10-14 Mar 2027, budget 30jt',
    '10 days in Seoul and Busan for 2 from Jakarta',
  ])('has no stop that cannot be reached: %s', async (prompt) => {
    const draft = await p.trips.create({ clientMutationId: id(), setup: null });
    await p.runs.start({
      clientRequestId: crypto.randomUUID(),
      tripId: draft.id,
      prompt,
      scope: null,
    });
    await h.advance(60_000);
    expect((await p.runs.list({ tripId: draft.id }))[0]!.status).toBe('completed');
    const doc = await p.trips.get({ tripId: draft.id });
    const live = await p.trips.getLiveContext({ tripId: draft.id });
    expect(Object.keys(doc.items).length).toBeGreaterThan(4);
    expect(
      diagnoseTrip(doc, live)
        .filter((d) => d.severity === 'error')
        .map((d) => d.message),
    ).toEqual([]);
    const visits = Object.values(doc.items).filter((i) => i.type !== 'flight' && i.type !== 'stay');
    expect(new Set(visits.map((i) => i.label)).size).toBe(visits.length);
    expect(
      visits
        .filter((i) => {
          const [from, to] = sensibleStart(i.label);
          return i.startTime! < from || i.startTime! > to;
        })
        .map((i) => `${i.label} at ${i.startTime}`),
    ).toEqual([]);
  });

  it.each(['3 days in Tokyo', '3 days in Seoul', '4 days in Bali for 2, budget 5jt'])(
    'prices a bed as the comparison does and a meal as in a longer trip: %s',
    async (prompt) => {
      const draft = await p.trips.create({ clientMutationId: id(), setup: null });
      await p.runs.start({
        clientRequestId: crypto.randomUUID(),
        tripId: draft.id,
        prompt,
        scope: null,
      });
      await h.advance(60_000);
      const doc = await p.trips.get({ tripId: draft.id });
      const stay = Object.values(doc.items).find((i) => i.type === 'stay')!;
      const options = await p.travel.compareStays({ tripId: draft.id, itemId: stay.id });
      const kind = options.find((o) => o.label === stay.label)!;
      const nightly = doc.bookings[stay.bookingId!]!.amountIdr! / (doc.days.length - 1);
      expect(nightly).toBeGreaterThanOrEqual(kind.nightlyMinIdr);
      expect(nightly).toBeLessThanOrEqual(kind.nightlyMaxIdr);
      for (const b of Object.values(doc.bookings).filter((b) => b.category === 'food'))
        expect(b.amountIdr).toBeLessThan(1_000_000);
    },
  );

  it('says which days are still free, and fills one when asked', async () => {
    const draft = await p.trips.create({ clientMutationId: id(), setup: null });
    const say = async (prompt: string) => {
      await p.runs.start({
        clientRequestId: crypto.randomUUID(),
        tripId: draft.id,
        prompt,
        scope: null,
      });
      await h.advance(60_000);
      const run = (await p.runs.list({ tripId: draft.id })).at(-1)!;
      const events = [];
      for await (const e of p.runs.events({ runId: run.id, afterSeq: 0 })) events.push(e);
      return events.flatMap((e) => (e.type === 'text.delta' ? [e.data.text] : [])).join('');
    };
    const text = await say('14 days in Seoul and Busan for 2 from Jakarta');
    expect(text).toMatch(/still free\. I plan one place per trip, so start another one for Busan/);
    await say('Fill Day 13');
    const doc = await p.trips.get({ tripId: draft.id });
    expect(itemsInDay(doc, doc.days[12]!.id).filter((i) => i.type !== 'stay')).toHaveLength(2);
  });

  it('makes only the stop or day that was asked about cheaper', async () => {
    const draft = await p.trips.create({ clientMutationId: id(), setup: null });
    const start = async (prompt: string, scope: { dayId: string; itemId: string } | null) => {
      await p.runs.start({ clientRequestId: crypto.randomUUID(), tripId: draft.id, prompt, scope });
      await h.advance(60_000);
      return p.trips.get({ tripId: draft.id });
    };
    const before = await start('4 days in Bali for 2 from Jakarta', null);
    const meal = Object.values(before.items).findLast((i) => i.type === 'food' && i.bookingId)!;
    const after = await start(`Find a cheaper alternative for ${meal.label}`, {
      dayId: meal.dayId!,
      itemId: meal.id,
    });
    const changed = Object.values(after.items).filter((i) => i.label !== before.items[i.id]!.label);
    expect(changed.map((i) => i.id)).toEqual([meal.id]);
  });

  it('asks where in a country, and keeps what was said before', async () => {
    const { events } = await finish('8 days in Japan for 3 from Surabaya, budget 40jt');
    const asked = events.find((e) => e.type === 'ask_user');
    expect(asked?.data).toMatchObject({ question: 'Where in Japan?' });
    expect(asked?.type === 'ask_user' && asked.data.choices.map((c) => c.label)).toEqual([
      'Tokyo',
      'Kyoto',
      'Osaka',
    ]);
    await finish('Use Tokyo');
    const doc = await p.trips.get({ tripId: trip.id });
    expect(doc.days).toHaveLength(8);
    expect(doc.brief).toMatchObject({
      destinations: { value: ['Tokyo'] },
      origin: { value: 'Surabaya' },
      travelers: { value: { adults: 3 } },
      targetBudgetIdr: { value: 40_000_000 },
    });
  });

  it.each([
    ['4 days in Bali for two', 2],
    ['Weekend in Bandung for 4 from Jakarta', 4],
    ['Bali for 4 days', null],
  ])('reads the number of people in "%s"', (prompt, people) => {
    expect(parseTripPrompt(prompt).travelers).toBe(people);
  });
});

describe('the dates of a message', () => {
  // 28 December 2026 is a Monday.
  const at = (prompt: string) => parseTripPrompt(prompt, Date.parse('2026-12-28T03:00:00Z'));
  it.each([
    ['Bandung for 2 next weekend', '2027-01-09', '2027-01-10'],
    ['Bandung this weekend', '2027-01-02', '2027-01-03'],
    ['long weekend in Bali next weekend', '2027-01-08', '2027-01-10'],
    ['3 hari di Bali besok', '2026-12-29', '2026-12-31'],
  ])('knows the days of "%s"', (prompt, startDate, endDate) =>
    expect(at(prompt).dates).toEqual({ startDate, endDate }),
  );
  it.each([
    ['5 days in Bali in March', '2027-03-10'],
    ['a weekend in Singapore in March', '2027-03-06'],
    ['a weekend in Bandung', '2027-01-16'],
    ['5 days in Bali', null],
  ])('only assumes where "%s" starts', (prompt, around) =>
    expect(at(prompt)).toMatchObject({ dates: null, around }),
  );
});

describe('a request about one stop or day', () => {
  const says = (events: RunEvent[]) =>
    events.findLast((e) => e.type === 'run.finished')?.data as { message: string };
  beforeEach(async () => {
    await setDates();
    await apply([
      {
        ...stop('a'),
        item: { type: 'activity', label: 'Palace garden', startTime: '10:00', durationMin: 60 },
      } as TripOp,
      {
        ...stop('b', '13:00'),
        item: { type: 'food', label: 'Noodle lunch', startTime: '13:00', durationMin: 60 },
      } as TripOp,
      {
        ...stop('c', '15:00'),
        item: { type: 'activity', label: 'Harbour walk', startTime: '15:00', durationMin: 60 },
      } as TripOp,
      {
        ...stop('d', '15:00', 2),
        item: { type: 'activity', label: 'Village walk', startTime: '15:00', durationMin: 60 },
      } as TripOp,
    ]);
  });

  it('moves a stop to the day and time that were named', async () => {
    const { events } = await finish('Move Harbour walk to Saturday');
    expect(says(events).message).toBe('Harbour walk is on Day 2 at 15:00');
    expect((await p.trips.get({ tripId: trip.id })).items.c!.dayId).toBe(trip.days[1]!.id);
    await finish('Move the palace garden to day 2 at 4pm');
    const doc = await p.trips.get({ tripId: trip.id });
    expect(doc.items.a).toMatchObject({ dayId: trip.days[1]!.id, startTime: '16:00' });
    expect(itemsInDay(doc, trip.days[1]!.id).map((i) => i.id)).toEqual(['c', 'a']);
  });

  it('says where a moved stop was', async () => {
    const { events } = await finish('Move Harbour walk to 17:00');
    const end = events.at(-1);
    if (end?.type !== 'run.finished') throw new Error('The run did not finish');
    expect(end.data.receipt?.changes).toEqual([
      expect.objectContaining({
        id: 'c',
        stop: expect.objectContaining({ day: 1, startTime: '17:00' }),
        from: { day: 1, startTime: '15:00' },
      }),
    ]);
  });

  it('asks which stop when the name fits more than one', async () => {
    const { events } = await finish('Remove the walk');
    expect(says(events).message).toBe('2 stops fit that name');
    expect(Object.keys((await p.trips.get({ tripId: trip.id })).items)).toHaveLength(4);
  });

  it('removes a stop, but asks first when it is locked', async () => {
    await finish('Remove Noodle lunch');
    await apply([{ type: 'set_lock', itemId: 'c', locked: true }]);
    const { types } = await finish('Remove Harbour walk');
    expect(types).toContain('approval.requested');
    expect(Object.keys((await p.trips.get({ tripId: trip.id })).items).sort()).toEqual([
      'a',
      'c',
      'd',
    ]);
  });

  it('takes one visit out of a full day and keeps the meal', async () => {
    await finish('Make day 1 more relaxed');
    const doc = await p.trips.get({ tripId: trip.id });
    expect(doc.items.c!.dayId).toBeNull();
    expect(doc.items.b!.dayId).toBe(trip.days[0]!.id);
  });

  it('says when it cannot do something, and what it can do', async () => {
    const { events } = await finish('Sing me a song');
    expect(says(events)).toMatchObject({ message: 'I cannot do that yet' });
    expect(events.some((e) => e.type === 'ops.applied')).toBe(false);
  });

  it('works around a declined move by starting the rest of that day later', async () => {
    await apply([{ type: 'set_lock', itemId: 'a', locked: true }]);
    await finish('[approval]');
    const [approval] = await p.approvals.list({ tripId: trip.id });
    await p.approvals.adapt({ approvalId: approval!.id });
    await h.advance(60_000);
    const doc = await p.trips.get({ tripId: trip.id });
    expect(doc.items.a!.startTime).toBe('10:00');
    expect(doc.items.b!.startTime).toBe('14:00');
    expect(doc.items.d!.startTime).toBe('15:00');
  });
});

describe('Koper on a full trip', () => {
  let demo: ReturnType<typeof createMockHarness>;
  let tripId: string;
  beforeEach(async () => {
    demo = createMockHarness({ seedDemoTrips: true });
    await demo.completeSignIn(
      (await demo.provider.session.signIn({ returnTo: '/', intentId: null })).redirectUrl,
      'user-1',
    );
    tripId = (await demo.provider.trips.list({})).find((t) => t.destinations.includes('Bali'))!.id;
  });
  afterEach(() => demo.dispose());

  const say = async (prompt: string) => {
    await demo.provider.runs.start({
      clientRequestId: crypto.randomUUID(),
      tripId,
      prompt,
      scope: null,
    });
    await demo.advance(60_000);
    const [run] = await demo.provider.runs.list({ tripId });
    expect(run!.status).toBe('completed');
  };
  const read = async () => {
    const doc = await demo.provider.trips.get({ tripId });
    return { doc, live: await demo.provider.trips.getLiveContext({ tripId }) };
  };
  const problems = async () => {
    const { doc, live } = await read();
    return diagnoseTrip(doc, live)
      .filter((d) => d.severity !== 'info')
      .map((d) => d.message);
  };

  it('adds a stop where it fits, without a new problem elsewhere', async () => {
    const before = await read();
    const known = await problems();
    await say('Add a coffee stop on Day 1');
    const { doc } = await read();
    const [added, ...more] = Object.values(doc.items).filter((i) => !before.doc.items[i.id]);
    expect(more).toEqual([]);
    const [from, to] = sensibleStart(added!.label);
    expect(added!.dayId).not.toBeNull();
    expect(added!.startTime! >= from && added!.startTime! <= to).toBe(true);
    expect(await problems()).toEqual(known);
    for (const [itemId, item] of Object.entries(before.doc.items))
      expect(doc.items[itemId]).toMatchObject({ dayId: item.dayId, startTime: item.startTime });
  });

  it('shortens a day with too much travel', async () => {
    expect((await problems()).some((m) => m.startsWith('Day 3 has'))).toBe(true);
    await say('Cut the travel on Day 3');
    expect(await problems()).toEqual([]);
    const { doc } = await read();
    expect(itemsInDay(doc, doc.days[2]!.id).length).toBeGreaterThan(1);
  });

  it('makes the day work again after a flight moved', async () => {
    await say('[approval]');
    const [ask] = await demo.provider.approvals.list({ tripId });
    await demo.provider.approvals.approve({ approvalId: ask!.id });
    expect((await problems()).some((m) => m.includes('lands'))).toBe(true);
    const { doc: before } = await read();
    await say('Fix the timing on Day 1');
    const { doc, live } = await read();
    expect(diagnoseTrip(doc, live).filter((d) => d.severity === 'error')).toEqual([]);
    // Nothing is thrown away, and what is paid or booked stays where it is.
    expect(Object.keys(doc.items).sort()).toEqual(Object.keys(before.items).sort());
    expect(itemsInDay(doc, null)).toEqual(itemsInDay(before, null));
  });

  it('prices a copied trip from the original, category by category', async () => {
    const setup = {
      origin: 'Surabaya',
      startDate: '2027-03-01',
      travelers: { adults: 3, children: 0, infants: 0 },
      targetBudgetIdr: null,
      transportPreference: 'AUTO' as const,
      note: '',
    };
    const { remix, trips } = demo.provider;
    const { trip: copy } = await remix.start({
      clientRequestId: crypto.randomUUID(),
      slug: 'bali-temples-and-coffee',
      setup,
    });
    await demo.advance(60_000);
    const { original } = await remix.diff({ tripId: copy.id });
    const doc = await trips.get({ tripId: copy.id });
    const total = (category: string) =>
      Object.values(doc.bookings)
        .filter((b) => b.category === category)
        .reduce((sum, b) => sum + (b.amountIdr ?? 0), 0);
    const each = original!.costs!.byCategory as Record<string, number>;
    for (const category of ['stay', 'food', 'activity'])
      expect(Math.abs(total(category) - each[category]! * 3), category).toBeLessThanOrEqual(60_000);
  });

  it('drafts a stay that the comparison also offers', async () => {
    const { trips, runs, travel } = demo.provider;
    const draft = await trips.create({ clientMutationId: id(), setup: null });
    await runs.start({
      clientRequestId: crypto.randomUUID(),
      tripId: draft.id,
      prompt: '4 days in Bali for 2',
      scope: null,
    });
    await demo.advance(60_000);
    const doc = await trips.get({ tripId: draft.id });
    const stay = Object.values(doc.items).find((i) => i.type === 'stay')!;
    const offered = await travel.compareStays({ tripId: draft.id, itemId: stay.id });
    expect(offered.map((o) => o.label)).toContain(stay.label);
  });
});

describe('mock provider richness', () => {
  it('loads all 12 blueprints, resolves every story slug and uses /uploads/seed URLs', async () => {
    expect(BLUEPRINTS).toHaveLength(12);
    for (const bp of BLUEPRINTS) {
      const { story } = await p.stories.get({ slug: bp.slug });
      expect(story.slug).toBe(bp.slug);
      if (story.cover) {
        expect(story.cover.url).toMatch(new RegExp(`^/uploads/seed/${bp.slug}/[a-z0-9-]+\\.webp$`));
      }
    }
    const page1 = await p.feed.list({ filters: {}, cursor: null });
    expect(page1.entries).toHaveLength(12);
    expect(page1.nextCursor).toBeTruthy();
  });

  it('seeds 3 realistic trips on sign-in when enabled', async () => {
    const seeded = createMockHarness({ seedDemoTrips: true });
    const sp = seeded.provider;
    await seeded.completeSignIn(
      (await sp.session.signIn({ returnTo: '/trips', intentId: null })).redirectUrl,
      'user-1',
    );
    const summaries = await sp.trips.list({});
    expect(summaries).toHaveLength(3);

    const baliSummary = summaries.find((s) => s.destinations.includes('Bali'))!;
    expect(baliSummary).toMatchObject({
      startDate: '2027-02-12',
      endDate: '2027-02-15',
      proofCount: 1,
      publishedSlug: null,
    });
    const baliDoc = await sp.trips.get({ tripId: baliSummary.id });
    expect(baliDoc.brief.travelers.value.adults).toBe(2);
    expect(baliDoc.brief.targetBudgetIdr.value).toBe(8_500_000);
    const bookings = Object.values(baliDoc.bookings);
    expect(bookings.some((b) => b.paymentStatus === 'paid')).toBe(true);
    expect(bookings.some((b) => b.paymentStatus === 'booked_pay_later')).toBe(true);
    expect(bookings.some((b) => b.paymentStatus === 'unbooked')).toBe(true);
    expect(bookings.some((b) => b.priceSource === 'user_edited')).toBe(true);
    const findings = diagnoseTrip(baliDoc, await sp.trips.getLiveContext({ tripId: baliDoc.id }));
    expect(findings.filter((f) => f.severity === 'error')).toEqual([]);
    expect(findings.filter((f) => f.severity === 'warning')).toHaveLength(1);

    const jogjaSummary = summaries.find((s) => s.destinations.includes('Yogyakarta'))!;
    expect(jogjaSummary.publishedSlug).toBeTruthy();
    expect(jogjaSummary.attention).toBe('published');
    expect((await sp.stories.get({ slug: jogjaSummary.publishedSlug! })).isOwner).toBe(true);

    const emptySummary = summaries.find((s) => s.destinations.includes('Bandung'))!;
    expect(emptySummary.startDate).toBeNull();
    expect(emptySummary.stopsPerDay).toEqual([]);
  });

  it('plans cold-start trips across destinations, Indonesian prompts and instantaneous delay', async () => {
    const fast = createMockHarness({ delay: async () => {} });
    const fp = fast.provider;
    await fast.completeSignIn(
      (await fp.session.signIn({ returnTo: '/', intentId: null })).redirectUrl,
      'user-1',
    );
    const prompts = [
      {
        prompt: '3 hari ke Bandung dari Jakarta untuk 2 orang budget 3 juta',
        dest: 'Bandung',
        flights: false,
      },
      { prompt: '5 days in Tokyo for 2 people', dest: 'Tokyo', flights: true },
      { prompt: '3 days in Labuan Bajo from Surabaya', dest: 'Labuan Bajo', flights: true },
      { prompt: '4 days in Paris for 2 people', dest: 'Paris', flights: true },
    ];
    for (const tc of prompts) {
      const created = await fp.trips.create({ clientMutationId: id(), setup: null });
      const run = await fp.runs.start({
        clientRequestId: crypto.randomUUID(),
        tripId: created.id,
        prompt: tc.prompt,
        scope: null,
      });
      const events: RunEvent[] = [];
      for await (const e of fp.runs.events({ runId: run.id, afterSeq: 0 })) events.push(e);
      expect(events.at(-1)).toMatchObject({ type: 'run.finished', data: { status: 'completed' } });
      const doc = await fp.trips.get({ tripId: created.id });
      expect(doc.brief.destinations.value).toEqual([tc.dest]);
      const hasFlights = Object.values(doc.items).some((i) => i.type === 'flight');
      expect(hasFlights).toBe(tc.flights);
      if (tc.flights) {
        const flightEvent = events.find((e) => e.type === 'flight_offers');
        expect(flightEvent?.type === 'flight_offers' && flightEvent.data.offers.length).toBe(5);
      }
    }
  });

  it('extracts hotel, two-bookings, low-confidence and unreadable proof variants', async () => {
    await setDates();
    const hotel = await p.proofs.upload({
      tripId: trip.id,
      fileName: 'ubud-hotel.pdf',
      bytes: new TextEncoder().encode('%PDF-1.7 hotel'),
    });
    expect(hotel.extraction?.bookings).toHaveLength(1);
    expect(hotel.extraction?.bookings[0]!.category).toBe('stay');

    const two = await p.proofs.upload({
      tripId: trip.id,
      fileName: 'two-bookings-bundle.pdf',
      bytes: new TextEncoder().encode('%PDF-1.7 two'),
    });
    expect(two.extraction?.bookings).toHaveLength(2);

    const low = await p.proofs.upload({
      tripId: trip.id,
      fileName: 'low-confidence-scan.pdf',
      bytes: new TextEncoder().encode('%PDF-1.7 low'),
    });
    expect(low.extraction?.bookings[0]!.confidence).toBeLessThan(0.7);
    expect(low.extraction?.bookings[0]!.lowConfidenceFields.length).toBeGreaterThan(0);

    const unreadable = await p.proofs.upload({
      tripId: trip.id,
      fileName: 'unreadable-scan.pdf',
      bytes: new TextEncoder().encode('%PDF-1.7 bad'),
    });
    expect(unreadable).toMatchObject({ status: 'failed', failure: 'UNREADABLE' });
  });

  it('handles [slow-check] and [reject] in the publication state machine', async () => {
    await setDates();
    await apply([stop('a')]);
    const photo = await p.photos.upload({ tripId: trip.id, fileName: 'pic.png', bytes: PNG_BYTES });
    await p.photos.update({ photoId: photo.id, caption: 'Nice view [slow-check]' });

    const publishInput = {
      tripId: trip.id,
      title: 'Slow check trip',
      tripState: 'traveled' as const,
      includeCosts: true,
      includeDates: false,
    };
    expect(await p.stories.publish(publishInput)).toEqual({ status: 'checking', slug: null });
    await h.advance(3_000);
    expect((await p.stories.publication({ tripId: trip.id })).state).toBe('checking');
    await h.advance(6_000);
    expect((await p.stories.publication({ tripId: trip.id })).state).toBe('published_public');

    // Rejection flow on a second trip
    const trip2 = await p.trips.create({ clientMutationId: id(), setup: null });
    const res = await p.trips.applyOps({
      tripId: trip2.id,
      clientMutationId: id(),
      baseVersion: trip2.version,
      ops: [
        {
          type: 'set_meta',
          patch: {
            destinations: { value: ['Bali'] },
            dates: { value: { startDate: '2027-02-12', endDate: '2027-02-13' } },
          },
        },
      ],
    });
    if (res.status !== 'applied') throw new Error('expected applied');
    await p.trips.applyOps({
      tripId: trip2.id,
      clientMutationId: id(),
      baseVersion: res.trip.version,
      ops: [
        {
          type: 'add_item',
          itemId: 's1',
          dayId: res.trip.days[0]!.id,
          item: { type: 'activity', label: 'Temple visit', startTime: '09:00' },
        },
      ],
    });
    const badPhoto = await p.photos.upload({
      tripId: trip2.id,
      fileName: 'bad.png',
      bytes: PNG_BYTES,
    });
    await p.photos.update({ photoId: badPhoto.id, caption: 'Oops [reject]' });
    await p.stories.publish({
      tripId: trip2.id,
      title: 'Rejected trip',
      tripState: 'planned',
      includeCosts: false,
      includeDates: false,
    });
    await h.advance(2_000);
    expect(await p.stories.publication({ tripId: trip2.id })).toMatchObject({
      state: 'rejected',
      slug: null,
      photoId: badPhoto.id,
      reason: expect.any(String),
    });
  });

  it('honours mock dev flags: failSave, expireSession, kiwi down and failFeed', async () => {
    const flags = memoryFlags({ failFeed: 1, failSave: 1, kiwi: 'down' });
    const flagged = createMockHarness({ flags });
    const fp = flagged.provider;

    await expect(fp.feed.list({ filters: {}, cursor: null })).rejects.toMatchObject({
      code: 'UPSTREAM_DEGRADED',
    });
    expect((await fp.feed.list({ filters: {}, cursor: null })).entries.length).toBe(12);

    await flagged.completeSignIn(
      (await fp.session.signIn({ returnTo: '/', intentId: null })).redirectUrl,
      'user-1',
    );
    const created = await fp.trips.create({ clientMutationId: id(), setup: null });
    const metaOp: TripOp[] = [
      {
        type: 'set_meta',
        patch: {
          origin: { value: 'Jakarta' },
          destinations: { value: ['Bali'] },
          dates: { value: { startDate: '2027-02-12', endDate: '2027-02-14' } },
        },
      },
    ];
    await expect(
      fp.trips.applyOps({
        tripId: created.id,
        clientMutationId: id(),
        baseVersion: created.version,
        ops: metaOp,
      }),
    ).rejects.toMatchObject({ code: 'UPSTREAM_DEGRADED' });

    const saved = await fp.trips.applyOps({
      tripId: created.id,
      clientMutationId: id(),
      baseVersion: created.version,
      ops: metaOp,
    });
    expect(saved.status).toBe('applied');
    expect((await fp.travel.searchFlights({ tripId: created.id })).status).toBe('unavailable');

    flags.write({ expireSession: true });
    await expect(fp.trips.list({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(await fp.session.get({})).toBeNull();
  });
});

describe('facts that are easy to lose from a sentence', () => {
  const at = (prompt: string) => parseTripPrompt(prompt, Date.parse('2026-12-28T03:00:00Z'));
  it.each([
    ['Bali 30 January - 5 February for 2', '2027-01-30', '2027-02-05'],
    ['Bali Jan 30 to Feb 5', '2027-01-30', '2027-02-05'],
    ['Tokyo 28 December 2027 - 3 January 2028', '2027-12-28', '2028-01-03'],
    ['Bali Friday to Sunday', '2027-01-01', '2027-01-03'],
    ['Bandung Jumat sampai Minggu', '2027-01-01', '2027-01-03'],
  ])('reads both ends of "%s"', (prompt, startDate, endDate) =>
    expect(at(prompt).dates).toEqual({ startDate, endDate }),
  );
  it.each([
    ['three days in Tokyo', 3],
    ['ten days in Japan', 10],
    ['3D2N Bali', 3],
    ['3H2M ke Bali', 3],
    ['3 nights in Bali', 4],
    ['seminggu di Lombok', 7],
    ['Bali for a week, with a day at the beach', 7],
  ])('knows how long "%s" is', (prompt, days) => expect(at(prompt).days).toBe(days));
  it('says when a trip is longer than it can be', () => {
    expect(at('20 days in Bali')).toMatchObject({ days: 14, tooLong: 20 });
    expect(at('Bali 1 - 30 March')).toMatchObject({
      dates: { startDate: '2027-03-01', endDate: '2027-03-14' },
      tooLong: 30,
    });
  });
  it.each([
    ['2.000.000 per person, 3 people, Bali', 6_000_000],
    ['Bali budget 2jt per orang untuk 4 orang', 8_000_000],
    ['Bali, budget 6 juta for 3 people', 6_000_000],
  ])('counts the budget of "%s" for everyone', (prompt, budgetIdr) =>
    expect(at(prompt).budgetIdr).toBe(budgetIdr),
  );
  it.each([
    ['Ho Chi Minh City for 4 days', 'Ho Chi Minh City'],
    ['4 days in Hanoi, love coffee', 'Hanoi'],
    ['I want to go to New York for a week', 'New York'],
    ['mau ke Dieng 2 hari', 'Dieng'],
    ['a trip with friends', null],
    ['trip to somewhere warm in July', null],
    ['Honeymoon for 5 days', null],
    ['liburan ke pantai 3 hari', null],
    ['Trip to Vietnam', null],
  ])('finds the place in "%s"', (prompt, destination) =>
    expect(at(prompt).destination).toBe(destination),
  );
});

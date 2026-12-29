import type { RunEvent, SnaptripDataProvider, TripDocument } from '@snaptrip/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  allText,
  fakeChatModel,
  textOf,
  toolAnswers,
  type Asked,
  type Round,
} from '../support/chat-model.js';
import { createTestDatabase, type TestDatabase } from '../support/database.js';
import { fakeGoogleMaps, SENTINEL } from '../support/google-maps.js';
import { startServer, type TestServer } from '../support/server.js';
import { apply, newId, plannedTrip, rename, stop } from '../support/trips.js';

const PLACES = {
  one: { lat: -8.41, lng: 115.31 },
  two: { lat: -8.5, lng: 115.26 },
  // Closed every day but Monday.
  shut: {
    lat: -8.51,
    lng: 115.27,
    periods: [{ open: { day: 1, hour: 9, minute: 0 }, close: { day: 1, hour: 17, minute: 0 } }],
  },
};

let database: TestDatabase;
let server: TestServer;
let provider: SnaptripDataProvider;
let trip: TripDocument;
const env = {
  GOOGLE_CLOUD_PROJECT: 'test-project',
  GOOGLE_MAPS_SERVER_API_KEY: 'another-test-key',
};

beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(() => database.drop());
beforeEach(async () => {
  await database.empty();
  server = await startServer(database, { koper: true, env });
  fakeGoogleMaps(server.web, PLACES);
  const ana = server.browser();
  await ana.signIn('ana');
  provider = ana.provider;
  trip = await plannedTrip(provider);
  trip = await apply(provider, trip, [
    stop(trip, 'a', '09:00'),
    stop(trip, 'b', '11:00'),
    stop(trip, 'c', '14:00', 1),
    { type: 'update_item', itemId: 'a', patch: { placeId: 'one' } },
    { type: 'update_item', itemId: 'b', patch: { placeId: 'two' } },
  ]);
  return () => server.close();
});

const start = (prompt: string) =>
  provider.runs.start({ tripId: trip.id, clientRequestId: newId('r'), prompt, scope: null });
async function finished(runId: string): Promise<RunEvent[]> {
  const events: RunEvent[] = [];
  for await (const event of provider.runs.events({ runId, afterSeq: 0 })) {
    if (event.type !== 'heartbeat') events.push(event);
  }
  trip = await provider.trips.get({ tripId: trip.id });
  return events;
}
const say = async (prompt: string) => finished((await start(prompt)).id);
const of = <T extends RunEvent['type']>(events: RunEvent[], type: T) =>
  events.filter((e): e is Extract<RunEvent, { type: T }> => e.type === type);
const call = (name: string, input: unknown): Round => ({ calls: [[name, input]] });
const named = (asked: Asked, label: string) =>
  new RegExp(`(s\\d+) \\w+ "${label}"`).exec(allText(asked))![1]!;
const labels = () => Object.values(trip.items).map((i) => i.label);
const deferred = () => {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
};

describe('a message into a turn under way', () => {
  it('joins it at the next step, once, and is part of the conversation afterwards', async () => {
    const [reached, sent] = [deferred(), deferred()];
    const asked = fakeChatModel(
      server.web,
      async () => {
        reached.open();
        await sent.opened;
        return call('diagnose_trip', {});
      },
      { text: 'Checked, and no seafood\n\nNoted.' },
      { text: 'Yes' },
    );
    const run = await start('Check my trip');
    await reached.opened;
    const message = { runId: run.id, clientRequestId: newId('s'), prompt: 'oh, no seafood' };
    expect((await provider.runs.steer({ ...message, scope: null })).id).toBe(run.id);
    // The browser repeats it when the answer got lost.
    await provider.runs.steer({ ...message, scope: null });
    sent.open();
    const events = await finished(run.id);
    expect(of(events, 'steering').map((e) => e.data.state)).toEqual(['queued', 'read']);
    // The answer of a tool and a message never share an entry, or Vertex AI refuses both.
    const [results, joined] = asked[1]!.contents.slice(-2);
    expect(results!.parts.every((p) => p.functionResponse)).toBe(true);
    expect(textOf(joined)).toContain('oh, no seafood');

    await say('Still true?');
    expect(allText(asked[2]!)).toContain('oh, no seafood');
  });

  it('is read before the answer ends, and starts a run of its own after that', async () => {
    const [reached, sent] = [deferred(), deferred()];
    const asked = fakeChatModel(
      server.web,
      async () => {
        reached.open();
        await sent.opened;
        return { text: 'Too early' };
      },
      { text: 'With your last word' },
      { text: 'A new answer' },
    );
    const run = await start('What do you think?');
    await reached.opened;
    const steer = (prompt: string) =>
      provider.runs.steer({ runId: run.id, clientRequestId: newId('s'), prompt, scope: null });
    await steer('and be honest');
    sent.open();
    const events = await finished(run.id);
    expect(events.at(-1)).toMatchObject({ data: { message: 'With your last word' } });
    const next = await steer('one more');
    expect(next.id).not.toBe(run.id);
    expect((await finished(next.id)).at(-1)).toMatchObject({ data: { message: 'A new answer' } });
    expect(asked).toHaveLength(3);
  });

  it('hears what the traveler changes by hand meanwhile', async () => {
    const asked = fakeChatModel(
      server.web,
      async () => {
        trip = await provider.trips.get({ tripId: trip.id });
        await apply(provider, trip, [rename('c', 'My own idea')]);
        return call('diagnose_trip', {});
      },
      { text: 'Fine' },
    );
    await say('Check it');
    expect(toolAnswers(asked[1]!).join()).toMatch(/changed the plan by hand.*My own idea/s);
  });
});

describe('what a turn leaves for the next', () => {
  it('is the real calls and what they did, without anything that follows from Google', async () => {
    trip = await apply(provider, trip, [
      { type: 'update_item', itemId: 'c', patch: { placeId: 'shut' } },
    ]);
    const asked = fakeChatModel(
      server.web,
      (a) =>
        call('get_place_details', { stop: named(a, 'Stop c'), day: 2, start_times: ['14:00'] }),
      call('check_rides', { days: [1], ways: ['WALK'] }),
      (a) =>
        call('edit_trip', {
          changes: [{ do: 'change_stop', stop: named(a, 'Stop a'), label: 'Early walk' }],
        }),
      { text: 'The walk is early now' },
      { text: 'Second answer' },
    );
    await say('Look at it');
    expect(toolAnswers(asked[1]!).join()).toContain('closed');
    const { rows } = await database.client.query<{ transcript: unknown }>(
      'SELECT transcript FROM agent_runs',
    );
    const stored = JSON.stringify(rows[0]!.transcript);
    expect(stored).toContain('Early walk');
    expect(stored).toContain('check_rides');
    expect(stored).not.toMatch(
      new RegExp(`${SENTINEL}|sig_test|closed|fits|too late|tight|\\bmin\\b`),
    );

    await say('And now?');
    const before = asked[4]!.contents;
    expect(before[0]).toEqual({ role: 'user', parts: [{ text: 'Look at it' }] });
    const calls = before.flatMap((c) => c.parts.flatMap((p) => p.functionCall?.name ?? []));
    expect(calls).toEqual(['get_place_details', 'check_rides', 'edit_trip']);
    expect(JSON.stringify(before)).not.toContain('sig_test_opaque');
    expect(JSON.stringify(before)).toContain('The walk is early now');
  });

  it('is kept when the model fails halfway, and says that it was taken back', async () => {
    const asked = fakeChatModel(
      server.web,
      (a) => call('edit_trip', { changes: [{ do: 'remove_stop', stop: named(a, 'Stop b') }] }),
      () => new Response('{"error":{"code":400,"message":"no"}}', { status: 400 }),
    );
    const events = await say('Drop b');
    expect(events.at(-1)!.type).toBe('run.error');
    expect(labels()).not.toContain('Stop b');
    const [run] = await provider.runs.list({ tripId: trip.id });
    await provider.trips.undoTurn({
      tripId: trip.id,
      turnId: run!.turnId,
      clientMutationId: newId('u'),
    });
    asked.length = 0;
    const again = fakeChatModel(server.web, { text: 'It is back' });
    await say('Is b there?');
    expect(allText(again[0]!)).toMatch(/remove_stop|Done/);
    expect(allText(again[0]!)).toContain('took all changes of this message back');
  });

  it('keeps the short name of a stop for the whole trip', async () => {
    const asked = fakeChatModel(server.web, { text: 'One' });
    await say('Hello');
    const name = named(asked[0]!, 'Stop c');
    trip = await apply(provider, trip, [
      { type: 'remove_item', itemId: 'a' },
      stop(trip, 'z', '08:00'),
    ]);
    await say('Again');
    expect(named(asked[1]!, 'Stop c')).toBe(name);
  });
});

describe('what the server tells Koper', () => {
  it('names what went, and says what a check cannot know', async () => {
    trip = await apply(provider, trip, [
      { type: 'update_item', itemId: 'c', patch: { placeId: 'nowhere' } },
    ]);
    const asked = fakeChatModel(
      server.web,
      (a) => call('edit_trip', { changes: [{ do: 'remove_stop', stop: named(a, 'Stop b') }] }),
      call('diagnose_trip', {}),
      { text: 'One stop less' },
    );
    await say('Drop one');
    const edited = toolAnswers(asked[1]!).join();
    expect(edited).toMatch(/s\d+ removed, which was activity "Stop b" on Day 1 at 11:00/);
    expect(edited).toMatch(/Not in the plan any more since this message began.*Stop b/);
    const checked = toolAnswers(asked[2]!).join();
    expect(checked).not.toContain('Everything fits');
    expect(checked).toMatch(/holidays/);
  });

  it('counts somebody who joins later only from that day', async () => {
    const nights = { nightly_min_idr: 500_000, nightly_max_idr: 500_000 };
    const hotel = (label: string, from: number, to: number) => ({
      do: 'set_stay',
      label,
      check_in_day: from,
      check_out_day: to,
      ...nights,
    });
    const asked = fakeChatModel(
      server.web,
      call('edit_trip', { changes: [hotel('First inn', 1, 2), hotel('Second inn', 2, 4)] }),
      { text: 'Two inns' },
      (a) =>
        call('edit_trip', {
          changes: [
            { do: 'change_stop', stop: named(a, 'Stop a'), cost_idr: 30_000 },
            { do: 'change_stop', stop: named(a, 'Stop b'), cost_idr: 90_000, cost_per: 'group' },
            { do: 'change_stop', stop: named(a, 'Stop c'), cost_idr: 30_000 },
            {
              do: 'set_trip',
              adults: 3,
              partly: [{ people: 1, from_day: 2 }],
              stated: ['adults'],
            },
          ],
        }),
      { text: 'Three from day 2' },
      (a) =>
        call('edit_trip', {
          changes: [{ do: 'move_stop', stop: named(a, 'Stop a'), day: 2, start_time: '09:00' }],
        }),
      { text: 'Moved' },
    );
    await say('Plan the inns');
    await say('My brother joins us on day 2');
    const price = (label: string) => {
      const item = Object.values(trip.items).find((i) => i.label === label)!;
      return trip.bookings[item.bookingId!]!;
    };
    expect(price('First inn')).toMatchObject({ amountIdr: 500_000 });
    expect(price('Second inn').amountIdr).toBe(2_000_000);
    const stops = () => ['a', 'b', 'c'].map((n) => price(`Stop ${n}`).amountIdr);
    expect(stops()).toEqual([60_000, 90_000, 90_000]);
    // Nothing is left for Koper to put right by hand.
    expect(toolAnswers(asked[3]!).join()).not.toMatch(/correct (?:those|them)/);
    await say('Move the first stop to day 2');
    expect(allText(asked[4]!)).toContain('1 of them only from Day 2');
    expect(stops()).toEqual([90_000, 90_000, 90_000]);
  });

  it('moves no stop whose time the traveler chose, unless it is asked by name', async () => {
    trip = await apply(provider, trip, [
      { type: 'update_item', itemId: 'b', patch: { startTime: '09:30' } },
    ]);
    expect(trip.items.b!.flexibility).toBe('preferred');
    const asked = fakeChatModel(server.web, call('diagnose_trip', {}), { text: 'They overlap' });
    await say('Any problem?');
    const told = toolAnswers(asked[1]!).join();
    expect(told).toMatch(/starts before s\d+ is over/);
    expect(told).not.toContain('a fix is available');
  });
});

describe('trying before changing', () => {
  const trying = (a: Asked) =>
    call('edit_trip', {
      try: true,
      changes: [{ do: 'change_stop', stop: named(a, 'Stop a'), cost_idr: 150_000 }],
    });

  it('saves nothing, shows the cost in a question, and carries it out in the next turn', async () => {
    const asked = fakeChatModel(
      server.web,
      trying,
      call('ask_user', {
        questions: [
          {
            question: 'Pay for a guide?',
            choices: [{ label: 'Yes, a guide', trial: 't1' }, { label: 'No guide' }],
            suggested: 1,
          },
        ],
      }),
      call('use_trial', { trial: 't1' }),
      { text: 'The guide is in, Rp 300.000 more' },
    );
    const first = await say('Should we take a guide?');
    expect(toolAnswers(asked[1]!).join()).toMatch(/Tried as t1. Nothing is saved.*\+Rp.300\.000/s);
    expect(of(first, 'ops.applied')).toEqual([]);
    expect(of(first, 'questions')[0]!.data.questions[0]!.choices).toMatchObject([
      { effect: { deltaIdr: 300_000, changes: 0, needsYes: false } },
      { effect: null },
    ]);
    const second = await say('Yes, a guide');
    expect(of(second, 'ops.applied')).toHaveLength(1);
    expect(second.at(-1)).toMatchObject({
      data: { message: 'The guide is in, Rp\u00a0300.000 more' },
    });
  });

  it('refuses a trial that would do something else by now', async () => {
    const asked = fakeChatModel(
      server.web,
      trying,
      { text: 'Tried' },
      call('use_trial', { trial: 't1' }),
      { text: 'It is different now' },
    );
    await say('Try a guide');
    trip = await apply(provider, trip, [{ type: 'remove_item', itemId: 'a' }]);
    const events = await say('Do it');
    expect(of(events, 'ops.applied')).toEqual([]);
    expect(toolAnswers(asked[3]!).join()).toContain('NOT');
  });

  it('changes the dates and plans the new days in one proposal', async () => {
    fakeChatModel(
      server.web,
      call('edit_trip', {
        changes: [
          { do: 'set_trip', start_date: '2027-03-01', days: 5 },
          { do: 'add_stop', type: 'activity', label: 'Last day walk', day: 5, start_time: '10:00' },
        ],
      }),
      { text: 'New dates need your yes' },
    );
    const events = await say('Move it to March, five days');
    expect(of(events, 'approval.requested')).toHaveLength(1);
    const [approval] = await provider.approvals.list({ tripId: trip.id });
    await provider.approvals.approve({ approvalId: approval!.id });
    trip = await provider.trips.get({ tripId: trip.id });
    const added = Object.values(trip.items).find((i) => i.label === 'Last day walk')!;
    expect(trip.days).toHaveLength(5);
    expect(added.dayId).toBe(trip.days[4]!.id);
  });
});

describe('what it says', () => {
  it('speaks beside its calls, without amounts that nothing says', async () => {
    fakeChatModel(
      server.web,
      {
        text: 'I start with the rides. This saves Rp 999.000 for sure.',
        ...call('diagnose_trip', {}),
      },
      // The same words with the next call are no news.
      call('check_rides', { say: 'I start with the rides.', days: [1] }),
      { text: 'Done' },
    );
    const events = await say('Make it calmer');
    expect(of(events, 'commentary').map((e) => e.data.text)).toEqual(['I start with the rides.']);
  });

  it('speaks with a call, and keeps what fits once something else stayed where it was', async () => {
    const at = (time: string) => ({ start_time: time });
    const asked = fakeChatModel(
      server.web,
      (a) =>
        call('edit_trip', {
          say: 'I put the morning together first.',
          changes: [
            // Too long before c, which is not touched. While it is tried, b has no room either.
            { do: 'change_stop', stop: named(a, 'Stop a'), duration_min: 90, notes: 'long' },
            { do: 'move_stop', stop: named(a, 'Stop a'), day: 2, ...at('13:00') },
            { do: 'move_stop', stop: named(a, 'Stop b'), day: 2, ...at('13:20') },
          ],
        }),
      { text: 'Done' },
    );
    trip = await apply(provider, trip, [
      { type: 'update_item', itemId: 'b', patch: { durationMin: 15 } },
    ]);
    const events = await say('Put them on day 2');
    expect(of(events, 'commentary').map((e) => e.data.text)).toEqual([
      'I put the morning together first.',
    ]);
    const told = toolAnswers(asked[1]!).join();
    expect(told).toMatch(/2\. NOT done \(move_stop\)/);
    expect(told).toMatch(/3\. Done/);
  });

  it('links stops and times, and the page gets the minutes', async () => {
    fakeChatModel(
      server.web,
      (a) =>
        call('check_rides', {
          rides: [{ from: named(a, 'Stop a'), to: named(a, 'Stop b') }],
          back_by: '19:00',
        }),
      (a) => {
        expect(toolAnswers(a).join()).toMatch(/fits \[\[r1\]\]/);
        expect(toolAnswers(a).join()).not.toMatch(/10 min|600/);
        const from = named(a, 'Stop a');
        return {
          text: `From [[${from}]] it is close\n\n- **[[${from}]]** to ${named(a, 'Stop b')} takes [[r1]] and [[s99]] nothing near [[${from}|**Stop a**]].`,
        };
      },
    );
    const run = await start('How far is it?');
    const events = await finished(run.id);
    expect(events.at(-1)).toMatchObject({ data: { message: 'From Stop a it is close' } });
    const { text } = of(events, 'text.delta')[0]!.data;
    expect(text).toMatch(
      /^- \*\*\[\[s\d+\|Stop a\]\]\*\* to Stop b takes \[\[r1\|\]\] and nothing near \[\[s\d+\|Stop a\]\]\.$/,
    );
    const [refs] = of(events, 'references');
    expect(refs!.data.stops).toMatchObject([{ itemId: 'a' }]);
    expect(events.indexOf(refs!)).toBeLessThan(events.indexOf(of(events, 'text.delta')[0]!));
    expect(await provider.runs.rideTime({ runId: run.id, refId: 'r1' })).toEqual({
      minutes: 10,
      beforeMinutes: null,
      betaNotice: false,
    });
    await expect(provider.runs.rideTime({ runId: run.id, refId: 'r9' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const bob = server.browser();
    await bob.signIn('bob');
    await expect(bob.provider.runs.rideTime({ runId: run.id, refId: 'r1' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('shows an answer while it is written, and only the rest at the end', async () => {
    fakeChatModel(server.web, {
      text: 'Day 1 is light\n\nTwo stops are enough.\n\nThe evening is free.\n> Fill Day 3',
    });
    const events = await say('What do you think of day 1?');
    expect(of(events, 'answer.started').map((e) => e.data.headline)).toEqual(['Day 1 is light']);
    const parts = of(events, 'text.delta').map((e) => e.data.text);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join('')).toBe('Two stops are enough.\n\nThe evening is free.');
    expect(events.at(-1)).toMatchObject({
      data: { message: 'Day 1 is light', suggestions: ['Fill Day 3'] },
    });
  });

  it('never shows an amount that nothing says, also not for a moment', async () => {
    fakeChatModel(
      server.web,
      { text: 'It is cheap\n\nYou save Rp 999.000 with it.\n\nThat is all.' },
      { text: 'It is cheap\n\nIt costs little.' },
    );
    const events = await say('Is it cheap?');
    expect(JSON.stringify(events)).not.toContain('999.000');
    const last = events.findLastIndex((e) => e.type === 'answer.started');
    const shown = of(events.slice(last + 1), 'text.delta').map((e) => e.data.text);
    expect(shown.join('')).toBe('It costs little.');
  });

  it('takes back what it wrote when it goes on working', async () => {
    fakeChatModel(
      server.web,
      { text: 'I look at the rides\n\nOne moment.\n\n', ...call('diagnose_trip', {}) },
      { text: 'All good\n\nThe rides are short.' },
    );
    const events = await say('Check the rides');
    const began = of(events, 'answer.started').map((e) => e.data.headline);
    expect(began).toContain(null);
    const last = events.findLastIndex((e) => e.type === 'answer.started' && !e.data.headline);
    const shown = of(events.slice(last + 1), 'text.delta').map((e) => e.data.text);
    expect(shown.join('')).toBe('The rides are short.');
  });

  it('gives the sums of an earlier plan and this one, ready to say', async () => {
    const asked = fakeChatModel(
      server.web,
      (a) => call('edit_trip', { changes: [{ do: 'remove_stop', stop: named(a, 'Stop b') }] }),
      { text: 'One less' },
      call('look_back', { plan: 1, show: 'difference' }),
      { text: 'There you are' },
    );
    await say('Drop one');
    await say('What came of it?');
    expect(toolAnswers(asked[3]!).join()).toMatch(
      /the same as then\. Stops 3 then, 2 now; 3 hours at them then, 2 now/,
    );
  });

  it('compares the rides with an earlier plan', async () => {
    const asked = fakeChatModel(
      server.web,
      (a) => call('edit_trip', { changes: [{ do: 'remove_stop', stop: named(a, 'Stop b') }] }),
      call('check_rides', { days: [1], compare_with: 0 }),
      { text: 'Shorter\n\nThe rides take [[r1]].' },
      call('look_back', { plan: 1, show: 'difference' }),
      (a) => {
        // It is gone since an earlier message, and still has its name.
        const gone = /(s\d+) \w+ "Stop b"/.exec(toolAnswers(a).join())![1];
        return { text: `It was there\n\nYou had [[${gone}]] then.` };
      },
    );
    const run = await start('Less driving');
    const events = await finished(run.id);
    expect(toolAnswers(asked[2]!).join()).toMatch(/Day 1: shorter \[\[r\d\]\]/);
    const refs = of(events, 'references').flatMap((e) => e.data.times);
    expect(refs.length).toBeGreaterThan(0);

    const last = await say('What did I have before?');
    expect(of(last, 'text.delta')[0]!.data.text).toBe('You had Stop b then.');
    expect(allText(asked[3]!)).toContain('1: before "Less driving"');
    expect(toolAnswers(asked[4]!).join()).toMatch(/Gone:\s+Day 1: s\d+ \w+ "Stop b"/);
  });
});

describe('what to keep in mind', () => {
  it('is known in every message, seen and removed by the traveler, and goes with undo', async () => {
    const asked = fakeChatModel(
      server.web,
      call('keep_in_mind', { add: ['Back at the hotel by 19:00'] }),
      { text: 'I will' },
      { text: 'Hello' },
    );
    await say('We always want to be back by seven');
    await say('Hi');
    expect(textOf(asked[2]!.contents.at(-1))).toContain('w1: "Back at the hotel by 19:00"');
    const [wish] = await provider.trips.wishes({ tripId: trip.id });
    expect(wish).toMatchObject({ text: 'Back at the hotel by 19:00' });
    expect(await provider.trips.forgetWish({ tripId: trip.id, wishId: wish!.id })).toEqual([]);

    fakeChatModel(server.web, call('keep_in_mind', { add: ['No stairs'] }), { text: 'Fine' });
    await say('Mum cannot climb');
    const run = (await provider.runs.list({ tripId: trip.id })).find((r) =>
      r.prompt.includes('Mum'),
    )!;
    await provider.trips.undoTurn({
      tripId: trip.id,
      turnId: run.turnId,
      clientMutationId: newId('u'),
    });
    expect(await provider.trips.wishes({ tripId: trip.id })).toEqual([]);
  });
});

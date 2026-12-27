import { diagnoseTrip, itemsInDay, type SnaptripDataProvider } from '@snaptrip/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockHarness } from './mockHarness.js';

// Koper does what was asked, or says what it did instead. It never reports another change as success.

let h: ReturnType<typeof createMockHarness>;
let p: SnaptripDataProvider;
let tripId: string;

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2027-01-02T03:00:00Z') });
  h = createMockHarness({ seedDemoTrips: true });
  p = h.provider;
  await h.completeSignIn(
    (await p.session.signIn({ returnTo: '/', intentId: null })).redirectUrl,
    'user-1',
  );
  tripId = (await p.trips.list({})).find((t) => t.destinations.includes('Bali'))!.id;
});
afterEach(() => h.dispose());

async function say(prompt: string, id = tripId) {
  const run = await p.runs.start({ tripId: id, prompt, scope: null });
  await h.advance(90_000);
  let text = '';
  let title: string | null = null;
  let suggestions: string[] = [];
  for await (const e of p.runs.events({ runId: run.id, afterSeq: 0 })) {
    if (e.type === 'text.delta') text += e.data.text;
    if (e.type === 'run.finished') {
      title = e.data.message;
      suggestions = e.data.suggestions;
    }
  }
  return { title, text, suggestions };
}
const plan = async (id = tripId) => {
  const doc = await p.trips.get({ tripId: id });
  return doc.days.map((d) => itemsInDay(doc, d.id).map((i) => `${i.startTime} ${i.label}`));
};

describe('requests that change the plan', () => {
  it('says how many of the stops it could add', async () => {
    const { title, text } = await say('add 3 beaches on day 3');
    expect(title).toBe('Added 2 of 3 beaches on Day 3');
    expect(text).toContain('no time for more');
    expect((await plan())[2]).toHaveLength(4);
  });

  it('says so when the wanted part of the day is taken', async () => {
    const { title } = await say('Move the coffee tasting to day 2 in the morning');
    expect(title).toBe('Single-origin coffee tasting is on Day 2, but not in the morning');
    expect((await plan())[1]).toContain('17:00 Single-origin coffee tasting');
  });

  it('understands Indonesian days and meals', async () => {
    await say('Tambahkan makan siang di hari ke-2');
    expect((await plan())[1]!.at(-1)).toMatch(/lunch/);
    await say('pindahkan makan malam ke hari ke-2');
    expect((await plan())[1]!.at(-1)).toBe('19:00 Balinese garden dinner');
  });

  it('adds a stop in the words of the traveler at the time they gave', async () => {
    const { title, text } = await say('Add a scuba lesson on day 2 at 14:00');
    expect(title).toBe('Added Scuba lesson');
    expect(text).toContain('Open it to set the place');
    expect((await plan())[1]).toContain('14:00 Scuba lesson');
  });

  it('adds the stop under its plain name when it knows no more places', async () => {
    const doc = await p.trips.get({ tripId });
    const known: string[] = [];
    for (let i = 0; i < 8 && !known.includes('Added Coffee stop'); i++) {
      known.push((await say('Add a coffee stop')).title!);
    }
    expect(known.at(-1)).toMatch(/Coffee stop/);
    const now = await p.trips.get({ tripId });
    const added = Object.values(now.items).filter((i) => !doc.items[i.id]);
    expect(new Set(added.map((i) => i.label)).size).toBe(added.length);
  });

  it('fills a day that is almost empty', async () => {
    const { title } = await say('Make day 3 fuller, it is almost empty');
    expect(title).toMatch(/^Added /);
    expect((await plan())[2]).toHaveLength(3);
  });

  it('gives a moved stop a time when the place is open', async () => {
    await say('Move the rice terrace walk to day 3');
    const doc = await p.trips.get({ tripId });
    const live = await p.trips.getLiveContext({ tripId });
    expect(diagnoseTrip(doc, live).filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('names the other day when the asked day has no room', async () => {
    const { title, text } = await say('Add dinner on day 4');
    expect(title).toMatch(/on Day \d instead$/);
    expect(text).toContain('Day 4 has no good time for it');
  });

  it('swaps two days', async () => {
    const before = await plan();
    expect((await say('swap day 2 and day 3')).title).toBe('Day 2 and Day 3 have swapped');
    const after = await plan();
    expect([after[1], after[2]]).toEqual([before[2], before[1]]);
  });
});

describe('requests that leave the plan alone', () => {
  it.each([
    ['Find a cheaper hotel', 'I left your stay as it is'],
    ['cheaper flights', 'Your flight is booked, so I left it'],
    ['Add a hotel', 'Your plan has a stay already'],
    ['add a waterfall on day 9', 'Your trip has 4 days, so there is no Day 9'],
    ['Lighten Day 3', 'Day 3 is calm already'],
    ['What is the weather like in Ubud?', 'I cannot check the weather yet'],
    ['How long is day 3?', 'This is Day 3'],
    ['Who is the president?', 'I cannot answer that yet'],
    ['Make the plan amazing', 'I cannot do that yet'],
    ['undo that', 'My last answer changed nothing that is left to undo'],
  ])('%s', async (prompt, title) => {
    const before = await plan();
    expect((await say(prompt)).title).toBe(title);
    expect(await plan()).toEqual(before);
  });
});

describe('a trip longer than the ideas Koper has', () => {
  it('names the free days, fills them on request and keeps time for the rides', async () => {
    const { id } = await p.trips.create({ clientMutationId: 'long' });
    const draft = await say('9 days in Bali and Lombok from Jakarta', id);
    expect(draft.title).toBe('Your 9 days are drafted');
    const [, free] = /(Days? .+) (?:are|is) still free/.exec(draft.text) ?? [];
    expect(free).toBeDefined();
    expect(draft.suggestions[0]).toBe(`Fill ${free}`);
    // A day that has something has more than one stop.
    expect((await plan(id)).slice(1, -1).filter((day) => day.length === 1)).toEqual([]);

    expect((await say(draft.suggestions[0]!, id)).title).toBe(`${free} have a plan`);
    expect((await plan(id)).every((day) => day.length > 0)).toBe(true);
    const doc = await p.trips.get({ tripId: id });
    const live = await p.trips.getLiveContext({ tripId: id });
    expect(diagnoseTrip(doc, live).filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('moves to another stay with its real price', async () => {
    const { id } = await p.trips.create({ clientMutationId: 'stay' });
    await say('4 days in Bali from Jakarta', id);
    const stayOf = async () =>
      Object.values((await p.trips.get({ tripId: id })).items).find((i) => i.type === 'stay')!;
    const options = await p.travel.compareStays({ tripId: id, itemId: (await stayOf()).id });
    expect((await say('Use Sanur', id)).title).toBe('You now stay in Sanur');
    const stay = await stayOf();
    expect(stay.label).toMatch(/Sanur/);
    expect(JSON.stringify(options)).toContain(stay.placeId);
  });
});

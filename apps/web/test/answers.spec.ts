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
  const run = await p.runs.start({
    clientRequestId: crypto.randomUUID(),
    tripId: id,
    prompt,
    scope: null,
  });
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
    ['Lighten Day 2', 'Day 2 is calm already'],
    ['What is the weather like in Ubud?', 'I cannot check the weather yet'],
    ['Is it going to rain?', 'I cannot check the weather yet'],
    ['How long is day 3?', 'Day 3 runs from 08:30 to 12:00'],
    ['Is day 1 too busy?', 'Day 1 is a long day, but everything fits'],
    ['Apa hari 2 terlalu padat?', 'Day 2 fits, with room to spare'],
    ['When is dinner?', 'Balinese garden dinner is on Day 1 at 19:00'],
    ['Can I walk to the temple?', 'Tirta Empul spring temple is on Day 2 at 11:30'],
    ['What time is dinner on Day 1?', 'Balinese garden dinner is on Day 1 at 19:00'],
    ['What is on day 1?', 'Day 1 has 5 stops'],
    ['Is there a museum on day 2?', 'There is no museum or gallery on Day 2'],
    ['What do I still need to book?', 'Your flights and stay need nothing more'],
    ['How much on food?', 'Rp\u00a0770.000 for food'],
    ['Berapa total biaya?', 'Rp\u00a06.900.000 for the whole trip'],
    ['Hapus sarapan di Sanur', 'Your plan has no breakfast'],
    ['Pindahkan makan malam', 'Where should Balinese garden dinner go?'],
    ['Plan Kyoto on day 3', 'Kyoto needs a trip of its own'],
    ['Who is the president?', 'I cannot answer that yet'],
    ['Make the plan amazing', 'I cannot do that yet'],
    ['undo that', 'My last answer changed nothing that is left to undo'],
  ])('%s', async (prompt, title) => {
    const before = await plan();
    expect((await say(prompt)).title).toBe(title);
    expect(await plan()).toEqual(before);
  });
});

describe('a request in the words people use', () => {
  it.each([
    ['pindahkan makan malam ke jam 8', '20:00'],
    ['Change dinner to 8:30', '20:30'],
    ['Move dinner an hour later', '20:00'],
  ])('%s', async (prompt, time) => {
    const before = await plan();
    expect((await say(prompt)).title).toBe(`Balinese garden dinner is on Day 1 at ${time}`);
    expect((await plan()).flat()).toHaveLength(before.flat().length);
  });

  it('lets the traveler point at one of several stops, then does what was asked', async () => {
    const before = await plan();
    const asked = await say('Move the coffee to day 2');
    expect(asked.title).toBe('2 stops fit that name');
    expect(await plan()).toEqual(before);
    await say('Use Final coffee and craft shops in Ubud');
    expect((await plan())[1]!.join()).toContain('Final coffee and craft shops in Ubud');
  });

  it('offers to do what a question is about', async () => {
    expect((await say('Is day 1 too busy?')).suggestions).toEqual(['Make Day 1 more relaxed']);
    expect((await say('Can you make day 1 lighter?')).title).toBe('Day 1 is more relaxed');
  });
});

describe('another stop in the place of one', () => {
  const choices = async (prompt: string) => {
    const run = await p.runs.start({
      clientRequestId: crypto.randomUUID(),
      tripId,
      prompt,
      scope: null,
    });
    await h.advance(90_000);
    for await (const e of p.runs.events({ runId: run.id, afterSeq: 0 })) {
      if (e.type === 'ask_user') return e.data.choices.map((c) => c.label);
    }
    return [];
  };

  it.each([
    ['Swap the dinner for seafood', 'Seafood dinner', /dinner|street food/i],
    ['Change dinner to something vegetarian', 'Vegetarian dinner', /dinner|street food/i],
    ['Swap the coffee tasting for a museum', 'Ubud contemporary craft gallery', /./],
  ])('%s', async (prompt, first, all) => {
    const before = await plan();
    const labels = await choices(prompt);
    expect(labels[0]).toBe(first);
    expect(labels.every((label) => all.test(label))).toBe(true);
    expect(await plan()).toEqual(before);
    await say(`Use ${first}`);
    const doc = await p.trips.get({ tripId });
    // The old place would keep its old rides.
    const stop = Object.values(doc.items).find((i) => i.label === first)!;
    expect(stop.placeId ?? '').not.toMatch(/dinner|tasting/);
  });

  it('starts a day later and says what it cannot book', async () => {
    expect((await say('Start day 2 later')).title).toBe('Day 2 starts 1 h later');
    expect((await plan())[1]![0]).toBe('09:30 Tegallalang rice terrace walk');
    expect((await say('Book the hotel')).title).toBe('That is booked already');
  });
});

describe('a trip longer than the ideas Koper has', () => {
  it('names the free days, fills them on request and keeps time for the rides', async () => {
    const { id } = await p.trips.create({ clientMutationId: 'long', setup: null });
    const draft = await say('9 days in Bandung and Lombok from Jakarta', id);
    expect(draft.title).toBe('Bandung is planned, Lombok is not');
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
    const { id } = await p.trips.create({ clientMutationId: 'stay', setup: null });
    await say('4 days in Bali from Jakarta', id);
    const stayOf = async () =>
      Object.values((await p.trips.get({ tripId: id })).items).find((i) => i.type === 'stay')!;
    const options = await p.travel.compareStays({ tripId: id, itemId: (await stayOf()).id });
    expect((await say('Use Sanur', id)).title).toBe('You now stay in Sanur');
    const stay = await stayOf();
    expect(stay.label).toMatch(/Sanur/);
    expect(JSON.stringify(options)).toContain(stay.placeId);
    // Sanur is on the coast, an hour from the stops in Ubud.
    const live = await p.trips.getLiveContext({ tripId: id });
    const at = live.places[stay.placeId!]!.location!;
    expect(at.lat).toBeCloseTo(-8.68, 1);
  });
});

describe('meals, diets and days by name', () => {
  it('puts a dish in under its own name, with or without an article', async () => {
    expect((await say('ramen dinner on day 2')).title).toBe('Added Ramen dinner');
    expect((await say('Add a ramen dinner on day 2')).title).toBe(
      'Ramen dinner is on Day 2 already',
    );
    expect((await say('sushi lunch on day 3')).title).toBe('Added Sushi lunch');
    expect((await say('Tambah makan malam sate di hari ke-3')).title).toBe('Added Sate dinner');
  });

  it('never calls food halal because it is in the plan', async () => {
    const before = await plan();
    const { title, text, suggestions } = await say('Is there halal food nearby?');
    expect(title).toBe('I cannot confirm halal food yet');
    expect(text).toContain('check with the place');
    // Its label would claim what nobody has checked.
    expect(suggestions).toEqual([]);
    expect((await say('Is it wheelchair accessible?')).title).toMatch(
      /^I cannot confirm wheelchair/,
    );
    expect(await plan()).toEqual(before);
  });

  it('removes nothing from another day than the one that was named', async () => {
    const before = await plan();
    const { title, suggestions } = await say('Skip the garden dinner on day 3');
    expect(title).toBe('Day 3 has no such stop');
    expect(suggestions).toEqual(['Remove Balinese garden dinner']);
    expect(await plan()).toEqual(before);
  });

  it('starts a day at the hour that was named', async () => {
    expect((await say('Start day 2 at 9')).title).toBe('Day 2 starts at 09:00');
    expect((await plan())[1]![0]).toMatch(/^09:00/);
  });
});

it('never shows a stop in a first draft that it takes out again', async () => {
  for (const [i, prompt] of ['10 days in Tokyo for 2', '6 days in Istanbul'].entries()) {
    const { id } = await p.trips.create({ clientMutationId: `create-${i}`, setup: null });
    await p.runs.start({ clientRequestId: crypto.randomUUID(), tripId: id, prompt, scope: null });
    const seen = new Set<string>();
    for (let step = 0; step < 100; step++) {
      await h.advance(300);
      for (const item of Object.keys((await p.trips.get({ tripId: id })).items)) seen.add(item);
    }
    await h.advance(60_000);
    const { items } = await p.trips.get({ tripId: id });
    expect([...seen].filter((item) => !items[item])).toEqual([]);
  }
});

describe('everyday Indonesian', () => {
  const fresh = async () => {
    const trip = await p.trips.create({ clientMutationId: 'mut-new', setup: null });
    await say('4 days in Bali for 2 people', trip.id);
    return trip.id;
  };
  const wrong = async (id: string) => {
    const doc = await p.trips.get({ tripId: id });
    const live = await p.trips.getLiveContext({ tripId: id });
    return diagnoseTrip(doc, live).filter((f) => f.severity === 'error');
  };

  it('adds a stop where it makes nobody late', async () => {
    const id = await fresh();
    const { title } = await say('tambahin tempat kopi sore hari 1', id);
    expect(title).toMatch(/^Added/);
    expect(await wrong(id)).toEqual([]);
  });

  it('does not add a meal that should have been moved', async () => {
    const id = await fresh();
    const before = await plan(id);
    await say('pindahin makan malam hari 1 ke jam 20:00', id);
    expect((await plan(id)).flat()).toHaveLength(before.flat().length);
  });

  it.each([
    ['berapa harga hotelnya?', /for the stay$/],
    ['hari ke-2 ada apa aja?', /^Day 2 has \d stops$/],
    ['hari ke-2 ada apa aja', /^Day 2 has \d stops$/],
    ['bisa pesenin tiket pesawatnya gak?', /^(Still to book|Booking is yours to do)/],
    ['pesenin hotelnya dong', /^Booking is yours to do$/],
  ])('%s', async (words, title) => {
    const id = await fresh();
    const before = await plan(id);
    expect((await say(words, id)).title).toMatch(title);
    expect(await plan(id)).toEqual(before);
  });
});

it('empties a day that is named before the verb', async () => {
  const day = async () => (await plan())[2]!.length;
  expect(await day()).toBeGreaterThan(0);
  expect((await say('hari 3 kosongin aja')).title).toMatch(/Day 3/);
  expect(await day()).toBe(0);
});

it('does not call a flight booked that the plan does not have', async () => {
  const trips = await p.trips.list({});
  const { id } = trips.find((t) => t.title.startsWith('Yogyakarta'))!;
  for (const words of ['book my flight for me', 'is my flight booked?'])
    expect((await say(words, id)).title).toBe('Your plan has no flight');
});

it('answers a question about an empty plan without planning it', async () => {
  const trip = await p.trips.create({
    clientMutationId: 'mut-empty',
    setup: {
      destination: 'Bali',
      days: 4,
      startDate: '2027-02-11',
      travelers: { adults: 2, children: 0, infants: 0 },
      origin: null,
      targetBudgetIdr: null,
      interests: [],
      pace: null,
      transportPreference: 'AUTO',
      note: '',
    },
  });
  expect((await say('what time do I land?', trip.id)).title).toBe('Your plan is still empty');
  expect((await plan(trip.id)).flat()).toEqual([]);
  expect((await say('4 days in Bali for 2 people', trip.id)).title).toBe('Your 4 days are drafted');
});

it('offers every day of a short trip as the free one', async () => {
  const trip = await p.trips.create({ clientMutationId: 'mut-free', setup: null });
  await say('4 days in Bali for 2 people', trip.id);
  const run = await p.runs.start({
    clientRequestId: crypto.randomUUID(),
    tripId: trip.id,
    prompt: 'add a free day',
    scope: null,
  });
  await h.advance(9000);
  for await (const e of p.runs.events({ runId: run.id, afterSeq: 0 })) {
    if (e.type !== 'ask_user') continue;
    expect(e.data.choices.map((c) => c.label)).toEqual(['Day 1', 'Day 2', 'Day 3', 'Day 4']);
  }
  expect.hasAssertions();
});

describe('everyday requests', () => {
  let made = 0;
  const drafted = async () => {
    const { id } = await p.trips.create({ clientMutationId: `every-${made++}`, setup: null });
    await say('4 days in Yogyakarta, 10-13 March 2027', id);
    return id;
  };
  it('finds other flights as long as none is booked', async () => {
    const { title, suggestions } = await say('find a cheaper flight', await drafted());
    expect(title).toBe('Pick the flight that suits you');
    expect(suggestions).toEqual(['Compare flights']);
  });

  it.each(['hari ke 3', 'hari ke-3', 'hari ketiga'])('reads "%s" as Day 3', async (day) => {
    const { title } = await say(`tambahin tempat ngopi sore ${day}`);
    expect(title).toMatch(/^Added .*(?:coffee|roast)/i);
    expect((await plan())[2]!.join()).toMatch(/coffee|roast/i);
  });

  it.each(['hari ke 2 kebanyakan, kurangin dong', 'kurangi kegiatan hari ke 2'])(
    'makes the day lighter for "%s"',
    async (words) => {
      const { title } = await say(words, await drafted());
      expect(title).toMatch(/^Day 2 is (?:more relaxed|calm already)$/);
    },
  );

  it('moves the trip when another day to leave is named', async () => {
    const id = await drafted();
    for (const words of ['we want to leave on 11 March instead', 'berangkatnya tanggal 11 aja'])
      expect((await say(words, id)).title).toMatch(/approval|11 (?:to|March)/);
  });

  it('answers a question about the rain', async () => {
    expect((await say('besok hujan ga ya?')).title).toBe('I cannot check the weather yet');
  });

  it('never claims to know what is in the food', async () => {
    const before = await plan();
    expect((await say("we don't eat pork")).title).toContain('what is in the food');
    expect(await plan()).toEqual(before);
  });

  it('names the wish it left out', async () => {
    const { title, text, suggestions } = await say('add shopping and dinner on day 3');
    expect(title).toMatch(/^Added/);
    expect(text).toContain('is not in yet');
    expect(suggestions[0]).toMatch(/^Add a .+ on Day 3$/);
  });

  it('puts in what the first request after an early stop asked for', async () => {
    const { id } = await p.trips.create({ clientMutationId: 'early', setup: null });
    const run = await p.runs.start({
      clientRequestId: crypto.randomUUID(),
      tripId: id,
      prompt: '4 days in Yogyakarta, 10-13 March 2027',
      scope: null,
    });
    await h.advance(1500);
    await p.runs.stop({ runId: run.id });
    await h.advance(500);
    const { title } = await say('add a museum on day 2', id);
    expect(title).toMatch(/^Added .*(?:museum|gallery).* The other days are planned too$/i);
    const doc = await p.trips.get({ tripId: id });
    expect(
      itemsInDay(doc, doc.days[1]!.id)
        .map((i) => i.label)
        .join(),
    ).toMatch(/museum|gallery/i);
  });
});

describe('several things in one message', () => {
  it('changes every fact and names them', async () => {
    const { title } = await say('make it 3 days and we are 4 people');
    const doc = await p.trips.get({ tripId });
    if (/approval/.test(title!)) expect(title).toContain('4 people');
    else expect(doc.days).toHaveLength(3);
    expect(doc.brief.travelers.value.adults).toBe(4);
  });
  const own = async (id: string) => {
    const trip = await p.trips.create({ clientMutationId: id, setup: null });
    await say('4 days in Yogyakarta', trip.id);
    return trip.id;
  };
  it('does the same for a budget and a length', async () => {
    const id = await own('two-facts');
    const { title, text } = await say('budget 9 jt and make it 5 days', id);
    const doc = await p.trips.get({ tripId: id });
    expect(doc.days).toHaveLength(5);
    expect(doc.brief.targetBudgetIdr.value).toBe(9_000_000);
    expect(title).toMatch(/^Your plan is for 5 days and a budget of Rp\s9\sjt now$/);
    expect(text.match(/The estimate is/g)).toHaveLength(1);
  });
  it.each([
    ['extend to a week', 7],
    ['make it five days', 5],
    ['two days longer', 6],
    ['extend it by a week', 11],
  ])('knows how long the trip is after "%s"', async (words, days) => {
    const id = await own(words.replaceAll(' ', '-'));
    await say(words, id);
    expect((await p.trips.get({ tripId: id })).days).toHaveLength(days);
  });
  it('carries out a change of days and a stop', async () => {
    const id = await own('fact-and-stop');
    const { title } = await say('make it 5 days and add a museum on day 2', id);
    expect((await p.trips.get({ tripId: id })).days).toHaveLength(5);
    expect(title).toMatch(/^Your trip is 5 days now.*\. Added /);
  });
  it('carries out two requests one after the other', async () => {
    const { title } = await say('add a coffee stop on day 3 and make day 2 lighter');
    expect(title).toMatch(/^Added .+\. .*Day 2/);
  });
  it('replaces an open proposal about the same thing', async () => {
    const trip = await p.trips.create({ clientMutationId: 'twice', setup: null });
    await say('Yogyakarta, 10-13 March 2027', trip.id);
    await say('change the dates to 20-23 March', trip.id);
    await say('change the dates to 1-4 April', trip.id);
    const approvals = await p.approvals.list({ tripId: trip.id });
    expect(approvals.map((a) => a.status).sort()).toEqual(['pending', 'stale']);
  });
});

describe('a place that is not on the list', () => {
  it('is planned under its own name', async () => {
    const trip = await p.trips.create({ clientMutationId: 'hanoi', setup: null });
    await say('4 days in Hanoi, love coffee', trip.id);
    const doc = await p.trips.get({ tripId: trip.id });
    expect(doc.brief.destinations.value).toEqual(['Hanoi']);
    expect(doc.days).toHaveLength(4);
    await say('add a walk in Sapa', trip.id);
    expect((await p.trips.get({ tripId: trip.id })).brief.destinations.value).toEqual(['Hanoi']);
  });
  it('can be the answer to where', async () => {
    const trip = await p.trips.create({ clientMutationId: 'answer', setup: null });
    await say('a trip with friends for 3 days', trip.id);
    await say('hanoi', trip.id);
    const doc = await p.trips.get({ tripId: trip.id });
    expect(doc.brief.destinations.value).toEqual(['Hanoi']);
    expect(doc.days).toHaveLength(3);
  });
});

it.each([
  ['6 days in Singapore', 'make it 4 days'],
  ['4 days in Bali', 'make it 3 days'],
])('leaves time for the flight home when %s get shorter', async (first, words) => {
  const { id } = await p.trips.create({ clientMutationId: 'shorter', setup: null });
  await say(first, id);
  await say(words, id);
  const doc = await p.trips.get({ tripId: id });
  const live = await p.trips.getLiveContext({ tripId: id });
  expect(diagnoseTrip(doc, live).filter((f) => f.severity === 'error' && f.dayId)).toEqual([]);
});

describe('taking out and moving a stop in everyday words', () => {
  const drafted = async () => {
    const { id } = await p.trips.create({ clientMutationId: 'out', setup: null });
    await say('4 days in Bali for 2 from Jakarta, temples and coffee', id);
    await say('add a dinner on day 1', id);
    return id;
  };
  const dinners = async (id: string) =>
    (await plan(id)).flatMap((day, i) =>
      day.filter((s) => /grill|dinner/i.test(s)).map((s) => `${i + 1} ${s.slice(0, 5)}`),
    );

  it.each([
    'can you please remove dinner',
    'bisa hapus dinner hari 1 ga?',
    'coba hapus makan malam dong',
    'dinnernya dihapus aja',
    'ga usah dinner deh',
    "I don't want the dinner anymore",
    'get rid of dinner',
    'batalin dinner',
  ])('takes it out for "%s"', async (words) => {
    const id = await drafted();
    const before = (await plan(id)).flat().length;
    const { title } = await say(words, id);
    expect(title).toBe('Removed Jimbaran sunset seafood grill');
    expect((await plan(id)).flat()).toHaveLength(before - 1);
  });

  it.each([
    ['mundurin dinner sejam', '20:30'],
    ['undurin dinner setengah jam', '20:00'],
    ['push dinner back to 8', '20:00'],
    ['dinner jam 8 aja', '20:00'],
    ['I want to have dinner at 8', '20:00'],
    ['pindahin dinner hari pertama jadi jam 8 malam', '20:00'],
  ])('gives the dinner that is there another hour for "%s"', async (words, time) => {
    const id = await drafted();
    expect(await dinners(id)).toEqual(['1 19:30']);
    await say(words, id);
    expect(await dinners(id)).toEqual([`1 ${time}`]);
  });

  it('says so when the plan has no such stop, and adds nothing', async () => {
    const id = await drafted();
    const before = await plan(id);
    expect((await say('hapus museumnya dong', id)).title).toBe(
      'Your plan has no museum or gallery',
    );
    expect((await say('mundurin sarapan sejam', id)).title).toBe('Your plan has no breakfast');
    expect(await plan(id)).toEqual(before);
  });

  it('leaves a stop where it is when the other day has no time for it', async () => {
    const id = await drafted();
    const before = await plan(id);
    const { title, suggestions } = await say('move dinner to day 4', id);
    expect(title).toBe('Day 4 has no time left for Jimbaran sunset seafood grill');
    expect(suggestions).toEqual(['Move Jimbaran sunset seafood grill to Day 2']);
    expect(await plan(id)).toEqual(before);
  });
});

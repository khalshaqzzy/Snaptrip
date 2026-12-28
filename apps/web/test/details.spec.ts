import {
  diagnoseTrip,
  itemsInDay,
  type SnaptripDataProvider,
  type TripDocument,
} from '@snaptrip/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tripFact } from '../src/lib/data/mock/requests.js';
import { createMockHarness } from './mockHarness.js';

// Budget, people and dates belong to the trip. Koper changes those, never a stop, when they are named.

const NOW = Date.parse('2027-01-02T03:00:00Z');

describe('what a message says about the trip itself', () => {
  it.each([
    ['Set the budget to 10 juta', { about: 'budget', amountIdr: 10_000_000, each: false }],
    ['budget 5 juta per person', { about: 'budget', amountIdr: 5_000_000, each: true }],
    ['Raise the budget', { about: 'budget', amountIdr: null, each: false }],
    ['Change the trip to 3 people', { about: 'travelers', count: 3, by: 0 }],
    ['Kami jadi 4 orang', { about: 'travelers', count: 4, by: 0 }],
    ['Add one more person', { about: 'travelers', count: null, by: 1 }],
    ['Add one more day', { about: 'length', days: null, by: 1 }],
    ['Tambah satu hari lagi', { about: 'length', days: null, by: 1 }],
    ['Extend the trip by a day', { about: 'length', days: null, by: 1 }],
    ['I want to stay 2 more nights', { about: 'length', days: null, by: 2 }],
    ['Make it 6 days', { about: 'length', days: 6, by: 0 }],
    ['Only 3 days please', { about: 'length', days: 3, by: 0 }],
    ['Actually, just three days', { about: 'length', days: 3, by: 0 }],
    ['3 hari saja', { about: 'length', days: 3, by: 0 }],
    ['We only have 2 nights', { about: 'length', days: 3, by: 0 }],
    ['Shorten the trip by a day', { about: 'length', days: null, by: -1 }],
    ['Remove day 3', { about: 'dropDay', day: 3 }],
    ['Move the trip a week later', { about: 'shift', days: 7 }],
    ['Move the trip to 12 March', { about: 'start', date: '2027-03-12' }],
    [
      'Change the dates to 12-15 March',
      { about: 'dates', startDate: '2027-03-12', endDate: '2027-03-15' },
    ],
  ])('%s', (words, fact) => {
    expect(tripFact(words, NOW)).toEqual(fact);
  });
  it.each([
    'Add dinner for 3 people on day 2',
    'Add a 2 day trek',
    'Another day',
    'Only 2 days have a dinner',
    'Bring it under budget',
    'Find a budget hotel',
    'Start day 2 an hour later',
    'Move the walk to day 2',
    'Make it cheaper',
    'Remove the temple on day 2',
  ])('%s is about something else', (words) => {
    expect(tripFact(words, NOW)).toBeNull();
  });
});

describe('Koper and the trip details', () => {
  let h: ReturnType<typeof createMockHarness>;
  let p: SnaptripDataProvider;
  let tripId: string;

  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date(NOW) });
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
    let approvalId: string | null = null;
    for await (const e of p.runs.events({ runId: run.id, afterSeq: 0 })) {
      if (e.type === 'text.delta') text += e.data.text;
      if (e.type === 'approval.requested') approvalId = e.data.approvalId;
      if (e.type === 'run.finished') title = e.data.message;
    }
    return { title, text, approvalId };
  }
  const stops = (doc: TripDocument) =>
    doc.days.map((d) => itemsInDay(doc, d.id).map((i) => `${i.startTime} ${i.label}`));

  it('changes the budget and leaves the plan alone', async () => {
    const before = await p.trips.get({ tripId });
    const { title } = await say('Set the budget to 10 juta');
    expect(title).toMatch(/^Your budget is Rp\s10\.000\.000 now$/);
    const after = await p.trips.get({ tripId });
    expect(after.brief.targetBudgetIdr.value).toBe(10_000_000);
    expect(stops(after)).toEqual(stops(before));
    expect(after.bookings).toEqual(before.bookings);
  });

  it('counts everyone in its own estimates, never in a price that is paid', async () => {
    const before = await p.trips.get({ tripId });
    await say('We are 4 people now');
    const after = await p.trips.get({ tripId });
    expect(after.brief.travelers.value.adults).toBe(4);
    for (const b of Object.values(before.bookings)) {
      const open = b.priceSource === 'ai_estimate' && b.paymentStatus === 'unbooked';
      const now = after.bookings[b.id]!.amountIdr!;
      if (!open) expect(now).toBe(b.amountIdr);
      else expect(now).toBeGreaterThan(b.amountIdr!);
    }
  });

  it('asks before it changes dates and then takes the flight home along', async () => {
    const { id } = await p.trips.create({ clientMutationId: 'create-draft', setup: null });
    await say('4 days in Yogyakarta from Jakarta, 12-15 March, 2 people, budget 8 juta', id);
    const before = await p.trips.get({ tripId: id });
    const { approvalId, title } = await say('Add one more day', id);
    expect(title).toBe('This change needs your approval');
    expect((await p.trips.get({ tripId: id })).days).toHaveLength(before.days.length);
    await p.approvals.approve({ approvalId: approvalId! });
    const after = await p.trips.get({ tripId: id });
    expect(after.days).toHaveLength(before.days.length + 1);
    expect(after.brief.title.value).toBe('5 days in Yogyakarta');
    const home = Object.values(after.items).findLast((i) => i.type === 'flight');
    if (home) expect(home.dayId).toBe(after.days.at(-1)!.id);
    const bed = Object.values(after.items).find((i) => i.type === 'stay')!;
    expect(bed.endDate).toBe(after.days.at(-1)!.date);
  });

  it('reads times off the plan', async () => {
    const before = await p.trips.get({ tripId });
    expect((await say('What time is my flight?')).title).toBe('Your flight is at 07:50');
    expect((await say('Jam berapa pesawat pulang?')).title).toBe('Your flight home is at 18:10');
    expect((await say('When should I leave the hotel on day 2?')).title).toMatch(
      /^Leave .+ by 07:57 on Day 2$/,
    );
    expect((await say('Is the flight included in the budget?')).title).toMatch(/^Yes, /);
    expect((await p.trips.get({ tripId })).version).toBe(before.version);
  });

  it('never saves twice on the same meal', async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const { title } = await say('Make the meals cheaper');
      if (!title!.startsWith('Saved')) break;
      const labels = Object.values((await p.trips.get({ tripId })).items).map((x) => x.label);
      expect(new Set(labels).size).toBe(labels.length);
      expect(seen.has(labels.join())).toBe(false);
      seen.add(labels.join());
    }
  });

  it('plans the day it adds to its own draft and leaves time for the flight home', async () => {
    const { id } = await p.trips.create({ clientMutationId: 'more', setup: null });
    await say('4 days in Bali for 2', id);
    const { title } = await say('Add one more day', id);
    expect(title).toMatch(/^Your trip is 5 days now/);
    const doc = await p.trips.get({ tripId: id });
    const last = itemsInDay(doc, doc.days.at(-1)!.id);
    expect(last.map((i) => i.type)).toEqual(['activity', 'food', 'flight']);
    const live = await p.trips.getLiveContext({ tripId: id });
    expect(diagnoseTrip(doc, live).filter((d) => d.severity !== 'info')).toEqual([]);
  });

  it('shortens the rides of a day that is long because of them', async () => {
    for (const words of ['Make day 3 more relaxed', 'Day 3 is too long']) {
      const { title } = await say(words);
      expect(title).not.toMatch(/calm already|cannot/);
      const doc = await p.trips.get({ tripId });
      const live = await p.trips.getLiveContext({ tripId });
      expect(diagnoseTrip(doc, live).filter((d) => d.code === 'HIGH_COMMUTE_LOAD')).toEqual([]);
      const run = (await p.runs.list({ tripId }))[0]!;
      await p.trips.undoTurn({ tripId, turnId: run.turnId, clientMutationId: run.id });
    }
  });

  it('prices the same flights again for a group of another size', async () => {
    const { id } = await p.trips.create({ clientMutationId: 'create-fare', setup: null });
    await say('4 days in Bali for 2, budget 8.5jt', id);
    const fare = async () => {
      const doc = await p.trips.get({ tripId: id });
      const booking = Object.values(doc.bookings).find((b) => b.category === 'flight')!;
      return { amount: booking.amountIdr!, offer: doc.offers[booking.offerRef!]! };
    };
    const before = await fare();
    const { text } = await say('We are 4 people now', id);
    const after = await fare();
    expect(after.amount).toBe(before.amount * 2);
    expect(after.offer).toMatchObject({ travelers: 4, outdated: false });
    expect(after.offer.outbound[0]!.number).toBe(before.offer.outbound[0]!.number);
    expect(text).toMatch(/^The same flights are Rp\s6\.720\.000 now/);
  });

  it('asks which day to keep free and never adds a stop called so', async () => {
    const before = await p.trips.get({ tripId });
    expect((await say('add a free day')).title).toBe('Tell me which day to keep free');
    expect((await say('Use Day 3')).title).toBe('Day 3 is free');
    const after = await p.trips.get({ tripId });
    expect(Object.keys(after.items)).toEqual(Object.keys(before.items));
  });

  it('knows the flight and the hotel by what they are', async () => {
    expect((await say('Move the flight home to 3pm')).title).toBe(
      'This change needs your approval',
    );
    const { id } = await p.trips.create({ clientMutationId: 'create-open', setup: null });
    await say('4 days in Bali for 2', id);
    // Nobody can move an airline.
    expect((await say('Move the flight home to 3pm', id)).title).toBe(
      'Nusa Air DPS → CGK leaves at 18:10',
    );
  });

  it('answers exactly what was asked', async () => {
    expect((await say('When do we land?')).title).toBe('You land at 10:45 WITA');
    expect((await say('Why is it so expensive?')).text).toMatch(/^The flights are Rp/);
    const day = async () => itemsInDay(await p.trips.get({ tripId }), 'day-5').map((i) => i.label);
    const before = await day();
    expect((await say('Remove the last stop on day 2')).title).toMatch(/^Removed /);
    expect(await day()).toEqual(before.slice(0, -1));
    expect((await say('Add a ramen dinner on day 2')).title).toBe('Added Ramen dinner');
  });

  it('plans the first day from the hour the flight lands', async () => {
    const { id } = await p.trips.create({ clientMutationId: 'tokyo', setup: null });
    const { text } = await say('5 days in Tokyo for 2', id);
    expect(text).toContain('You land at 17:00, so Day 1 is only the hotel.');
  });

  it('plans a trip of one day between its two flights', async () => {
    const { id } = await p.trips.create({ clientMutationId: 'one-day', setup: null });
    const { title, text } = await say('1 day in Yogyakarta from Jakarta by plane for 2', id);
    const doc = await p.trips.get({ tripId: id });
    expect(doc.brief.title.value).toBe('1 day in Yogyakarta');
    expect(title).toBe('Your day is drafted');
    expect(text).toContain('The day fits');
    expect(text).not.toContain('hotel');
    const types = itemsInDay(doc, doc.days[0]!.id).map((i) => i.type);
    expect(types[0]).toBe('flight');
    expect(types.at(-1)).toBe('flight');
    expect(types.length).toBeGreaterThan(2);
    expect(types).not.toContain('stay');
  });
});

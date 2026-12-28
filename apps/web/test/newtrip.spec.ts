import {
  KNOWN_PLACES,
  placeName,
  parseTripPrompt,
  setupPrompt,
  tripFromSetup,
  wishesIn,
  type Run,
  type TripSetup,
} from '@snaptrip/shared';
import { describe, expect, it } from 'vitest';
import { budgetOf, draftFromPrompt } from '../src/features/new/draft.js';
import { keepSettled, tasksOf } from '../src/features/trip/left.js';
import { newTurn, routeOf, type Step } from '../src/features/trip/turns.js';
import { applied, NOW, stop, trip } from '../../../packages/shared/test/helpers.js';

const setup: TripSetup = {
  destination: 'Bali',
  days: 4,
  startDate: '2027-01-12',
  travelers: { adults: 2, children: 1, infants: 0 },
  origin: 'Jakarta',
  targetBudgetIdr: 8_500_000,
  interests: ['Coffee', 'Nature'],
  pace: 'relaxed',
  transportPreference: 'AUTO',
  note: 'no early mornings',
};
const make = (patch: Partial<TripSetup> = {}) => {
  let n = 0;
  return tripFromSetup(
    { ...setup, ...patch },
    { id: 'trip-1', mutationId: 'm-1', newId: () => `id-${++n}` },
  );
};

describe('a trip filled in field by field', () => {
  it('keeps what was chosen apart from what is open', () => {
    const doc = make({ origin: null, targetBudgetIdr: null, pace: null });
    expect(doc.days).toHaveLength(4);
    expect(doc.brief.dates.provenance).toBe('stated');
    expect(doc.brief.origin).toMatchObject({ value: null, provenance: 'assumed' });
    expect(doc.brief.pace.provenance).toBe('assumed');
    expect(make({ startDate: null }).days).toEqual([]);
  });

  it('says the same in one message, and reads it back', () => {
    const prompt = setupPrompt(setup);
    expect(prompt).toContain('4 days in Bali for 2 adults and 1 child');
    expect(prompt).toContain('We like coffee and nature');
    expect(prompt).toContain('no early mornings');
    expect(parseTripPrompt(prompt, Date.parse(NOW))).toMatchObject({
      destination: 'Bali',
      origin: 'Jakarta',
      days: 4,
      budgetIdr: 8_500_000,
    });
  });

  it('asks before it takes a budget that is too small for the group', () => {
    expect(budgetOf('8,5jt', 2)).toMatchObject({ idr: 8_500_000, error: undefined });
    expect(budgetOf('8500', 2).suggestion).toBe(8_500_000);
    expect(budgetOf('soon', 2).error).toBeDefined();
    expect(budgetOf('', 2)).toMatchObject({ idr: null, error: undefined });
  });
});

describe('a sentence about a trip', () => {
  it.each([
    ['A week in Tokyo for 2', 7],
    ['two weeks in Bali', 14],
    ['seminggu di Bali', 7],
    ['Bali in a week, 3 days', 3],
    ['To Bali in a week', null],
  ])('%s', (words, days) => {
    expect(parseTripPrompt(words, Date.parse(NOW)).days).toBe(days);
  });

  it('leaves the wishes when the facts are taken out', () => {
    expect(wishesIn('5 days in Bali for 2, vegetarian food, budget 8jt')).toBe('vegetarian food');
    expect(wishesIn('4 days in Bali')).toBe('');
  });

  it('knows every place it offers', () => {
    for (const { name } of KNOWN_PLACES) {
      expect(parseTripPrompt(`3 days in ${name}`).destination, name).toBe(name);
    }
  });
});

describe('Koper’s route', () => {
  const turn = newTurn({ id: 'r' } as Run);
  const steps = (days: number, at: number): Step[] =>
    ['Trip brief', ...Array.from({ length: days }, (_, i) => `Day ${i + 1}`)].map((label, i) => ({
      id: `s${i}`,
      label,
      status: i < at ? 'done' : i === at ? 'active' : 'pending',
    }));

  it('gives every day a row up to a week', () => {
    expect(routeOf({ ...turn, steps: steps(7, 3) }).map((r) => r.state)).toEqual([
      ...Array<string>(3).fill('done'),
      'active',
      ...Array<string>(4).fill('pending'),
    ]);
  });

  it('keeps a long trip short around the day under way', () => {
    expect(routeOf({ ...turn, steps: steps(14, 6) }).map((r) => r.label)).toEqual([
      'Trip brief',
      'Days 1 to 4',
      'Day 5',
      'Day 6',
      'Day 7',
      'Days 8 to 14',
    ]);
  });

  it('says where a run ended early', () => {
    const end = { status: 'failed' as const, message: null, suggestions: [] };
    expect(routeOf({ ...turn, steps: steps(3, 2), end }).map((r) => r.state)).toEqual([
      'done',
      'done',
      'failed',
      'skipped',
    ]);
  });
});

describe('what is left for the traveler', () => {
  it('follows the trip, and shows a filled day as done', () => {
    const doc = trip();
    const before = tasksOf(doc);
    const gap = before.find((t) => t.at.kind === 'fill')!;
    expect(gap.done).toBe(false);
    const dayId = gap.at.kind === 'fill' ? gap.at.dayId : '';
    const filled = applied(doc, [stop('a', dayId, '10:00')]).doc;
    const after = tasksOf(filled);
    expect(after.some((t) => t.id === gap.id)).toBe(false);
    expect(keepSettled(before, after, filled).find((t) => t.id === gap.id)?.done).toBe(true);
  });

  it('forgets a filled day that is no longer part of the trip', () => {
    const doc = trip();
    const before = tasksOf(doc);
    const without = { ...doc, days: doc.days.slice(1) };
    const first = `fill:${doc.days[0]!.id}`;
    expect(before.some((t) => t.id === first)).toBe(true);
    expect(keepSettled(before, tasksOf(without), without).some((t) => t.id === first)).toBe(false);
  });

  it('does not ask to fill the day of the flight home', () => {
    const doc = trip();
    const last = doc.days.at(-1)!.id;
    const asks = (d: typeof doc) => tasksOf(d).some((t) => t.id === `fill:${last}`);
    expect(asks(doc)).toBe(true);
    const home = applied(doc, [stop('f', last, '18:10', 110, { type: 'flight' })]).doc;
    expect(asks(home)).toBe(false);
  });
});

describe('a day of the week', () => {
  const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
  it.each([
    ['Weekend in Bandung next Saturday', 6, 2],
    ['3 days in Bali from Friday', 5, 3],
    ['4 hari di Bali mulai Jumat', 5, 4],
  ])('%s', (words, weekday, days) => {
    const said = parseTripPrompt(words, Date.parse(NOW));
    expect(weekdayOf(said.dates!.startDate)).toBe(weekday);
    expect(said.days).toBe(days);
    expect(said.dates!.startDate > NOW.slice(0, 10)).toBe(true);
    expect(wishesIn(words)).toBe('');
  });

  it('is no date in the name of something else', () => {
    const said = parseTripPrompt('3 days in Bali with a stop on Sunday market', Date.parse(NOW));
    expect(said.dates).toBeNull();
  });
});

describe('who goes and when, from a sentence', () => {
  it.each([
    ['5 days in Bali for 2 adults and 2 kids, vegetarian', [2, 2, 0], 'vegetarian'],
    ['Bali with 1 child who loves turtles', [2, 1, 0], 'who loves turtles'],
    ['A family of 4 with 2 kids to Tokyo', [2, 2, 0], ''],
    ['Bali for two with a baby', [2, 0, 1], ''],
    ['3 days in Bali, near a child-friendly beach', null, 'near a child-friendly beach'],
    ['5 days in Bali from Jakarta, lunch at 12', null, 'lunch at 12'],
  ])('%s', (words, party, wish) => {
    const said = parseTripPrompt(words, Date.parse(NOW)).party;
    expect(said && [said.adults, said.children, said.infants]).toEqual(party);
    expect(wishesIn(words)).toBe(wish);
  });

  it.each([
    ['5 days in Bali, 6 people, starting 3 March', '2027-03-03', '2027-03-07'],
    [
      '2 weeks in Bali and Lombok for 6 people from Surabaya starting 3 March',
      '2027-03-03',
      '2027-03-16',
    ],
    ['5 days in Bali in March for 3 people', null, null],
    ['5 days in Bali, March 3', '2027-03-03', '2027-03-07'],
  ])('reads the first day of "%s"', (words, startDate, endDate) => {
    expect(parseTripPrompt(words, Date.parse('2026-12-28T00:00:00Z')).dates).toEqual(
      startDate && { startDate, endDate },
    );
  });

  it('keeps the country and the month when no place is named', () => {
    expect(draftFromPrompt('Jepang 7 hari berdua bulan April, 30jt')).toMatchObject({
      country: 'Japan',
      days: 7,
      adults: 2,
      note: 'bulan April',
      around: expect.stringMatching(/-04-/),
    });
  });

  it('starts on the one day it names', () => {
    expect(
      parseTripPrompt('5 days in Bali, 28 Feb 2027', Date.parse('2026-12-28T00:00:00Z')).dates,
    ).toEqual({ startDate: '2027-02-28', endDate: '2027-03-04' });
    expect(draftFromPrompt('4 days in Bali, 28 Feb 2027')).toMatchObject({ days: 4, note: '' });
  });
});

describe('the name of a place', () => {
  it.each([
    ['bali', 'Bali'],
    [' KUALA LUMPUR ', 'Kuala Lumpur'],
    ['kepulauan karimunjawa', 'Kepulauan Karimunjawa'],
    ['nusa tenggara-timur', 'Nusa Tenggara-Timur'],
    ['Pulau Weh', 'Pulau Weh'],
    ['', ''],
  ])('writes %j as %j', (typed, name) => {
    expect(placeName(typed)).toBe(name);
  });
});

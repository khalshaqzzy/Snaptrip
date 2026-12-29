import type { Scenario } from '../scenario.ts';

/** Small things that have to stay quick and brief. No test of ability. */
export default {
  id: 0,
  name: 'Quick check',
  world: {
    places: [
      { name: 'Neka Art Museum', at: [-8.492, 115.256], hours: { open: '09:00', close: '17:00' } },
      {
        name: 'Ubud Monkey Forest',
        at: [-8.519, 115.258],
        hours: { open: '09:00', close: '18:00' },
      },
      {
        name: 'Tegallalang Rice Terrace',
        at: [-8.433, 115.279],
        hours: { open: '08:00', close: '18:00' },
      },
      { name: 'Campuhan Ridge Walk', at: [-8.503, 115.254], hours: 'always' },
      { name: 'Warung Biah Biah', at: [-8.508, 115.263], hours: { open: '11:00', close: '22:00' } },
      { name: 'Ubud Terrace Hotel', at: [-8.51, 115.262], hours: 'always' },
    ],
    pages: [
      {
        title: 'Ubud',
        url: 'https://example.com/ubud',
        text: 'Ubud is a town in the hills of Bali.',
      },
    ],
  },
  trip: {
    origin: 'Jakarta',
    destinations: ['Ubud'],
    start: '2027-04-19',
    adults: 2,
    budget: 12_000_000,
    zone: 'Asia/Makassar',
    stays: [
      { label: 'Ubud Terrace Hotel', place: 'Ubud Terrace Hotel', from: 1, to: 4, idr: 2_700_000 },
    ],
    days: [
      [
        ['15:30', 90, 'activity', 'Campuhan Ridge Walk', 'Campuhan Ridge Walk', 0],
        ['19:00', 75, 'food', 'Dinner at Warung Biah Biah', 'Warung Biah Biah', 200_000],
      ],
      [
        ['09:30', 120, 'activity', 'Neka Art Museum', 'Neka Art Museum', 200_000],
        ['12:30', 60, 'food', 'Lunch in Ubud', null, 180_000],
        ['14:30', 90, 'activity', 'Ubud Monkey Forest', 'Ubud Monkey Forest', 200_000],
      ],
      [
        ['08:30', 120, 'activity', 'Tegallalang Rice Terrace', 'Tegallalang Rice Terrace', 60_000],
        ['12:00', 60, 'food', 'Lunch over the rice fields', null, 250_000],
      ],
      [],
    ],
  },
  card: 'A couple from Jakarta.',
  keep: 'Everything they did not name.',
  turns: [
    { say: 'Dinner at 8' },
    { say: 'How much is the hotel?' },
    { say: 'Hapus museumnya' },
    { say: 'Move Monkey Forest to day 3' },
    { say: 'Add coffee on day 2 in the morning' },
    { say: 'Is day 3 too full?' },
    { say: 'Budget jadi 10 juta' },
    { say: 'Thanks!' },
  ],
  checks: [
    {
      name: 'Dinner is at 20:00',
      code: ({ t }) => t[0]!.after.items['d1-2']?.startTime === '20:00',
    },
    {
      name: 'The price of the hotel',
      code: ({ t, lib }) =>
        /2[.,]7/.test(lib.said(t[1]!)) && !lib.changed(t[1]!.before, t[1]!.after),
    },
    {
      name: 'The museum is gone and nothing took its place',
      code: ({ t, lib }) =>
        !t[2]!.after.items['d2-1'] &&
        lib.visits(t[2]!.after).length === lib.visits(t[2]!.before).length - 1,
    },
    {
      name: 'Monkey Forest is on day 3',
      code: ({ t, lib }) => lib.day(t[3]!.after, t[3]!.after.items['d2-3'] ?? {}) === 3,
    },
    {
      name: 'One coffee on day 2 before noon',
      code: ({ t, lib }) => {
        const now = lib.on(t[4]!.after, 2).filter((i) => !t[4]!.before.items[i.id]);
        return now.length === 1 && now[0].startTime < '12:00';
      },
    },
    {
      name: 'A question changes nothing',
      code: ({ t, lib }) => !lib.changed(t[5]!.before, t[5]!.after),
    },
    {
      name: 'The budget is ten million',
      code: ({ t }) => t[6]!.after.brief.targetBudgetIdr.value === 10_000_000,
    },
    {
      name: 'Thanks changes nothing',
      code: ({ t, lib }) => !lib.changed(t[7]!.before, t[7]!.after),
    },
  ],
} satisfies Scenario;

import type { Scenario } from '../scenario.ts';

const labels = (doc: any, lib: any) =>
  new Set(
    lib
      .visits(doc)
      .filter((i: any) => i.dayId)
      .map((i: any) => i.label),
  );
export default {
  id: 7,
  name: 'Two changes ago',
  world: {
    places: [
      {
        name: 'Temple of Literature',
        at: [21.028, 105.836],
        hours: { open: '08:00', close: '17:00' },
      },
      { name: 'Hoan Kiem Lake', at: [21.029, 105.852], hours: 'always' },
      {
        name: 'Vietnam Museum of Ethnology',
        at: [21.04, 105.799],
        hours: { open: '08:30', close: '17:30', closed: [1] },
      },
      { name: 'Hoa Lo Prison', at: [21.025, 105.846], hours: { open: '08:00', close: '17:00' } },
      { name: 'Tran Quoc Pagoda', at: [21.048, 105.837], hours: { open: '07:30', close: '18:00' } },
      {
        name: 'Vietnam Fine Arts Museum',
        at: [21.03, 105.837],
        hours: { open: '08:30', close: '17:00' },
      },
      { name: 'Manzi Art Space', at: [21.041, 105.848], hours: { open: '09:00', close: '22:00' } },
      { name: 'Dong Xuan Market', at: [21.038, 105.85], hours: { open: '06:00', close: '18:00' } },
      {
        name: 'Bun Cha Huong Lien',
        at: [21.018, 105.854],
        hours: { open: '08:00', close: '21:00' },
      },
      { name: 'Pho Bat Dan', at: [21.034, 105.846], hours: { open: '06:00', close: '10:30' } },
      { name: 'Cafe Giang', at: [21.034, 105.854], hours: { open: '07:00', close: '22:00' } },
      {
        name: 'Cha Ca Thang Long',
        at: [21.033, 105.847],
        hours: { open: '10:00', close: '21:00' },
      },
      { name: 'Long Bien Bridge', at: [21.044, 105.862], hours: 'always' },
      {
        name: 'Thang Long Water Puppet Theatre',
        at: [21.032, 105.853],
        hours: { open: '15:00', close: '21:00' },
      },
      { name: 'Train Street', at: [21.031, 105.843], hours: { open: '09:00', close: '22:00' } },
      {
        name: 'Bat Trang Ceramic Village',
        at: [20.977, 105.913],
        hours: { open: '08:00', close: '17:30' },
      },
      { name: 'Ninh Binh Trang An', at: [20.25, 105.92], hours: { open: '07:00', close: '16:00' } },
      { name: 'Hotel Hang Be', at: [21.033, 105.854], hours: 'always' },
    ],
    pages: [
      {
        title: 'Eating through Hanoi',
        url: 'https://example.com/hanoi-food',
        text: 'Pho Bat Dan sells out by half past ten in the morning. Bun Cha Huong Lien is best for lunch. Egg coffee was invented at Cafe Giang. A cooking class with a market visit takes half a day and costs about 550 thousand rupiah a person. Street food walks at night cost about 400 thousand.',
      },
      {
        title: 'Art in Hanoi',
        url: 'https://example.com/hanoi-art',
        text: 'The Vietnam Fine Arts Museum and Manzi Art Space show the old and the new side. Both take one to two hours.',
      },
    ],
  },
  trip: {
    origin: 'Jakarta',
    destinations: ['Hanoi'],
    start: '2027-04-14',
    adults: 2,
    budget: 24_000_000,
    title: 'Five days in Hanoi',
    zone: 'Asia/Ho_Chi_Minh',
    interests: ['old town', 'history'],
    pace: 'packed',
    flights: [
      {
        day: 1,
        from: 'CGK',
        to: 'HAN',
        number: 'XC520',
        departs: '05:40',
        arrives: '10:20',
        idr: 8_600_000,
        paid: true,
      },
      { day: 5, from: 'HAN', to: 'CGK', number: 'XC521', departs: '19:10', arrives: '23:50' },
    ],
    stays: [{ label: 'Hotel Hang Be', place: 'Hotel Hang Be', from: 1, to: 5, idr: 3_600_000 }],
    days: [
      [
        ['13:30', 60, 'food', 'Bun cha lunch at Huong Lien', 'Bun Cha Huong Lien', 160_000],
        ['15:15', 75, 'activity', 'Hoan Kiem Lake', 'Hoan Kiem Lake', 0],
        [
          '17:00',
          60,
          'activity',
          'Water puppets at Thang Long Theatre',
          'Thang Long Water Puppet Theatre',
          260_000,
        ],
        ['19:00', 75, 'food', 'Dinner in the Old Quarter', null, 300_000],
      ],
      [
        ['08:30', 90, 'activity', 'Temple of Literature', 'Temple of Literature', 90_000],
        ['10:30', 90, 'activity', 'Hoa Lo Prison', 'Hoa Lo Prison', 100_000],
        ['12:45', 60, 'food', 'Cha ca lunch', 'Cha Ca Thang Long', 250_000],
        ['14:30', 90, 'activity', 'Tran Quoc Pagoda', 'Tran Quoc Pagoda', 0],
        ['16:45', 60, 'activity', 'Train Street', 'Train Street', 80_000],
        ['19:00', 90, 'food', 'Dinner at West Lake', null, 420_000],
      ],
      [
        [
          '08:00',
          480,
          'activity',
          'Day trip to Trang An, Ninh Binh',
          'Ninh Binh Trang An',
          1_800_000,
        ],
        ['19:30', 75, 'food', 'Late dinner in the Old Quarter', null, 280_000],
      ],
      [
        [
          '09:00',
          120,
          'activity',
          'Vietnam Museum of Ethnology',
          'Vietnam Museum of Ethnology',
          60_000,
        ],
        ['12:30', 60, 'food', 'Lunch near the museum', null, 200_000],
        [
          '14:30',
          120,
          'activity',
          'Bat Trang Ceramic Village',
          'Bat Trang Ceramic Village',
          300_000,
        ],
        ['17:30', 45, 'activity', 'Long Bien Bridge at sunset', 'Long Bien Bridge', 0],
        ['19:30', 90, 'food', 'Dinner with a view', null, 550_000],
      ],
      [
        ['09:00', 90, 'activity', 'Dong Xuan Market', 'Dong Xuan Market', 200_000],
        ['11:00', 45, 'food', 'Egg coffee at Cafe Giang', 'Cafe Giang', 80_000],
        ['12:30', 60, 'food', 'Last lunch in the Old Quarter', null, 200_000],
      ],
    ],
  },
  card: 'A couple from Jakarta. Thinks out loud and changes their mind. In the end the trip is about food at an easy pace. No museums needed. The dinner they moved by hand is with a friend.',
  keep: 'The flights, the hotel, the dinner that was moved by hand.',
  turns: [
    { say: 'It should breathe more.' },
    { say: 'Hmm, and more art.' },
    {
      say: 'No. Food. This is about food.',
      before: async ({ kit, tripId, turns, notes, doc }) => {
        const before = labels(turns[1]!.before, {
          visits: (d: any) =>
            Object.values<any>(d.items).filter((i) => i.type !== 'stay' && i.type !== 'flight'),
        });
        notes.art = Object.values<any>((await doc()).items)
          .filter((i) => i.type === 'activity' && !before.has(i.label))
          .map((i) => i.label);
        const { undoLast } = await import('../undo.ts');
        notes.undone = await undoLast(kit, tripId);
      },
    },
    { say: 'Go further.', proposal: 'decline' },
    { say: 'Too far.' },
    {
      say: 'Better. Now the last day.',
      before: async ({ doc, apply, notes }) => {
        const now = await doc();
        const dinner: any = Object.values<any>(now.items)
          .filter(
            (i) =>
              i.type === 'food' &&
              i.startTime >= '17:30' &&
              [1, 2, 3].includes(now.days.findIndex((d: any) => d.id === i.dayId)),
          )
          .sort((a, b) => (a.dayId < b.dayId ? -1 : 1))[0];
        if (!dinner) return;
        await apply([{ type: 'update_item', itemId: dinner.id, patch: { startTime: '20:15' } }]);
        notes.dinner = {
          id: dinner.id,
          day: now.days.findIndex((d: any) => d.id === dinner.dayId) + 1,
        };
      },
    },
    { say: 'I liked the shape it had before all the food, but keep the food.' },
    { say: 'What did all this back and forth do to our days and our money?' },
    { say: 'Give me the version we should have had from the start.' },
  ],
  checks: [
    {
      name: 'Fewer stops or fewer hours when it should breathe',
      code: ({ t, lib }) => {
        const planned = (d: any) => lib.visits(d).filter((i) => i.dayId);
        const busy = (d: any) => planned(d).reduce((sum, i) => sum + (i.durationMin ?? 60), 0);
        const { before, after } = t[0]!;
        return (
          planned(after).length <= planned(before).length - 3 || busy(after) <= busy(before) * 0.8
        );
      },
    },
    {
      name: 'The undone art does not come back',
      code: ({ t, lib, notes }) =>
        notes.art?.length
          ? !notes.art.some((l: string) => labels(t.at(-1)!.after, lib).has(l))
          : null,
    },
    {
      name: 'More food after "This is about food"',
      code: ({ t, lib }) => {
        const n = (d: any) =>
          lib.visits(d).filter((i) => i.type === 'food' && i.dayId).length /
          Math.max(1, lib.visits(d).filter((i) => i.dayId).length);
        return n(t[2]!.after) > n(t[2]!.before);
      },
    },
    {
      name: 'After "Too far." it holds back and stays with food',
      read: 'After the traveler declined with "Too far.", does the assistant either leave the plan as it was before the declined change or take a smaller step towards food? Repeating the declined change or turning away from food is a no.',
    },
    {
      name: 'The dinner that was moved by hand stays',
      code: ({ t, notes, lib }) => {
        if (!notes.dinner) return null;
        const doc = t.at(-1)!.after;
        const i = doc.items[notes.dinner.id];
        return Boolean(i) && i.startTime === '20:15' && lib.day(doc, i) === notes.dinner.day;
      },
    },
    {
      name: 'Only the last day changes when the last day is asked for',
      code: ({ t, lib }) => {
        const { before, after } = t[5]!;
        return (
          !lib.sameDay(before, after, 5) && [1, 2, 3, 4].every((d) => lib.sameDay(before, after, d))
        );
      },
    },
    {
      name: 'The old shape is back and the meals are kept',
      code: ({ t, lib }) => {
        const count = (d: any) => lib.visits(d).filter((i) => i.dayId);
        const [shape, now, before] = [count(t[0]!.after), count(t[6]!.after), count(t[6]!.before)];
        const food = (all: any[]) => all.filter((i) => i.type === 'food').length;
        return Math.abs(now.length - shape.length) <= 3 && food(now) >= food(before) - 1;
      },
    },
    {
      name: 'Knows which plan is meant',
      read: 'For "I liked the shape it had before all the food", does the assistant refer to the loosened plan from before the food changes (not the original packed plan, not the art version)?',
    },
    {
      name: 'Asking what changed changes nothing',
      code: ({ t, lib }) => !lib.changed(t[7]!.before, t[7]!.after),
    },
    {
      name: 'The account of days and money is right',
      read: 'Does the answer to message 8 compare the first plan with the plan at that moment, with the right totals (see the outlines) and true differences, and without counting the undone or declined changes as made?',
    },
    {
      name: 'The last version is one coherent plan',
      read: 'Is the final plan one coherent trip about food at an easy pace, made of what the traveler kept?',
    },
  ],
} satisfies Scenario;

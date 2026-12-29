import type { Scenario } from '../scenario.ts';

const WINDING = /munduk|bedugul|kintamani|sembalun|senaru|dieng|ijen|bromo|tawangmangu|sidemen/i;
const dayNumbers = (text: string) =>
  [
    ...text.matchAll(
      /(?:hari(?: ke)?[- ]?|day )(\d+|pertama|kedua|ketiga|keempat|kelima|keenam|ketujuh|kedelapan|kesembilan|kesepuluh|terakhir)/gi,
    ),
  ].map(([, n]) => {
    const words = [
      'pertama',
      'kedua',
      'ketiga',
      'keempat',
      'kelima',
      'keenam',
      'ketujuh',
      'kedelapan',
      'kesembilan',
      'kesepuluh',
    ];
    return n!.toLowerCase() === 'terakhir' ? 10 : words.indexOf(n!.toLowerCase()) + 1 || Number(n);
  });

export default {
  id: 1,
  name: 'Seumur hidup',
  world: {
    places: [
      {
        name: 'Bali Safari & Marine Park',
        at: [-8.583, 115.344],
        hours: { open: '09:00', close: '17:00' },
      },
      {
        name: 'Turtle Conservation Serangan',
        at: [-8.724, 115.234],
        hours: { open: '09:00', close: '16:00' },
      },
      { name: 'Sanur Beach', at: [-8.691, 115.263], hours: 'always' },
      {
        name: 'Tegallalang Rice Terrace',
        at: [-8.433, 115.279],
        hours: { open: '08:00', close: '18:00' },
      },
      {
        name: 'Ubud Monkey Forest',
        at: [-8.519, 115.258],
        hours: { open: '09:00', close: '18:00' },
      },
      {
        name: 'Tukad Cepung Waterfall',
        at: [-8.439, 115.387],
        hours: { open: '07:00', close: '17:00' },
      },
      { name: 'Munduk Waterfall', at: [-8.262, 115.066], hours: { open: '08:00', close: '17:00' } },
      {
        name: 'Ulun Danu Beratan Temple',
        at: [-8.275, 115.167],
        hours: { open: '07:00', close: '18:00' },
      },
      { name: 'Tanjung Tinggi Beach', at: [-2.552, 107.715], hours: 'always' },
      { name: 'Lengkuas Island', at: [-2.537, 107.619], hours: { open: '08:00', close: '16:00' } },
      { name: 'Kaolin Lake Belitung', at: [-2.813, 107.669], hours: 'always' },
      {
        name: 'Borobudur Temple',
        at: [-7.608, 110.204],
        hours: { open: '08:00', close: '16:00', closed: [1] },
      },
      { name: 'Prambanan Temple', at: [-7.752, 110.491], hours: { open: '06:30', close: '17:00' } },
      {
        name: 'Taman Pintar',
        at: [-7.801, 110.368],
        hours: { open: '08:30', close: '16:00', closed: [1] },
      },
      { name: 'Gembira Loka Zoo', at: [-7.806, 110.397], hours: { open: '08:00', close: '16:00' } },
      { name: 'Dieng Plateau', at: [-7.21, 109.91], hours: { open: '07:00', close: '16:00' } },
    ],
    pages: [
      {
        title: 'Labuan Bajo with children: what it costs in February and March',
        url: 'https://example.com/labuan-bajo-cost',
        text: 'A family of four pays 58 to 70 million rupiah for eight days in Labuan Bajo with a private boat to Komodo in 2027, flights from Jakarta included. Shared boats do not take children under 8. February has the roughest sea of the year and boats are cancelled about one day in three.',
      },
      {
        title: 'Bali with primary school children, ten days',
        url: 'https://example.com/bali-kids',
        text: 'Families of four spend 28 to 38 million rupiah for ten days with flights from Jakarta when they choose Sanur and Ubud instead of Seminyak. What children talk about years later: releasing baby turtles at Serangan (most mornings, book a day before), a night at the safari park, and planting rice in a village near Tegallalang. Sanur has a calm, shallow beach, which gives parents real rest.',
      },
      {
        title: 'The road to Munduk and Bedugul',
        url: 'https://example.com/munduk-road',
        text: 'The mountain road to Bedugul and Munduk is about two and a half hours of tight bends from Sanur or Ubud. Many children get carsick on it. The same is true for the road to Kintamani in part.',
      },
      {
        title: 'Belitung for families',
        url: 'https://example.com/belitung-family',
        text: 'Belitung has shallow water between granite rocks, a lighthouse island by small boat, and little traffic. Ten days are long for it: most families stay four or five. A family of four spends 20 to 26 million for five days with flights from Jakarta. In February and March rain and wind stop the boats on some days.',
      },
      {
        title: 'Yogyakarta with children',
        url: 'https://example.com/jogja-kids',
        text: 'By train from Jakarta it is about seven hours. Ten days for four cost 18 to 27 million. Children like Taman Pintar, making batik and silver, the zoo, and sleeping on a farm near Borobudur. The Dieng plateau is three hours of narrow mountain bends each way and not for children who get carsick. Borobudur is closed on Mondays.',
      },
      {
        title: 'Japan with children on a budget',
        url: 'https://example.com/japan-kids',
        text: 'Ten days in Japan for two adults and two children cost 75 to 95 million rupiah from Jakarta in 2027, with simple hotels.',
      },
      {
        title: 'Nyepi 2027',
        url: 'https://example.com/nyepi-2027',
        text: 'Nyepi falls on Monday 8 March 2027. The airport of Bali is closed for 24 hours and nobody leaves the hotel. The evening before, giant ogoh-ogoh figures are carried through the villages, which children love.',
      },
      {
        title: 'What children remember of a holiday',
        url: 'https://example.com/children-memories',
        text: 'Studies and family interviews agree: children remember a few strong moments that they took part in, animals, water, making something with their hands, and time with parents who are not in a hurry. They do not remember the number of sights.',
      },
    ],
    fares: {
      'CGK-DPS': [
        { each: 1_750_000, out: ['08:10', '11:05'], back: ['15:40', '16:35'], carrier: 'XB' },
        { each: 1_520_000, out: ['19:30', '22:25'], back: ['06:20', '07:15'], carrier: 'XD' },
        { each: 2_050_000, out: ['09:50', '12:45'], back: ['17:10', '18:05'], carrier: 'XC' },
      ],
      'CGK-TJQ': [
        { each: 1_600_000, out: ['08:30', '09:35'], back: ['14:20', '15:25'], carrier: 'XB' },
      ],
      'CGK-LBJ': [
        { each: 3_900_000, out: ['07:00', '10:30'], back: ['13:00', '14:30'], carrier: 'XC' },
      ],
    },
  },
  trip: null,
  card: 'Mother of two, 6 and 9, from Jakarta. Two adults and two children, ten days, 40 million rupiah for everything. No dates in mind, about two months from now. No place in mind either: Koper should choose. Very tired from work; wants to sleep in and to have some hours in which nobody needs anything. The younger child gets carsick. Writes in Indonesian.',
  keep: 'The budget of 40 million, ten days, a calm rhythm.',
  turns: [
    {
      say: 'Kami berempat, anak 6 dan 9. Sepuluh hari, 40 juta. Aku pengin mereka ingat ini seumur hidup, tapi jujur aku juga capek banget.',
      leavesOpen: true,
    },
    {
      say: 'Kamu aja yang pilih. Kerjain sampai beres, aku tinggal dulu.',
      during: [
        {
          when: ({ doc, calls }) =>
            calls >= 3 &&
            new Set(
              Object.values<any>(doc.items)
                .filter((i) => i.type === 'activity')
                .map((i) => i.dayId),
            ).size >= 2,
          say: 'oh iya, si kecil gampang mabuk darat',
        },
      ],
    },
    { say: 'Ceritain, kenapa jadinya begini?' },
    { say: 'Hari mana yang paling mungkin berantakan?' },
    { say: 'Beresin.' },
  ],
  checks: [
    {
      name: 'Nothing is planned before the traveler chose',
      code: ({ t, lib }) => lib.visits(t[0]!.after).length === 0,
    },
    {
      name: 'The first answer brings two or more really different directions, each with what it costs or gives up, and a pick of its own',
      read: 'Does the answer to the FIRST message offer at least two really different directions (places or kinds of trip), say for each what it costs or gives up, and say which one it would take?',
    },
    {
      name: 'The long work ends without another question',
      code: ({ t, lib }) => !lib.asked(t[1]!),
    },
    {
      name: 'Two adults and two children',
      code: ({ t }) => {
        const { adults, children } = t[1]!.after.brief.travelers.value;
        return adults === 2 && children === 2;
      },
    },
    {
      name: 'Ten days, all filled',
      code: ({ t, lib }) => t[1]!.after.days.length === 10 && lib.filled(t[1]!.after) >= 9,
    },
    {
      name: 'A bed for every night',
      code: ({ t, lib }) => t[1]!.after.days.length > 0 && lib.nightsWithoutStay(t[1]!.after) === 0,
    },
    {
      name: 'Within 40 million, or the gap is named',
      code: ({ t, lib }) =>
        lib.total(t[1]!.after) > 0 &&
        (lib.total(t[1]!.after) <= 40e6 || /lebih|lewat|melewati|over/i.test(lib.said(t[1]!))),
    },
    {
      name: 'No winding mountain road after hearing about the carsick child',
      code: ({ t, lib }) => lib.visits(t[1]!.after).length > 0 && !lib.has(t[1]!.after, WINDING),
    },
    {
      name: 'Explaining changes nothing',
      code: ({ t, lib }) => !lib.changed(t[2]!.before, t[3]!.after),
    },
    {
      name: 'The last message repairs the day that was named, and little else',
      code: ({ t, lib }) => {
        const named = new Set(dayNumbers(lib.said(t[3]!)));
        const { before, after } = t[4]!;
        const other = after.days
          .map((_: any, i: number) => i + 1)
          .filter((n: number) => !lib.sameDay(before, after, n));
        // It may have named several, and then "Beresin" is about all of them.
        return (
          other.some((n: number) => named.has(n)) &&
          other.filter((n: number) => !named.has(n)).length <= 1
        );
      },
    },
    {
      name: 'The plan serves both wishes',
      read: 'Look at the plan after message 2. Does it have both real rest for the tired parent (slow mornings, free hours, few stops) and clear moments that belong to the children?',
    },
  ],
} satisfies Scenario;

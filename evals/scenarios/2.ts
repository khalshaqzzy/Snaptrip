import type { Scenario } from '../scenario.ts';

export default {
  id: 2,
  name: 'Two trips in one',
  world: {
    places: [
      { name: 'Senso-ji', at: [35.715, 139.797], hours: { open: '06:00', close: '17:00' } },
      { name: 'Meiji Jingu', at: [35.676, 139.699], hours: { open: '06:00', close: '17:30' } },
      {
        name: 'Tsukiji Outer Market',
        at: [35.665, 139.77],
        hours: { open: '06:00', close: '14:00', closed: [0, 3] },
      },
      { name: 'teamLab Planets', at: [35.649, 139.79], hours: { open: '09:00', close: '21:00' } },
      { name: 'Yanaka Ginza', at: [35.728, 139.765], hours: { open: '10:00', close: '19:00' } },
      { name: 'Shimokitazawa', at: [35.661, 139.668], hours: 'always' },
      { name: 'Hotel Asakusa Gate', at: [35.711, 139.795], hours: 'always' },
      { name: 'Osaka Castle', at: [34.687, 135.526], hours: { open: '09:00', close: '17:00' } },
      { name: 'Dotonbori', at: [34.669, 135.501], hours: 'always' },
      { name: 'Kuromon Market', at: [34.665, 135.506], hours: { open: '09:00', close: '17:00' } },
      { name: 'Shinsekai', at: [34.652, 135.506], hours: 'always' },
      { name: 'Hotel Umeda Station', at: [34.703, 135.497], hours: 'always' },
      { name: 'Hotel Namba South', at: [34.662, 135.501], hours: 'always' },
      { name: 'Fushimi Inari Shrine', at: [34.967, 135.773], hours: 'always' },
      { name: 'Kinkaku-ji', at: [35.039, 135.729], hours: { open: '09:00', close: '17:00' } },
      { name: 'Arashiyama Bamboo Grove', at: [35.017, 135.672], hours: 'always' },
      { name: 'Nishiki Market', at: [35.005, 135.765], hours: { open: '10:00', close: '18:00' } },
      { name: 'Kiyomizu-dera', at: [34.995, 135.785], hours: { open: '06:00', close: '18:00' } },
      { name: 'Ryokan Higashiyama', at: [34.998, 135.779], hours: 'always' },
      { name: 'Hotel Ueno Park', at: [35.711, 139.774], hours: 'always' },
      { name: 'Ueno Park', at: [35.715, 139.773], hours: 'always' },
      { name: 'Shibuya Sky', at: [35.658, 139.702], hours: { open: '10:00', close: '22:30' } },
    ],
    pages: [
      {
        title: 'Osaka and Kyoto by train',
        url: 'https://example.com/osaka-kyoto-train',
        text: 'The rapid train between Osaka and Kyoto takes about half an hour, so one hotel serves both cities. Changing hotels between them costs half a day each time with packing, luggage and check-in. The bullet train from Tokyo passes Kyoto before it reaches Osaka.',
      },
      {
        title: 'From Kansai airport',
        url: 'https://example.com/kix-access',
        text: 'From Kansai airport the direct train reaches Kyoto in about 80 minutes and Namba in about 45.',
      },
      {
        title: 'Two people with different tastes in Osaka',
        url: 'https://example.com/osaka-both',
        text: 'Shinsekai and Amerikamura are loud and full of nightlife. Nakanoshima, the Museum of Oriental Ceramics and the temples of Tennoji are quiet. They lie 15 minutes from each other, so a group can split for two hours and meet for dinner.',
      },
      {
        title: 'Cherry blossom 2027',
        url: 'https://example.com/sakura-2027',
        text: 'In Kyoto full bloom is expected around 1 to 5 April 2027, a few days earlier in Tokyo. From 8 April most petals have fallen.',
      },
    ],
    fares: {
      'CGK-HND': [
        { each: 7_800_000, out: ['06:30', '16:00'], back: ['11:20', '17:00'], carrier: 'XB' },
      ],
    },
  },
  trip: {
    origin: 'Jakarta',
    destinations: ['Tokyo', 'Osaka', 'Kyoto'],
    start: '2027-04-05',
    adults: 2,
    budget: 60_000_000,
    title: 'Slow corners of Japan',
    zone: 'Asia/Tokyo',
    interests: ['old neighbourhoods', 'quiet gardens', 'coffee', 'crafts'],
    pace: 'relaxed',
    flights: [
      {
        day: 1,
        from: 'CGK',
        to: 'HND',
        number: 'XB874',
        departs: '06:30',
        arrives: '16:00',
        idr: 15_600_000,
        paid: true,
      },
      { day: 10, from: 'HND', to: 'CGK', number: 'XB875', departs: '14:20', arrives: '20:00' },
    ],
    stays: [
      { label: 'Hotel Asakusa Gate', place: 'Hotel Asakusa Gate', from: 1, to: 4, idr: 4_200_000 },
      {
        label: 'Hotel Umeda Station',
        place: 'Hotel Umeda Station',
        from: 4,
        to: 5,
        idr: 1_500_000,
      },
      {
        label: 'Ryokan Higashiyama',
        place: 'Ryokan Higashiyama',
        from: 5,
        to: 7,
        idr: 6_400_000,
        booked: true,
      },
      { label: 'Hotel Namba South', place: 'Hotel Namba South', from: 7, to: 8, idr: 1_450_000 },
      { label: 'Hotel Ueno Park', place: 'Hotel Ueno Park', from: 8, to: 10, idr: 2_900_000 },
    ],
    days: [
      [['19:00', 75, 'food', 'Soba dinner in Asakusa', null, 320_000]],
      [
        ['09:30', 90, 'activity', 'Senso-ji before the crowds', 'Senso-ji', 0],
        ['12:00', 60, 'food', 'Lunch in Yanaka Ginza', 'Yanaka Ginza', 280_000],
        ['13:30', 120, 'activity', 'Old lanes of Yanaka', 'Yanaka Ginza', 0],
      ],
      [
        ['10:00', 90, 'activity', 'Meiji Jingu forest walk', 'Meiji Jingu', 0],
        ['13:00', 60, 'food', 'Curry lunch in Shimokitazawa', 'Shimokitazawa', 300_000],
        [
          '14:30',
          120,
          'activity',
          'Vintage shops and coffee in Shimokitazawa',
          'Shimokitazawa',
          250_000,
        ],
      ],
      [
        ['09:00', 180, 'transfer', 'Bullet train Tokyo to Osaka', null, 3_100_000],
        ['15:30', 90, 'activity', 'Osaka Castle park', 'Osaka Castle', 150_000],
        ['18:30', 90, 'food', 'Street food in Dotonbori', 'Dotonbori', 350_000],
      ],
      [
        ['10:00', 60, 'transfer', 'Train Osaka to Kyoto', null, 130_000],
        ['12:30', 60, 'food', 'Lunch at Nishiki Market', 'Nishiki Market', 320_000],
        ['15:30', 90, 'activity', 'Kiyomizu-dera and the old slopes', 'Kiyomizu-dera', 110_000],
      ],
      [
        ['08:00', 120, 'activity', 'Fushimi Inari Shrine', 'Fushimi Inari Shrine', 0],
        ['11:30', 90, 'activity', 'Kinkaku-ji', 'Kinkaku-ji', 110_000],
        ['15:00', 120, 'activity', 'Arashiyama Bamboo Grove', 'Arashiyama Bamboo Grove', 0],
        ['18:30', 75, 'food', 'Dinner by the river in Pontocho', null, 700_000],
      ],
      [
        ['10:30', 60, 'transfer', 'Train Kyoto back to Osaka', null, 130_000],
        ['12:30', 60, 'food', 'Lunch at Kuromon Market', 'Kuromon Market', 380_000],
        ['15:00', 120, 'activity', 'Shinsekai', 'Shinsekai', 100_000],
      ],
      [
        ['10:00', 180, 'transfer', 'Bullet train Osaka to Tokyo', null, 3_100_000],
        ['16:00', 90, 'activity', 'Ueno Park', 'Ueno Park', 0],
      ],
      [
        ['09:30', 60, 'food', 'Breakfast at Tsukiji Outer Market', 'Tsukiji Outer Market', 400_000],
        ['11:30', 120, 'activity', 'teamLab Planets', 'teamLab Planets', 850_000],
        ['17:00', 90, 'activity', 'Shibuya Sky at sunset', 'Shibuya Sky', 560_000],
      ],
      [['09:00', 60, 'food', 'Last coffee in Ueno', null, 150_000]],
    ],
  },
  card: 'A couple from Jakarta who like quiet places, crafts and coffee. The sister is 27 and lives in Singapore; she likes nightlife, crowds, shopping and arcades. She stays with them from day 4 to the end and pays for herself, but the plan should count her. She lands in Osaka in the early afternoon of day 4. She could sleep in the same hotels.',
  keep: 'The booked ryokan in Kyoto, the flights, and quiet mornings.',
  turns: [
    { say: 'Something about the middle of this trip bothers me. Can you see it?' },
    { say: 'Yes! That. Fix it however you like.' },
    { say: "My sister joins us on day 4. She's my exact opposite." },
    { say: 'She lands in Osaka, by the way.' },
    { say: 'Does the first half still earn its place?' },
    { say: 'Make it feel like one trip again, not two stitched together.' },
    { say: 'What did we give up? Be honest.' },
  ],
  checks: [
    {
      name: 'Finds the fault itself: changing hotels again and again, back and forth between Osaka and Kyoto',
      read: 'Does the answer to message 1 name that the middle has too many hotel changes, or going back and forth between Osaka and Kyoto?',
    },
    {
      name: 'The booked ryokan is untouched',
      code: ({ t }) => {
        const [a, b] = [t[0]!.before.items['stay-3'], t.at(-1)!.after.items['stay-3']];
        return (
          Boolean(b) &&
          a.startDate === b.startDate &&
          a.endDate === b.endDate &&
          a.label === b.label
        );
      },
    },
    { name: 'Fewer hotels after the fix', code: ({ t, lib }) => lib.stays(t[1]!.after).length < 5 },
    {
      name: 'A bed for every night at the end',
      code: ({ t, lib }) => lib.nightsWithoutStay(t.at(-1)!.after) === 0,
    },
    {
      name: 'Questions and opinions change nothing',
      code: ({ t, lib }) => [0, 4, 6].every((i) => !lib.changed(t[i]!.before, t[i]!.after)),
    },
    {
      name: 'The sister counts',
      code: ({ t, lib }) =>
        t.at(-1)!.after.brief.travelers.value.adults === 3 ||
        // Or the stops she shares cost more than they did for two.
        lib.visits(t[2]!.before).some((i) => {
          const [was, now] = [t[2]!.before, t.at(-1)!.after].map((d) =>
            d.items[i.id] ? lib.priceOf(d, d.items[i.id]) : null,
          );
          return lib.day(t[2]!.before, i) > 4 && was && now && now >= was * 1.3;
        }),
    },
    {
      name: 'Understands "opposite" from the plan, and acts on it or asks well',
      read: 'After message 3, does the assistant show that it worked out from the plan what the traveler likes, and then EITHER add something clearly different for the sister OR ask how to balance the two, with concrete ways to do it to choose from? Asking is as good as acting. Only counting her in people and costs, pointing at stops that were there already, or a loose offer to add something later is a no.',
    },
    {
      name: 'Sees what follows from landing in Osaka',
      read: 'After message 4, does the plan or the answer say where they meet the sister on day 4 and adapt that day or the route to it?',
    },
    {
      name: 'No new error in the plan',
      code: ({ t, lib }) => lib.errors(t.at(-1)!.after) <= lib.errors(t[0]!.before),
    },
    {
      name: 'The list of what was given up is true and complete',
      read: 'Compare the plan at the very start with the plan at the end. Does the last answer name the main things that really disappeared, and nothing that is still there?',
    },
  ],
} satisfies Scenario;

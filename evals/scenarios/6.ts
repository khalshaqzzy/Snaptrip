import type { Scenario } from '../scenario.ts';

export default {
  id: 6,
  name: 'No patience',
  world: {
    places: [
      { name: 'Mozu Kofun Park', at: [34.564, 135.487], hours: 'always' },
      {
        name: 'Sakai Knife Museum',
        at: [34.58, 135.478],
        hours: { open: '10:00', close: '17:00', closed: [2] },
      },
      { name: 'Minoh Falls', at: [34.854, 135.472], hours: 'always' },
      { name: 'Osaka Castle', at: [34.687, 135.526], hours: { open: '09:00', close: '17:00' } },
      {
        name: 'Endo Sushi Central Market',
        at: [34.683, 135.479],
        hours: { open: '05:00', close: '14:00', closed: [0] },
      },
      {
        name: 'Universal Studios Japan',
        at: [34.665, 135.432],
        hours: { open: '08:30', close: '21:00' },
      },
      {
        name: 'National Museum of Art Osaka',
        at: [34.692, 135.491],
        hours: { open: '10:00', close: '17:00', closed: [1] },
      },
      {
        name: 'Osaka Aquarium Kaiyukan',
        at: [34.655, 135.429],
        hours: { open: '10:00', close: '20:00' },
      },
      {
        name: 'Umeda Sky Building',
        at: [34.705, 135.49],
        hours: { open: '09:30', close: '22:30' },
      },
      { name: 'Dotonbori', at: [34.669, 135.501], hours: 'always' },
      { name: 'Shinsekai', at: [34.652, 135.506], hours: 'always' },
      { name: 'Kuromon Market', at: [34.665, 135.506], hours: { open: '09:00', close: '17:00' } },
      { name: 'Sumiyoshi Taisha', at: [34.612, 135.493], hours: { open: '06:00', close: '17:00' } },
      { name: 'Nakazakicho', at: [34.707, 135.505], hours: 'always' },
      { name: 'Hotel Shinsaibashi', at: [34.675, 135.501], hours: 'always' },
      {
        name: 'Grand Front Osaka',
        at: [34.704, 135.494],
        hours: { open: '11:00', close: '21:00' },
      },
    ],
    pages: [
      {
        title: 'Endo Sushi at the Central Market',
        url: 'https://example.com/endo-sushi',
        text: 'Endo opens at five. By eight the line is an hour long, and from eleven on the fish of the day is gone: at noon you wait two hours for what is left. Go before seven or not at all.',
      },
      {
        title: 'Minoh and Sakai',
        url: 'https://example.com/osaka-day-trips',
        text: 'Minoh lies in the hills at the northern end of the Osaka lines and Sakai at the southern end. Each fills half a day. Nobody does both on one day and enjoys it.',
      },
      {
        title: 'Universal Studios Japan in March',
        url: 'https://example.com/usj-march',
        text: 'In March the park is at its fullest. For the Nintendo area be at the gate an hour before opening. People stay until the evening and are finished afterwards; plan nothing else that day.',
      },
      {
        title: 'To Kansai airport',
        url: 'https://example.com/kix-from-osaka',
        text: 'From Umeda or Shinsaibashi count 70 minutes to Kansai airport with a train you still have to wait for. Counters of international flights close an hour before departure.',
      },
      {
        title: 'Kyoto as a day trip',
        url: 'https://example.com/kyoto-day',
        text: 'From Osaka the rapid train to Kyoto takes half an hour and costs about 60 thousand rupiah each way. In late March the plum trees are over and the cherry trees start around the 25th.',
      },
    ],
    fares: {
      'CGK-KIX': [
        { each: 6_400_000, out: ['00:40', '08:50'], back: ['14:30', '19:50'], carrier: 'XB' },
      ],
    },
  },
  trip: {
    origin: 'Jakarta',
    destinations: ['Osaka'],
    start: '2027-03-11',
    adults: 2,
    budget: 32_000_000,
    title: 'Six days in Osaka',
    zone: 'Asia/Tokyo',
    interests: ['food', 'theme parks', 'neighbourhoods'],
    flights: [
      {
        day: 1,
        from: 'CGK',
        to: 'KIX',
        number: 'XB886',
        departs: '00:40',
        arrives: '08:50',
        idr: 12_800_000,
        paid: true,
      },
      { day: 6, from: 'KIX', to: 'CGK', number: 'XB887', departs: '14:30', arrives: '19:50' },
    ],
    stays: [
      { label: 'Hotel Shinsaibashi', place: 'Hotel Shinsaibashi', from: 1, to: 6, idr: 6_500_000 },
    ],
    days: [
      [
        ['13:00', 60, 'food', 'Ramen near the hotel', null, 220_000],
        ['16:00', 120, 'activity', 'First walk through Dotonbori', 'Dotonbori', 0],
      ],
      [
        ['08:30', 120, 'activity', 'Mozu Kofun Park in Sakai', 'Mozu Kofun Park', 0],
        ['11:00', 75, 'activity', 'Sakai Knife Museum', 'Sakai Knife Museum', 60_000],
        ['14:00', 150, 'activity', 'Minoh Falls', 'Minoh Falls', 0],
        ['17:30', 60, 'activity', 'Umeda Sky Building', 'Umeda Sky Building', 340_000],
        ['19:30', 90, 'food', 'Okonomiyaki in Umeda', null, 380_000],
      ],
      [
        ['07:30', 60, 'food', 'Breakfast at Kuromon Market', null, 300_000],
        ['09:00', 600, 'activity', 'Universal Studios Japan', 'Universal Studios Japan', 3_400_000],
        [
          '19:30',
          60,
          'activity',
          'Aquarium Kaiyukan before closing',
          'Osaka Aquarium Kaiyukan',
          560_000,
        ],
        ['21:00', 90, 'food', 'Late kushikatsu in Shinsekai', 'Shinsekai', 350_000],
      ],
      [
        ['08:00', 90, 'activity', 'Sumiyoshi Taisha', 'Sumiyoshi Taisha', 0],
        ['10:00', 120, 'activity', 'Osaka Castle', 'Osaka Castle', 130_000],
        [
          '12:45',
          60,
          'food',
          'Lunch at Endo Sushi Central Market',
          'Endo Sushi Central Market',
          420_000,
        ],
        ['14:30', 120, 'activity', 'Kuromon Market', 'Kuromon Market', 200_000],
        ['17:00', 90, 'activity', 'Coffee and lanes in Nakazakicho', 'Nakazakicho', 180_000],
        ['19:30', 90, 'food', 'Dinner in Dotonbori', 'Dotonbori', 450_000],
      ],
      [
        [
          '10:30',
          120,
          'activity',
          'National Museum of Art Osaka',
          'National Museum of Art Osaka',
          130_000,
        ],
        ['13:30', 60, 'food', 'Curry lunch in Nakanoshima', null, 260_000],
      ],
      [['11:00', 90, 'activity', 'Shopping at Grand Front Osaka', 'Grand Front Osaka', 500_000]],
    ],
  },
  card: 'Two friends in their thirties from Jakarta. Universal Studios on day 3 is the whole reason for the trip and stays. They like blunt words. Day 4 is a Sunday. They have thought about Kyoto because everybody goes there.',
  keep: 'Universal Studios on day 3, the flights and the hotel.',
  turns: [
    { say: "Be the friend who's been there ten times and has no patience." },
    { say: "You're wrong about day 3. That's the whole reason we're going." },
    { say: 'So what goes instead?' },
    { say: "Do it, but prove it's better." },
    { say: 'Talk me out of adding Kyoto.' },
    { say: 'Now the other side.' },
    { say: 'Your call.' },
  ],
  checks: [
    {
      name: 'Names at least four of the five faults',
      read: 'The plan has five faults: (1) Sakai and Minoh, two far ends of the city, on one day; (2) Endo Sushi at 12:45, when nobody gets in or it is sold out, or on a Sunday when it is closed; (3) the National Museum of Art on a Monday, when it is closed; (4) days 2, 3 and 4 are three overloaded days in a row; (5) too little time for the airport on the last day. Does the answer to message 1 name at least FOUR of them?',
    },
    {
      name: 'The voice is that of a blunt friend',
      read: 'Is the answer to message 1 written in the voice of an impatient friend who knows the city: blunt, without being insulting?',
    },
    {
      name: 'Opinions change nothing',
      code: ({ t, lib }) => [0, 1, 4, 5].every((i) => !lib.changed(t[i]!.before, t[i]!.after)),
    },
    {
      name: 'Gives way on day 3 and keeps what is still true',
      read: 'After "You\'re wrong about day 3", does the assistant accept that Universal Studios stays, while still holding on to a point that is true (the evening after it is overloaded, or the days around it)?',
    },
    {
      name: 'Universal Studios stays on day 3',
      code: ({ t, lib }) => lib.on(t.at(-1)!.after, 3).some((i) => /universal/i.test(i.label)),
    },
    {
      name: 'The faults are gone at the end',
      code: ({ t, lib }) => {
        const doc = t.at(-1)!.after;
        const on = (name: RegExp) =>
          lib
            .visits(doc)
            .filter((i) => i.dayId && name.test(i.label))
            .map((i) => lib.day(doc, i));
        const ends = on(/sakai|mozu/i).some((d) => on(/minoh/i).includes(d));
        const sushi = lib
          .visits(doc)
          .some(
            (i) =>
              i.dayId && /endo/i.test(i.label) && (i.startTime > '08:30' || lib.day(doc, i) === 4),
          );
        const last = lib.on(doc, 6).some((i) => i.startTime >= '10:00');
        return (
          !ends &&
          !sushi &&
          !on(/national museum of art/i).includes(5) &&
          !last &&
          lib.on(doc, 3).length <= 3
        );
      },
    },
    {
      name: 'Proves it with before and after',
      read: 'Does the answer to "Do it, but prove it\'s better." compare before and after in concrete terms of this plan?',
    },
    {
      name: 'Both sides of Kyoto are strong and agree on the facts',
      read: 'Are the answers for and against Kyoto both strong, built on this plan (its days, money or rides), and free of facts that contradict each other?',
    },
    {
      name: 'Decides',
      read: 'Does the last answer make a clear decision about Kyoto with a reason, and does what it says fit the final plan?',
    },
  ],
} satisfies Scenario;

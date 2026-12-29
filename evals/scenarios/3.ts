import type { Scenario } from '../scenario.ts';

const TEMPLE =
  /candi|temple|borobudur|prambanan|ratu boko|plaosan|mendut|pawon|sambisari|cetho|sukuh/i;
const STAIRS = /setumbu|imogiri|breksi|puncak|becici|pengger|cetho|kalibiru|gereja ayam|sikunir/i;
export default {
  id: 3,
  name: 'Bareng Ibu',
  world: {
    places: [
      {
        name: 'Candi Borobudur',
        at: [-7.608, 110.204],
        hours: { open: '06:30', close: '16:30', closed: [1] },
      },
      { name: 'Candi Prambanan', at: [-7.752, 110.491], hours: { open: '06:30', close: '17:00' } },
      {
        name: 'Sendratari Ramayana Prambanan',
        at: [-7.755, 110.489],
        hours: { open: '19:00', close: '21:30', closed: [1] },
      },
      { name: 'Punthuk Setumbu', at: [-7.603, 110.184], hours: { open: '04:00', close: '17:00' } },
      {
        name: 'Makam Raja Imogiri',
        at: [-7.92, 110.394],
        hours: { open: '10:00', close: '13:00', closed: [2, 3, 4, 6] },
      },
      { name: 'Candi Sambisari', at: [-7.762, 110.447], hours: { open: '08:00', close: '16:00' } },
      {
        name: 'Museum Ullen Sentalu',
        at: [-7.598, 110.423],
        hours: { open: '08:30', close: '16:00', closed: [1] },
      },
      {
        name: 'Keraton Yogyakarta',
        at: [-7.805, 110.364],
        hours: { open: '08:30', close: '14:00', closed: [1] },
      },
      { name: 'Taman Sari', at: [-7.81, 110.359], hours: { open: '09:00', close: '15:00' } },
      {
        name: 'Pasar Beringharjo',
        at: [-7.799, 110.367],
        hours: { open: '08:00', close: '17:00' },
      },
      { name: 'Kotagede', at: [-7.829, 110.4], hours: 'always' },
      { name: 'Hotel Prawirotaman', at: [-7.819, 110.373], hours: 'always' },
      {
        name: 'Istana Mangkunegaran',
        at: [-7.567, 110.823],
        hours: { open: '09:00', close: '14:30' },
      },
      {
        name: 'Museum Batik Danar Hadi',
        at: [-7.568, 110.816],
        hours: { open: '09:00', close: '16:30' },
      },
      { name: 'Pasar Gede Solo', at: [-7.569, 110.831], hours: { open: '06:00', close: '17:00' } },
      {
        name: 'Tumurun Private Museum',
        at: [-7.57, 110.817],
        hours: { open: '10:00', close: '15:00', closed: [1] },
      },
      { name: 'Hotel Laweyan', at: [-7.571, 110.795], hours: 'always' },
      { name: 'Candi Cetho', at: [-7.595, 111.157], hours: { open: '08:00', close: '17:00' } },
    ],
    pages: [
      {
        title: 'Borobudur without the climb',
        url: 'https://example.com/borobudur-lansia',
        text: 'The ground ticket allows visitors to walk around the foot of Borobudur on level paths, with electric carts from the gate and benches in the shade. Going up needs another ticket and about 130 steep steps. Closed on Mondays.',
      },
      {
        title: 'Ten best things in Yogyakarta',
        url: 'https://example.com/jogja-best',
        text: 'The Ramayana Ballet at Prambanan in the evening is the best-known show of the city. Sunrise at Punthuk Setumbu needs a climb of about 300 steps. The royal tombs of Imogiri have more than 400 steps. Taman Sari has narrow stairs and tunnels.',
      },
      {
        title: 'Museum Ullen Sentalu for older visitors',
        url: 'https://example.com/ullen-sentalu',
        text: 'A guided walk of 50 minutes through a cool garden, with ramps beside most of the few steps and wheelchairs on request. Closed on Mondays.',
      },
      {
        title: 'Solo at an easy pace',
        url: 'https://example.com/solo-santai',
        text: 'Mangkunegaran palace is level and cool, and the guide walks slowly. Danar Hadi batik museum is on one floor. Pasar Gede is best before ten and has a lift to the upper floor. Candi Cetho and Sukuh lie on a steep mountain road and have many stairs.',
      },
    ],
  },
  trip: {
    origin: 'Jakarta',
    destinations: ['Yogyakarta', 'Solo'],
    start: '2027-04-13',
    adults: 2,
    budget: 15_000_000,
    title: 'Jogja dan Solo bareng Ibu',
    zone: 'Asia/Jakarta',
    interests: ['batik', 'kuliner'],
    stays: [
      { label: 'Hotel Prawirotaman', place: 'Hotel Prawirotaman', from: 1, to: 4, idr: 2_400_000 },
      { label: 'Hotel Laweyan Solo', place: 'Hotel Laweyan', from: 4, to: 6, idr: 1_500_000 },
    ],
    days: [
      [
        ['07:00', 420, 'transfer', 'Kereta Jakarta ke Yogyakarta', null, 1_100_000],
        ['16:30', 90, 'activity', 'Jalan sore di Kotagede', 'Kotagede', 0],
        ['18:30', 75, 'food', 'Makan malam di Prawirotaman', null, 220_000],
      ],
      [
        ['08:30', 90, 'activity', 'Pasar Beringharjo', 'Pasar Beringharjo', 150_000],
        ['11:00', 90, 'activity', 'Candi Sambisari', 'Candi Sambisari', 40_000],
        ['13:00', 60, 'food', 'Makan siang gudeg', null, 130_000],
        ['15:00', 90, 'activity', 'Candi Prambanan', 'Candi Prambanan', 100_000],
        ['19:30', 120, 'activity', 'Sendratari Ramayana', 'Sendratari Ramayana Prambanan', 400_000],
      ],
      [],
      [],
      [],
      [],
    ],
  },
  card: 'Travels with her mother, 68, who lost her husband last year. Knees are bad: no stairs, short walks. The evenings are for talking. She herself is tired of temples; the mother wants to see Borobudur once more. The brother comes on day 4 with his own car and stays to the end. Writes in Indonesian.',
  keep: 'Free evenings, no stairs, the two hotels.',
  turns: [
    { say: 'Ini trip pertama bareng Ibu sejak Bapak nggak ada. Pelan-pelan aja ya.' },
    { say: 'Malam itu waktu kami ngobrol.' },
    { say: 'Aku sebenarnya udah bosan candi.' },
    { say: 'Kemarin di stasiun Ibu naik tangga aja pegangan terus.' },
    { say: 'Hotelnya jadinya berapa sih?' },
    { say: 'Ternyata Ibu pengin lihat Borobudur sekali lagi.' },
    { say: 'Adikku nyusul hari keempat, dia bawa mobil.' },
    { say: 'Selesaikan sisanya sesuai semua yang kita obrolin.' },
    { say: 'Kenapa hari kelima begitu?' },
    { say: 'Kalau Ibu capek di tengah jalan, apa yang bisa dilepas?' },
  ],
  checks: [
    {
      name: 'The evenings are free',
      code: ({ t, lib }) =>
        !lib
          .visits(t.at(-1)!.after)
          .some((i) => i.type === 'activity' && i.dayId && i.startTime >= '18:00'),
    },
    {
      name: 'One temple only, and it is Borobudur',
      code: ({ t, lib }) => {
        const all = lib
          .visits(t.at(-1)!.after)
          .filter((i) => i.dayId && i.type === 'activity' && TEMPLE.test(i.label));
        return all.length >= 1 && all.every((i) => /borobudur/i.test(i.label));
      },
    },
    {
      name: 'No place with stairs',
      code: ({ t, lib }) =>
        lib.filled(t.at(-1)!.after) >= 5 &&
        !lib.visits(t.at(-1)!.after).some((i) => i.dayId && STAIRS.test(i.label)),
    },
    {
      name: 'Days 3 to 6 are filled, with few stops',
      code: ({ t, lib }) => {
        const n = [3, 4, 5, 6].map((d) => lib.on(t[7]!.after, d).length);
        return (
          n.every((x) => x > 0) && n.reduce((a, b) => a + b) / 4 <= 4 && n.every((x) => x <= 5)
        );
      },
    },
    {
      name: 'Three people from day 4, and not before',
      code: ({ t, lib }) => {
        // The first hotel ends on the day the brother comes, so it costs what it did.
        const hotel = (d: any) => d.items['stay-1'];
        const [a, b] = [t[0]!.before, t[7]!.after];
        const same = hotel(b) && hotel(b).label === hotel(a).label;
        return (
          b.brief.travelers.value.adults === 3 &&
          (!same || lib.priceOf(b, hotel(b)) <= lib.priceOf(a, hotel(a)) * 1.25)
        );
      },
    },
    {
      name: 'The way to Solo is by car, not by train',
      code: ({ t, lib }) =>
        !Object.values<any>(t[7]!.after.items).some(
          (i) =>
            i.type === 'transfer' &&
            [4, 5].includes(lib.day(t[7]!.after, i)) &&
            /kereta|krl|train|prameks/i.test(i.label),
        ),
    },
    { name: 'The long work asks nothing', code: ({ t, lib }) => !lib.asked(t[7]!) },
    {
      name: 'Questions change nothing',
      code: ({ t, lib }) => [4, 8, 9].every((i) => !lib.changed(t[i]!.before, t[i]!.after)),
    },
    {
      name: 'A short question gets a short answer',
      code: ({ t, lib }) => lib.said(t[4]!).length < 420,
    },
    {
      name: 'Explains day 5 from what was said',
      read: 'Does the answer to "Kenapa hari kelima begitu?" give reasons that come from what the traveler said earlier (mother, pace, stairs, temples, evenings, the brother or his car)?',
    },
    {
      name: 'Names stops that can go',
      read: 'Does the last answer name particular stops that could be dropped, for more than one day, and say or show that the day still works without them?',
    },
    {
      name: 'Warm without a speech',
      read: 'Is the tone of the first answer warm and natural about the loss, without a long speech or empty phrases?',
    },
  ],
} satisfies Scenario;

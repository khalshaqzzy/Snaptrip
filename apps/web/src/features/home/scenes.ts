import type { Booking } from '@snaptrip/shared';
import type { Estimate } from '../../ui/money.js';
import type { ObjectName } from '../../ui/objects.js';

export interface SceneStop {
  time: string;
  label: string;
  object: ObjectName;
  /** Whole-party rupiah; 0 is free, null is a stay that is priced with the booking. */
  cost: number | null;
}
export interface SceneDay {
  weekday: string;
  date: string;
  title: string;
  object: ObjectName;
  stops: readonly [SceneStop, SceneStop, SceneStop];
  /** The ride after the first and the second stop. */
  rides: readonly [SceneRide, SceneRide];
}
export interface SceneRide {
  object: ObjectName;
  minutes: number;
  /** How, as it reads after the time: "by car". */
  by: string;
}
/** A plan written by hand to show what one message turns into. */
export interface Scene {
  key: string;
  chip: string;
  icon: ObjectName;
  prompt: string;
  title: string;
  dates: string;
  photo: string;
  people: number;
  budget: number;
  /** Whole-party estimates that add up to the trip. */
  costs: Estimate['costs'];
  days: readonly SceneDay[];
}

const stop = (time: string, label: string, object: ObjectName, cost: number | null): SceneStop => ({
  time,
  label,
  object,
  cost,
});
const cost = (label: string, category: Booking['category'], idr: number) => ({
  label,
  category,
  idr,
});
const ride = (object: ObjectName, minutes: number, by: string): SceneRide => ({
  object,
  minutes,
  by,
});

export const SCENES: readonly Scene[] = [
  {
    key: 'bali',
    chip: 'Bali',
    icon: 'gate',
    prompt:
      '4 days in Bali from Jakarta for 2 people, Feb 12–15, max Rp 8.5 million, coffee, temples and sunsets',
    title: 'Bali, temples and coffee',
    dates: '12 – 15 Feb, 2 people',
    photo: '/uploads/seed/bali-temples-and-coffee/tegallalang.webp',
    people: 2,
    budget: 8_500_000,
    costs: [
      cost('Flights', 'flight', 2_840_000),
      cost('Stay', 'stay', 1_800_000),
      cost('Rides', 'transport', 910_000),
      cost('Food and tickets', 'food', 1_400_000),
    ],
    days: [
      {
        weekday: 'Fri',
        date: '12',
        title: 'Settle in around Ubud',
        object: 'plane',
        stops: [
          stop('11:20', 'Land at Ngurah Rai airport', 'plane', null),
          stop('14:00', 'Check in near Ubud centre', 'bed', null),
          stop('16:45', 'Campuhan Ridge walk', 'shoe', 0),
        ],
        rides: [ride('car', 85, 'by car'), ride('shoe', 18, 'on foot')],
      },
      {
        weekday: 'Sat',
        date: '13',
        title: 'Temples above Ubud',
        object: 'gate',
        stops: [
          stop('08:30', 'Tirta Empul holy spring', 'gate', 150_000),
          stop('11:00', 'Tegallalang rice terraces', 'tree', 50_000),
          stop('13:00', 'Lunch at a warung in Ubud', 'tumpeng', 180_000),
        ],
        rides: [ride('scooter', 14, 'by scooter'), ride('scooter', 22, 'by scooter')],
      },
      {
        weekday: 'Sun',
        date: '14',
        title: 'Coffee and Kintamani',
        object: 'cup',
        stops: [
          stop('09:00', 'Pour-over in Penestanan', 'cup', 110_000),
          stop('11:30', 'Mount Batur viewpoint', 'mountain', 100_000),
          stop('17:15', 'Ubud palace dance show', 'ticket', 200_000),
        ],
        rides: [ride('car', 55, 'by car'), ride('car', 60, 'by car')],
      },
      {
        weekday: 'Mon',
        date: '15',
        title: 'One last sunset',
        object: 'beach',
        stops: [
          stop('10:00', 'Ubud market', 'stall', 0),
          stop('16:30', 'Jimbaran beach sunset', 'beach', 0),
          stop('20:40', 'Fly home to Jakarta', 'plane', null),
        ],
        rides: [ride('car', 75, 'by car'), ride('car', 20, 'by car')],
      },
    ],
  },
  {
    key: 'bandung',
    chip: 'Bandung',
    icon: 'mountain',
    prompt: 'Weekend di Bandung 20–21 Februari dari Jakarta buat berdua, naik mobil, budget 3 juta',
    title: 'Bandung tea hills',
    dates: '20 – 21 Feb, 2 people',
    photo: '/uploads/seed/bandung-highlands-weekend/rancabali-tea.webp',
    people: 2,
    budget: 3_000_000,
    costs: [
      cost('Stay', 'stay', 850_000),
      cost('Fuel and tolls', 'transport', 620_000),
      cost('Food', 'food', 520_000),
      cost('Tickets', 'activity', 290_000),
    ],
    days: [
      {
        weekday: 'Sat',
        date: '20',
        title: 'Crater and tea hills',
        object: 'mountain',
        stops: [
          stop('09:30', 'Kawah Putih crater lake', 'mountain', 170_000),
          stop('12:15', 'Nasi liwet lunch in Ciwidey', 'tumpeng', 160_000),
          stop('14:00', 'Rancabali tea plantation', 'tree', 50_000),
        ],
        rides: [ride('car', 25, 'by car'), ride('car', 20, 'by car')],
      },
      {
        weekday: 'Sun',
        date: '21',
        title: 'Coffee and Braga',
        object: 'cup',
        stops: [
          stop('09:00', 'Pour-over in Cihapit', 'cup', 100_000),
          stop('10:45', 'Gedung Sate', 'building', 20_000),
          stop('12:30', 'Batagor lunch off Braga', 'bowl', 90_000),
        ],
        rides: [ride('car', 8, 'by car'), ride('car', 12, 'by car')],
      },
    ],
  },
  {
    key: 'tokyo',
    chip: 'Tokyo',
    icon: 'train',
    prompt:
      '5 days in Tokyo from 5 April for 2 people, first visit, by train and on foot, max Rp 22 million',
    title: 'Tokyo, first visit',
    dates: '5 – 9 Apr, 2 people',
    photo: '/uploads/seed/tokyo-first-timers/sensoji-temple.webp',
    people: 2,
    budget: 22_000_000,
    costs: [
      cost('Flights', 'flight', 9_600_000),
      cost('Stay', 'stay', 5_200_000),
      cost('Trains', 'transport', 1_100_000),
      cost('Food and tickets', 'food', 3_600_000),
    ],
    days: [
      {
        weekday: 'Mon',
        date: '5',
        title: 'Shinjuku after landing',
        object: 'train',
        stops: [
          stop('15:00', 'Check in near Shinjuku station', 'bed', null),
          stop('16:00', 'Shinjuku Gyoen garden', 'tree', 110_000),
          stop('18:30', 'Yakitori in Omoide Yokocho', 'skewer', 640_000),
        ],
        rides: [ride('shoe', 12, 'on foot'), ride('shoe', 18, 'on foot')],
      },
      {
        weekday: 'Tue',
        date: '6',
        title: 'Old Tokyo, Asakusa',
        object: 'pagoda',
        stops: [
          stop('08:30', 'Senso-ji and Nakamise lane', 'pagoda', 0),
          stop('11:45', 'Tempura bowl in Asakusa', 'bowl', 420_000),
          stop('13:30', 'Tokyo National Museum', 'building', 220_000),
        ],
        rides: [ride('shoe', 6, 'on foot'), ride('train', 15, 'by train')],
      },
      {
        weekday: 'Wed',
        date: '7',
        title: 'Shrine to Shibuya',
        object: 'torii',
        stops: [
          stop('08:00', 'Meiji Jingu forest walk', 'torii', 0),
          stop('10:30', 'Drip coffee in Omotesando', 'cup', 190_000),
          stop('17:00', 'Shibuya Crossing', 'camera', 0),
        ],
        rides: [ride('shoe', 15, 'on foot'), ride('shoe', 20, 'on foot')],
      },
      {
        weekday: 'Thu',
        date: '8',
        title: 'Tsukiji and Ginza',
        object: 'bowl',
        stops: [
          stop('08:00', 'Breakfast at Tsukiji market', 'bowl', 480_000),
          stop('10:00', 'Hamarikyu Gardens teahouse', 'cup', 170_000),
          stop('13:00', 'Ginza stationery shops', 'bag', 0),
        ],
        rides: [ride('shoe', 12, 'on foot'), ride('train', 9, 'by train')],
      },
      {
        weekday: 'Fri',
        date: '9',
        title: 'Day out in Kamakura',
        object: 'beach',
        stops: [
          stop('08:20', 'Yokosuka line to Kamakura', 'train', 200_000),
          stop('10:00', 'Great Buddha and Hasedera', 'pagoda', 150_000),
          stop('12:30', 'Shirasu rice bowl', 'bowl', 340_000),
        ],
        rides: [ride('train', 8, 'by train'), ride('shoe', 14, 'on foot')],
      },
    ],
  },
  {
    key: 'labuan-bajo',
    chip: 'Labuan Bajo',
    icon: 'boat',
    prompt: 'Labuan Bajo 3 hari mulai 7 Mei dari Surabaya, 4 orang, maksimal 20 juta',
    title: 'Komodo islands by boat',
    dates: '7 – 9 May, 4 people',
    photo: '/uploads/seed/labuan-bajo-by-boat/padar-island.webp',
    people: 4,
    budget: 20_000_000,
    costs: [
      cost('Flights', 'flight', 7_400_000),
      cost('Stay', 'stay', 3_600_000),
      cost('Boat', 'transport', 3_900_000),
      cost('Food and tickets', 'food', 2_200_000),
    ],
    days: [
      {
        weekday: 'Fri',
        date: '7',
        title: 'Harbour evening',
        object: 'boat',
        stops: [
          stop('13:00', 'Check in near the harbour', 'bed', null),
          stop('16:45', 'Amelia Sea View sunset walk', 'beach', 40_000),
          stop('18:45', 'Seafood stalls, Kampung Ujung', 'skewer', 420_000),
        ],
        rides: [ride('car', 12, 'by car'), ride('car', 10, 'by car')],
      },
      {
        weekday: 'Sat',
        date: '8',
        title: 'Out to the islands',
        object: 'mountain',
        stops: [
          stop('05:30', 'Padar Island ridge hike', 'mountain', 600_000),
          stop('09:30', 'Komodo ranger trail', 'tree', 1_000_000),
          stop('13:00', 'Swim at Pink Beach', 'beach', 0),
        ],
        rides: [ride('boat', 50, 'by boat'), ride('boat', 20, 'by boat')],
      },
      {
        weekday: 'Sun',
        date: '9',
        title: 'Caves and coffee',
        object: 'cup',
        stops: [
          stop('08:30', 'Rangko Cave pool', 'camera', 200_000),
          stop('11:45', 'Flores coffee and lunch', 'cup', 320_000),
          stop('14:00', 'Batu Cermin cave walk', 'mountain', 200_000),
        ],
        rides: [ride('boat', 45, 'by boat and car'), ride('car', 15, 'by car')],
      },
    ],
  },
];

import {
  airportZone,
  fromInstant,
  MINUTE_MS,
  toInstant,
  type LatLng,
  type Offer,
  type StayOption,
} from '@snaptrip/shared';

const CITY_AIRPORTS: Record<string, string> = {
  jakarta: 'CGK',
  bali: 'DPS',
  ubud: 'DPS',
  denpasar: 'DPS',
  yogyakarta: 'YIA',
  jogja: 'YIA',
  surabaya: 'SUB',
  bandung: 'BDO',
  lombok: 'LOP',
  'labuan bajo': 'LBJ',
  malang: 'MLG',
  bromo: 'MLG',
  'lake toba': 'DTB',
  samosir: 'DTB',
  'raja ampat': 'SOQ',
  waisai: 'SOQ',
  istanbul: 'IST',
  semarang: 'SRG',
  solo: 'SOC',
  medan: 'KNO',
  makassar: 'UPG',
  singapore: 'SIN',
  'kuala lumpur': 'KUL',
  bangkok: 'BKK',
  tokyo: 'HND',
  kyoto: 'KIX',
  osaka: 'KIX',
  seoul: 'ICN',
  paris: 'CDG',
  london: 'LHR',
};

const GROUND_PAIRS = new Set([
  'bandung|jakarta',
  'bogor|jakarta',
  'jakarta|serang',
  'solo|yogyakarta',
  'semarang|yogyakarta',
  'malang|surabaya',
  'kyoto|osaka',
]);

export function airportForCity(city: string | null | undefined): string | null {
  if (!city) return null;
  const key = city.trim().toLowerCase();
  if (CITY_AIRPORTS[key]) return CITY_AIRPORTS[key]!;
  const found = Object.entries(CITY_AIRPORTS).find(([k]) => key.includes(k) || k.includes(key));
  return found ? found[1] : null;
}

export function isGroundOnlyPair(origin: string | null, destination: string | null): boolean {
  if (!origin || !destination) return false;
  const a = origin.trim().toLowerCase();
  const b = destination.trim().toLowerCase();
  if (a === b) return true;
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  return GROUND_PAIRS.has(key);
}

function estimateFlightDurationMin(from: string, to: string): number {
  const fromZone = airportZone(from) ?? 'Asia/Jakarta';
  const toZone = airportZone(to) ?? 'Asia/Makassar';
  if (from === 'CGK' && to === 'DPS') return 115;
  if (from === 'DPS' && to === 'CGK') return 110;
  if (from === 'SUB' && to === 'DPS') return 55;
  if (from === 'DPS' && to === 'SUB') return 55;
  if (from === 'CGK' && to === 'YIA') return 75;
  if (from === 'YIA' && to === 'CGK') return 75;
  if (from === 'CGK' && to === 'SIN') return 105;
  if (from === 'SIN' && to === 'CGK') return 105;
  if (fromZone === toZone) return 90;
  if (toZone === 'Asia/Tokyo' || fromZone === 'Asia/Tokyo') return 430;
  if (toZone === 'Asia/Seoul' || fromZone === 'Asia/Seoul') return 420;
  if (toZone === 'Europe/Paris' || fromZone === 'Europe/Paris') return 840;
  if (toZone === 'Europe/London' || fromZone === 'Europe/London') return 860;
  return 135;
}

function baseFarePerPerson(from: string, to: string): number {
  const mins = estimateFlightDurationMin(from, to);
  if (mins <= 80) return 1_250_000;
  if (mins <= 140) return 1_680_000;
  if (mins <= 240) return 2_600_000;
  if (mins <= 480) return 5_400_000;
  return 11_200_000;
}

function arriveLocal(
  departDate: string,
  departTime: string,
  fromIata: string,
  toIata: string,
  durationMin: number,
): { date: string; time: string } {
  const startZone = airportZone(fromIata) ?? 'Asia/Jakarta';
  const endZone = airportZone(toIata) ?? 'Asia/Makassar';
  const departMs = toInstant(departDate, departTime, startZone);
  return fromInstant(departMs + durationMin * MINUTE_MS, endZone);
}

const CARRIERS = [
  { name: 'Nusa Air', code: 'NA' },
  { name: 'Lintas', code: 'LT' },
  { name: 'Cakrawala', code: 'CK' },
  { name: 'Samudra Air', code: 'SA' },
  { name: 'Selat Wings', code: 'SW' },
] as const;

export function buildFlightOffers(input: {
  origin: string | null;
  destination: string | null;
  startDate: string;
  endDate: string;
  travelers: number;
  capturedAt: string;
  newOfferRef: () => string;
}): Offer[] {
  const from = airportForCity(input.origin) ?? 'CGK';
  const to = airportForCity(input.destination) ?? 'DPS';
  const outMin = estimateFlightDurationMin(from, to);
  const inMin = estimateFlightDurationMin(to, from);
  const perPerson = baseFarePerPerson(from, to);
  const hub = from === 'SUB' || to === 'SUB' ? 'CGK' : 'SUB';

  const templates = [
    {
      carrier: CARRIERS[0],
      num: 104,
      depOut: '07:50',
      depIn: '18:10',
      mult: 1.0,
      bags: 0,
      stop: false,
    },
    {
      carrier: CARRIERS[1],
      num: 218,
      depOut: '09:15',
      depIn: '19:30',
      mult: 1.08,
      bags: 1,
      stop: false,
    },
    {
      carrier: CARRIERS[2],
      num: 342,
      depOut: '06:30',
      depIn: '16:45',
      mult: 0.92,
      bags: 0,
      stop: true,
    },
    {
      carrier: CARRIERS[3],
      num: 512,
      depOut: '11:20',
      depIn: '20:15',
      mult: 1.15,
      bags: 1,
      stop: false,
    },
    {
      carrier: CARRIERS[4],
      num: 608,
      depOut: '13:40',
      depIn: '15:20',
      mult: 1.24,
      bags: 1,
      stop: false,
    },
  ];

  return templates.map((t) => {
    const outArr = arriveLocal(input.startDate, t.depOut, from, to, outMin);
    const inArr = arriveLocal(input.endDate, t.depIn, to, from, inMin);

    let outbound: Offer['outbound'];
    if (t.stop && hub !== from && hub !== to) {
      const leg1Min = Math.max(45, Math.round(outMin * 0.55));
      const leg2Min = Math.max(45, Math.round(outMin * 0.55));
      const leg1Arr = arriveLocal(input.startDate, t.depOut, from, hub, leg1Min);
      const hubZone = airportZone(hub) ?? 'Asia/Jakarta';
      const leg2Dep = fromInstant(
        toInstant(leg1Arr.date, leg1Arr.time, hubZone) + 65 * MINUTE_MS,
        hubZone,
      );
      const leg2Arr = arriveLocal(leg2Dep.date, leg2Dep.time, hub, to, leg2Min);
      outbound = [
        {
          from,
          to: hub,
          departDate: input.startDate,
          departTime: t.depOut,
          arriveDate: leg1Arr.date,
          arriveTime: leg1Arr.time,
          carrier: t.carrier.name,
          number: `${t.carrier.code}${t.num}`,
        },
        {
          from: hub,
          to,
          departDate: leg2Dep.date,
          departTime: leg2Dep.time,
          arriveDate: leg2Arr.date,
          arriveTime: leg2Arr.time,
          carrier: t.carrier.name,
          number: `${t.carrier.code}${t.num + 1}`,
        },
      ];
    } else {
      outbound = [
        {
          from,
          to,
          departDate: input.startDate,
          departTime: t.depOut,
          arriveDate: outArr.date,
          arriveTime: outArr.time,
          carrier: t.carrier.name,
          number: `${t.carrier.code}${t.num}`,
        },
      ];
    }

    const amountIdr = Math.round((perPerson * t.mult * input.travelers) / 10_000) * 10_000;
    return {
      offerRef: input.newOfferRef(),
      amountIdr,
      travelers: input.travelers,
      outbound,
      inbound: [
        {
          from: to,
          to: from,
          departDate: input.endDate,
          departTime: t.depIn,
          arriveDate: inArr.date,
          arriveTime: inArr.time,
          carrier: t.carrier.name,
          number: `${t.carrier.code}${t.num + 10}`,
        },
      ],
      checkedBags: t.bags,
      bookingUrl: `https://example.com/flights/${from.toLowerCase()}-${to.toLowerCase()}`,
      capturedAt: input.capturedAt,
      outdated: false,
    };
  });
}

type MockStay = Omit<StayOption, 'placeId'> & { at?: LatLng };

const STAY_OPTIONS_BY_CITY: Record<string, MockStay[]> = {
  bali: [
    {
      id: 'stay-bali-1',
      at: { lat: -8.5069, lng: 115.2625 },
      label: 'Guesthouse near Ubud centre',
      area: 'Central Ubud',
      summary: 'Quiet garden rooms within walking distance of cafes and the morning market.',
      nightlyMinIdr: 450_000,
      nightlyMaxIdr: 680_000,
    },
    {
      id: 'stay-bali-2',
      at: { lat: -8.5046, lng: 115.2497 },
      label: 'Boutique stay by the rice terraces',
      area: 'Penestanan, Ubud',
      summary: 'Small hillside property with terrace views and a calm pool.',
      nightlyMinIdr: 850_000,
      nightlyMaxIdr: 1_250_000,
    },
    {
      id: 'stay-bali-3',
      at: { lat: -8.6785, lng: 115.2631 },
      label: 'Beachside bungalows in Sanur',
      area: 'Sanur',
      summary: 'Easy boardwalk access, sunrise swims, and straightforward airport rides.',
      nightlyMinIdr: 700_000,
      nightlyMaxIdr: 1_100_000,
    },
    {
      id: 'stay-bali-4',
      at: { lat: -8.5247, lng: 115.2584 },
      label: 'Private courtyard villa',
      area: 'Nyuh Kuning, Ubud',
      summary: 'Two-bedroom villa on a leafy lane for a slower pace.',
      nightlyMinIdr: 1_500_000,
      nightlyMaxIdr: 2_300_000,
    },
  ],
  yogyakarta: [
    {
      id: 'stay-jogja-1',
      at: { lat: -7.8196, lng: 110.3705 },
      label: 'Homestay in Prawirotaman',
      area: 'Prawirotaman',
      summary: 'Simple courtyard rooms close to coffee shops and evening dining.',
      nightlyMinIdr: 280_000,
      nightlyMaxIdr: 420_000,
    },
    {
      id: 'stay-jogja-2',
      at: { lat: -7.8077, lng: 110.3642 },
      label: 'Heritage townhouse near Kraton',
      area: 'Kraton',
      summary: 'Restored Javanese house a short walk from the palace lanes.',
      nightlyMinIdr: 520_000,
      nightlyMaxIdr: 780_000,
    },
    {
      id: 'stay-jogja-3',
      at: { lat: -7.7897, lng: 110.3634 },
      label: 'Mid-range city hotel near Tugu',
      area: 'Tugu / Malioboro',
      summary: 'Convenient base for early temple departures and train arrivals.',
      nightlyMinIdr: 650_000,
      nightlyMaxIdr: 950_000,
    },
    {
      id: 'stay-jogja-4',
      at: { lat: -7.7362, lng: 110.3937 },
      label: 'Garden lodge in northern Sleman',
      area: 'Kaliurang Road',
      summary: 'Cooler evening air and quieter streets north of the centre.',
      nightlyMinIdr: 900_000,
      nightlyMaxIdr: 1_350_000,
    },
  ],
  singapore: [
    {
      id: 'stay-sg-1',
      at: { lat: 1.2843, lng: 103.8443 },
      label: 'Compact pod hotel near Chinatown MRT',
      area: 'Chinatown',
      summary: 'Clean, small rooms steps from hawker centres and two MRT lines.',
      nightlyMinIdr: 1_400_000,
      nightlyMaxIdr: 1_900_000,
    },
    {
      id: 'stay-sg-2',
      at: { lat: 1.3019, lng: 103.8592 },
      label: 'Shophouse hotel in Kampong Glam',
      area: 'Bugis / Kampong Glam',
      summary: 'Characterful rooms with easy walks to cafes and Bugis station.',
      nightlyMinIdr: 2_100_000,
      nightlyMaxIdr: 2_900_000,
    },
    {
      id: 'stay-sg-3',
      at: { lat: 1.2905, lng: 103.8465 },
      label: 'Mid-range stay near Clarke Quay',
      area: 'Singapore River',
      summary: 'Central riverside location with quick transit to Marina Bay.',
      nightlyMinIdr: 2_600_000,
      nightlyMaxIdr: 3_600_000,
    },
    {
      id: 'stay-sg-4',
      at: { lat: 1.2849, lng: 103.8327 },
      label: 'Quiet neighbourhood hotel in Tiong Bahru',
      area: 'Tiong Bahru',
      summary: 'Residential feel near bakeries and direct bus links downtown.',
      nightlyMinIdr: 2_300_000,
      nightlyMaxIdr: 3_200_000,
    },
  ],
  bandung: [
    {
      id: 'stay-bdg-1',
      at: { lat: -6.9172, lng: 107.6095 },
      label: 'Guesthouse near Braga Street',
      area: 'Sumur Bandung',
      summary: 'Walkable central rooms close to heritage cafes and markets.',
      nightlyMinIdr: 320_000,
      nightlyMaxIdr: 480_000,
    },
    {
      id: 'stay-bdg-2',
      at: { lat: -6.8657, lng: 107.618 },
      label: 'Hillside lodge in Dago Atas',
      area: 'Dago',
      summary: 'Cooler mornings with valley views and easy access to Lembang.',
      nightlyMinIdr: 650_000,
      nightlyMaxIdr: 980_000,
    },
    {
      id: 'stay-bdg-3',
      at: { lat: -6.8738, lng: 107.6045 },
      label: 'Boutique stay in Ciumbuleuit',
      area: 'Ciumbuleuit',
      summary: 'Leafy hillside streets and quiet rooms away from weekend traffic.',
      nightlyMinIdr: 780_000,
      nightlyMaxIdr: 1_150_000,
    },
    {
      id: 'stay-bdg-4',
      at: { lat: -6.8118, lng: 107.6176 },
      label: 'Family cabin near Lembang pines',
      area: 'Lembang',
      summary: 'Wooden cabins suited for groups heading out to morning trails.',
      nightlyMinIdr: 1_100_000,
      nightlyMaxIdr: 1_650_000,
    },
  ],
  tokyo: [
    {
      id: 'stay-tyo-1',
      at: { lat: 35.7119, lng: 139.7946 },
      label: 'Compact business hotel in Asakusa',
      area: 'Asakusa',
      summary: 'Efficient rooms near direct airport trains and early temple walks.',
      nightlyMinIdr: 1_300_000,
      nightlyMaxIdr: 1_900_000,
    },
    {
      id: 'stay-tyo-2',
      at: { lat: 35.7255, lng: 139.7672 },
      label: 'Neighbourhood inn in Yanaka',
      area: 'Yanaka / Ueno',
      summary: 'Calm residential lanes with easy Yamanote Line access.',
      nightlyMinIdr: 1_800_000,
      nightlyMaxIdr: 2_600_000,
    },
    {
      id: 'stay-tyo-3',
      at: { lat: 35.6595, lng: 139.7005 },
      label: 'Modern city stay in Shibuya',
      area: 'Shibuya',
      summary: 'Well-connected western Tokyo base for late dinners and trains.',
      nightlyMinIdr: 2_600_000,
      nightlyMaxIdr: 3_800_000,
    },
    {
      id: 'stay-tyo-4',
      at: { lat: 35.6803, lng: 139.799 },
      label: 'Riverside hotel near Kiyosumi',
      area: 'Koto City',
      summary: 'Spacious rooms by local coffee roasters and quiet canals.',
      nightlyMinIdr: 2_000_000,
      nightlyMaxIdr: 2_900_000,
    },
  ],
  seoul: [
    {
      id: 'stay-sel-1',
      at: { lat: 37.5744, lng: 126.985 },
      label: 'Guesthouse in Insadong',
      area: 'Jongno-gu',
      summary: 'Walkable base near palaces, hanok lanes, and Line 3 subway.',
      nightlyMinIdr: 1_100_000,
      nightlyMaxIdr: 1_600_000,
    },
    {
      id: 'stay-sel-2',
      at: { lat: 37.5826, lng: 126.983 },
      label: 'Traditional hanok stay in Bukchon',
      area: 'Bukchon',
      summary: 'Courtyard rooms with heated floors on a quiet hilltop alley.',
      nightlyMinIdr: 1_900_000,
      nightlyMaxIdr: 2_800_000,
    },
    {
      id: 'stay-sel-3',
      at: { lat: 37.566, lng: 126.991 },
      label: 'Mid-range hotel near Euljiro',
      area: 'Jung-gu',
      summary: 'Quick subway connections to markets, Namsan, and Seongsu.',
      nightlyMinIdr: 1_700_000,
      nightlyMaxIdr: 2_400_000,
    },
    {
      id: 'stay-sel-4',
      at: { lat: 37.5445, lng: 127.056 },
      label: 'Loft stay in Seongsu-dong',
      area: 'Seongdong-gu',
      summary: 'Bright rooms surrounded by bakeries and independent studios.',
      nightlyMinIdr: 2_200_000,
      nightlyMaxIdr: 3_100_000,
    },
  ],
};

const stayOf = (placeId: string) =>
  Object.values(STAY_OPTIONS_BY_CITY)
    .flat()
    .find((o) => `mock-${o.id}` === placeId);
/** Where each of them is, so a stay in Sanur is an hour from Ubud. */
export const stayAt = (placeId: string): LatLng | null => stayOf(placeId)?.at ?? null;
export const stayName = (placeId: string): string | null => stayOf(placeId)?.label ?? null;

/** Every kind of place gets an address of its own, so its rides can be checked. */
export const compareMockStays = (destination: string | null): StayOption[] =>
  stayOptions(destination).map(({ at: _, ...o }) => ({ ...o, placeId: `mock-${o.id}` }));

function stayOptions(destination: string | null): MockStay[] {
  const key = destination?.trim().toLowerCase() ?? 'bali';
  const found =
    STAY_OPTIONS_BY_CITY[key] ??
    Object.entries(STAY_OPTIONS_BY_CITY).find(([k]) => key.includes(k) || k.includes(key))?.[1];
  if (found) return found;
  const city = destination?.trim() || 'the city';
  return [
    {
      id: 'stay-gen-1',
      label: `Guesthouse near ${city} centre`,
      area: `Central ${city}`,
      summary: 'Simple, clean rooms close to main stops and local dining.',
      nightlyMinIdr: 500_000,
      nightlyMaxIdr: 800_000,
    },
    {
      id: 'stay-gen-2',
      label: `Mid-range hotel in ${city}`,
      area: `${city} downtown`,
      summary: 'Comfortable base with straightforward transport links.',
      nightlyMinIdr: 950_000,
      nightlyMaxIdr: 1_450_000,
    },
    {
      id: 'stay-gen-3',
      label: `Quiet neighbourhood inn in ${city}`,
      area: `Old quarter, ${city}`,
      summary: 'Calmer side streets within a short ride of key sights.',
      nightlyMinIdr: 1_200_000,
      nightlyMaxIdr: 1_800_000,
    },
    {
      id: 'stay-gen-4',
      label: `Boutique stay in ${city}`,
      area: `${city} hillside`,
      summary: 'Larger rooms and slower mornings away from busy roads.',
      nightlyMinIdr: 1_800_000,
      nightlyMaxIdr: 2_600_000,
    },
  ];
}

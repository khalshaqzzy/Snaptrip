import type { LatLng, LivePlace } from '@snaptrip/shared';
import { BLUEPRINTS } from './blueprints.js';
import { stayAt, stayName } from './travel.js';

// Hand-written approximations, not provider data.

export interface MockPlaceEntry {
  placeId: string;
  city: string;
  displayName: string;
  address: string;
  location: LatLng;
  openingPeriods: LivePlace['openingPeriods'];
}

const dailyHours = (
  openHour: number,
  closeHour: number,
): NonNullable<LivePlace['openingPeriods']> =>
  Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    open: openHour * 60,
    close: closeHour * 60,
  }));

export const CITY_CENTRES: Record<string, LatLng> = {
  bali: { lat: -8.5069, lng: 115.2625 },
  ubud: { lat: -8.5069, lng: 115.2625 },
  yogyakarta: { lat: -7.7956, lng: 110.3695 },
  singapore: { lat: 1.2897, lng: 103.8501 },
  bandung: { lat: -6.9175, lng: 107.6191 },
  jakarta: { lat: -6.2088, lng: 106.8456 },
  malang: { lat: -7.9666, lng: 112.6326 },
  lombok: { lat: -8.6529, lng: 116.3249 },
  'labuan bajo': { lat: -8.4964, lng: 119.8877 },
  'lake toba': { lat: 2.6845, lng: 98.8756 },
  samosir: { lat: 2.6845, lng: 98.8756 },
  'raja ampat': { lat: -0.4333, lng: 130.8167 },
  waisai: { lat: -0.4333, lng: 130.8167 },
  istanbul: { lat: 41.0082, lng: 28.9784 },
  tokyo: { lat: 35.6762, lng: 139.6503 },
  kyoto: { lat: 35.0116, lng: 135.7681 },
  seoul: { lat: 37.5665, lng: 126.978 },
  paris: { lat: 48.8566, lng: 2.3522 },
  bangkok: { lat: 13.7563, lng: 100.5018 },
  'kuala lumpur': { lat: 3.139, lng: 101.6869 },
  surabaya: { lat: -7.2575, lng: 112.7521 },
  london: { lat: 51.5074, lng: -0.1278 },
};

export const AIRPORT_LOCATIONS: Record<string, LatLng> = {
  CGK: { lat: -6.1256, lng: 106.6559 },
  HLP: { lat: -6.2666, lng: 106.891 },
  DPS: { lat: -8.7482, lng: 115.1672 },
  YIA: { lat: -7.9007, lng: 110.0544 },
  JOG: { lat: -7.7882, lng: 110.4318 },
  SUB: { lat: -7.3798, lng: 112.7868 },
  BDO: { lat: -6.9006, lng: 107.5763 },
  LOP: { lat: -8.7573, lng: 116.2767 },
  LBJ: { lat: -8.4867, lng: 119.889 },
  MLG: { lat: -7.9266, lng: 112.7145 },
  DTB: { lat: 2.2594, lng: 98.9952 },
  SOQ: { lat: -0.8919, lng: 131.2856 },
  IST: { lat: 41.2753, lng: 28.7519 },
  SIN: { lat: 1.3644, lng: 103.9915 },
  KUL: { lat: 2.7456, lng: 101.7099 },
  BKK: { lat: 13.69, lng: 100.7501 },
  HND: { lat: 35.5494, lng: 139.7798 },
  NRT: { lat: 35.772, lng: 140.3929 },
  KIX: { lat: 34.4347, lng: 135.244 },
  ICN: { lat: 37.4602, lng: 126.4407 },
  CDG: { lat: 49.0097, lng: 2.5479 },
  LHR: { lat: 51.47, lng: -0.4543 },
};

const SEED_PLACES: MockPlaceEntry[] = [
  // Bali
  {
    placeId: 'mock-bali-temples-and-coffee-ubud-market',
    city: 'Bali',
    displayName: 'Ubud Art Market & Saraswati Temple',
    address: 'Jl. Raya Ubud, Gianyar, Bali',
    location: { lat: -8.5067, lng: 115.2633 },
    openingPeriods: dailyHours(7, 19),
  },
  {
    placeId: 'mock-bali-temples-and-coffee-ubud-stay',
    city: 'Bali',
    displayName: 'Ubud Courtyard Guesthouse',
    address: 'Jl. Bisma, Ubud, Bali',
    location: { lat: -8.5046, lng: 115.2581 },
    openingPeriods: null,
  },
  {
    placeId: 'mock-bali-temples-and-coffee-ubud-coffee',
    city: 'Bali',
    displayName: 'Kintamani Roastery & Tasting Bar',
    address: 'Jl. Gootama, Ubud, Bali',
    location: { lat: -8.5091, lng: 115.2652 },
    openingPeriods: dailyHours(7, 18),
  },
  {
    placeId: 'mock-bali-temples-and-coffee-ubud-dinner',
    city: 'Bali',
    displayName: 'Taman Warung Ubud',
    address: 'Jl. Hanoman, Ubud, Bali',
    location: { lat: -8.5142, lng: 115.2641 },
    openingPeriods: dailyHours(11, 22),
  },
  {
    placeId: 'mock-bali-temples-and-coffee-tegallalang',
    city: 'Bali',
    displayName: 'Tegallalang Rice Terrace',
    address: 'Tegallalang, Gianyar, Bali',
    location: { lat: -8.4312, lng: 115.2793 },
    openingPeriods: dailyHours(7, 18),
  },
  {
    placeId: 'mock-bali-temples-and-coffee-tirta-empul',
    city: 'Bali',
    displayName: 'Tirta Empul Temple',
    address: 'Tampaksiring, Gianyar, Bali',
    location: { lat: -8.4156, lng: 115.3153 },
    openingPeriods: dailyHours(8, 18),
  },
  {
    placeId: 'mock-bali-temples-and-coffee-uluwatu',
    city: 'Bali',
    displayName: 'Uluwatu Temple',
    address: 'Pecatu, South Kuta, Bali',
    location: { lat: -8.8291, lng: 115.0849 },
    openingPeriods: dailyHours(7, 19),
  },
  {
    placeId: 'mock-bali-temples-and-coffee-sanur-beach',
    city: 'Bali',
    displayName: 'Sanur Beach Boardwalk',
    address: 'Sanur, Denpasar, Bali',
    location: { lat: -8.6937, lng: 115.2636 },
    openingPeriods: dailyHours(5, 22),
  },
  {
    placeId: 'mock-bali-temples-and-coffee-sanur-brunch',
    city: 'Bali',
    displayName: 'Sanur Harbour Coffee House',
    address: 'Jl. Danau Tamblingan, Sanur, Bali',
    location: { lat: -8.6982, lng: 115.2621 },
    openingPeriods: dailyHours(7, 17),
  },
  // Yogyakarta
  {
    placeId: 'mock-yogyakarta-heritage-weekend-kraton',
    city: 'Yogyakarta',
    displayName: 'Kraton Ngayogyakarta Hadiningrat',
    address: 'Panembahan, Kraton, Yogyakarta',
    location: { lat: -7.8053, lng: 110.3642 },
    openingPeriods: dailyHours(8, 14),
  },
  {
    placeId: 'mock-yogyakarta-heritage-weekend-taman-sari',
    city: 'Yogyakarta',
    displayName: 'Taman Sari Water Castle',
    address: 'Patehan, Kraton, Yogyakarta',
    location: { lat: -7.8101, lng: 110.3594 },
    openingPeriods: dailyHours(9, 15),
  },
  {
    placeId: 'mock-yogyakarta-heritage-weekend-gudeg-dinner',
    city: 'Yogyakarta',
    displayName: 'Wijilan Gudeg Lane',
    address: 'Jl. Wijilan, Kraton, Yogyakarta',
    location: { lat: -7.8045, lng: 110.3676 },
    openingPeriods: dailyHours(8, 22),
  },
  {
    placeId: 'mock-yogyakarta-heritage-weekend-prambanan',
    city: 'Yogyakarta',
    displayName: 'Prambanan Temple',
    address: 'Bokoharjo, Sleman, Yogyakarta',
    location: { lat: -7.752, lng: 110.4915 },
    openingPeriods: dailyHours(6, 17),
  },
  {
    placeId: 'mock-yogyakarta-heritage-weekend-prawirotaman-cafe',
    city: 'Yogyakarta',
    displayName: 'Prawirotaman Coffee Courtyard',
    address: 'Jl. Prawirotaman, Mergangsan, Yogyakarta',
    location: { lat: -7.8189, lng: 110.3712 },
    openingPeriods: dailyHours(7, 22),
  },
  // Singapore
  {
    placeId: 'mock-singapore-by-mrt-marina-walk',
    city: 'Singapore',
    displayName: 'Marina Bay Waterfront Promenade',
    address: 'Marina Bay, Singapore',
    location: { lat: 1.2834, lng: 103.8607 },
    openingPeriods: dailyHours(0, 24),
  },
  {
    placeId: 'mock-singapore-by-mrt-maxwell-hawker',
    city: 'Singapore',
    displayName: 'Maxwell Food Centre',
    address: '1 Kadayanallur St, Singapore',
    location: { lat: 1.2804, lng: 103.8448 },
    openingPeriods: dailyHours(8, 22),
  },
  {
    placeId: 'mock-singapore-by-mrt-gardens-bay',
    city: 'Singapore',
    displayName: 'Gardens by the Bay',
    address: '18 Marina Gardens Dr, Singapore',
    location: { lat: 1.2816, lng: 103.8636 },
    openingPeriods: dailyHours(9, 21),
  },
  {
    placeId: 'mock-singapore-by-mrt-tiong-bahru',
    city: 'Singapore',
    displayName: 'Tiong Bahru Neighbourhood',
    address: 'Eng Hoon St, Singapore',
    location: { lat: 1.2847, lng: 103.8323 },
    openingPeriods: dailyHours(7, 20),
  },
  {
    placeId: 'mock-singapore-by-mrt-kampong-glam',
    city: 'Singapore',
    displayName: 'Kampong Glam & Arab Street',
    address: 'Muscat St, Singapore',
    location: { lat: 1.3022, lng: 103.8591 },
    openingPeriods: dailyHours(9, 22),
  },
  {
    placeId: 'mock-singapore-by-mrt-river-evening',
    city: 'Singapore',
    displayName: 'Boat Quay & Singapore River',
    address: 'Boat Quay, Singapore',
    location: { lat: 1.2869, lng: 103.8492 },
    openingPeriods: dailyHours(0, 24),
  },
  {
    placeId: 'mock-singapore-by-mrt-national-gallery',
    city: 'Singapore',
    displayName: 'National Gallery Singapore',
    address: '1 St Andrew’s Rd, Singapore',
    location: { lat: 1.2903, lng: 103.8515 },
    openingPeriods: dailyHours(10, 19),
  },
  {
    placeId: 'mock-singapore-by-mrt-katong-lunch',
    city: 'Singapore',
    displayName: 'Joo Chiat & Katong Shophouses',
    address: 'East Coast Rd, Singapore',
    location: { lat: 1.3055, lng: 103.9041 },
    openingPeriods: dailyHours(8, 21),
  },
  // Bandung
  {
    placeId: 'mock-bandung-highlands-escape-braga-walk',
    city: 'Bandung',
    displayName: 'Braga Heritage Street',
    address: 'Jl. Braga, Sumur Bandung',
    location: { lat: -6.9178, lng: 107.6094 },
    openingPeriods: dailyHours(8, 22),
  },
  {
    placeId: 'mock-bandung-highlands-escape-dago-coffee',
    city: 'Bandung',
    displayName: 'Dago Atas Roastery',
    address: 'Jl. Ir. H. Juanda, Dago, Bandung',
    location: { lat: -6.8712, lng: 107.6213 },
    openingPeriods: dailyHours(8, 21),
  },
  {
    placeId: 'mock-bandung-highlands-escape-lembang-pine',
    city: 'Bandung',
    displayName: 'Cikole Pine Forest Trail',
    address: 'Lembang, West Bandung',
    location: { lat: -6.7834, lng: 107.6489 },
    openingPeriods: dailyHours(7, 17),
  },
  {
    placeId: 'mock-bandung-highlands-escape-ciumbuleuit-tea',
    city: 'Bandung',
    displayName: 'Ciumbuleuit Valley Tea House',
    address: 'Ciumbuleuit, Bandung',
    location: { lat: -6.8639, lng: 107.6054 },
    openingPeriods: dailyHours(9, 20),
  },
  // Tokyo
  {
    placeId: 'mock-tokyo-neighbourhood-walk-asakusa-shrine',
    city: 'Tokyo',
    displayName: 'Senso-ji & Asakusa Lanes',
    address: 'Asakusa, Taito City, Tokyo',
    location: { lat: 35.7148, lng: 139.7967 },
    openingPeriods: dailyHours(6, 17),
  },
  {
    placeId: 'mock-tokyo-neighbourhood-walk-yanaka-lunch',
    city: 'Tokyo',
    displayName: 'Yanaka Ginza Shopping Street',
    address: 'Yanaka, Taito City, Tokyo',
    location: { lat: 35.7277, lng: 139.7658 },
    openingPeriods: dailyHours(10, 19),
  },
  {
    placeId: 'mock-tokyo-neighbourhood-walk-meiji-park',
    city: 'Tokyo',
    displayName: 'Meiji Jingu Forest Shrine',
    address: 'Yoyogikamizonocho, Shibuya, Tokyo',
    location: { lat: 35.6764, lng: 139.6993 },
    openingPeriods: dailyHours(6, 18),
  },
  {
    placeId: 'mock-tokyo-neighbourhood-walk-shimokitazawa',
    city: 'Tokyo',
    displayName: 'Shimokitazawa Backstreets',
    address: 'Kitazawa, Setagaya, Tokyo',
    location: { lat: 35.6616, lng: 139.6682 },
    openingPeriods: dailyHours(11, 21),
  },
  {
    placeId: 'mock-tokyo-neighbourhood-walk-tsukiji-morning',
    city: 'Tokyo',
    displayName: 'Tsukiji Outer Market',
    address: 'Tsukiji, Chuo City, Tokyo',
    location: { lat: 35.6655, lng: 139.7707 },
    openingPeriods: dailyHours(6, 14),
  },
  {
    placeId: 'mock-tokyo-neighbourhood-walk-kiyosumi-garden',
    city: 'Tokyo',
    displayName: 'Kiyosumi Gardens',
    address: 'Kiyosumi, Koto City, Tokyo',
    location: { lat: 35.6806, lng: 139.7977 },
    openingPeriods: dailyHours(9, 17),
  },
  // Seoul
  {
    placeId: 'mock-seoul-subway-and-markets-gyeongbokgung',
    city: 'Seoul',
    displayName: 'Gyeongbokgung Palace',
    address: 'Jongno-gu, Seoul',
    location: { lat: 37.5796, lng: 126.977 },
    openingPeriods: dailyHours(9, 18),
  },
  {
    placeId: 'mock-seoul-subway-and-markets-gwangjang',
    city: 'Seoul',
    displayName: 'Gwangjang Market',
    address: 'Changgyeonggung-ro, Jongno-gu, Seoul',
    location: { lat: 37.5701, lng: 126.9997 },
    openingPeriods: dailyHours(9, 22),
  },
  {
    placeId: 'mock-seoul-subway-and-markets-bukchon',
    city: 'Seoul',
    displayName: 'Bukchon Hanok Village',
    address: 'Gyedong-gil, Jongno-gu, Seoul',
    location: { lat: 37.5826, lng: 126.983 },
    openingPeriods: dailyHours(9, 18),
  },
  {
    placeId: 'mock-seoul-subway-and-markets-seongsu-cafe',
    city: 'Seoul',
    displayName: 'Seongsu-dong Cafe Street',
    address: 'Seongdong-gu, Seoul',
    location: { lat: 37.5446, lng: 127.056 },
    openingPeriods: dailyHours(10, 21),
  },
  {
    placeId: 'mock-seoul-subway-and-markets-namsan-trail',
    city: 'Seoul',
    displayName: 'Namsan Park Trail',
    address: 'Yongsan-gu, Seoul',
    location: { lat: 37.5512, lng: 126.9882 },
    openingPeriods: dailyHours(6, 22),
  },
  {
    placeId: 'mock-seoul-subway-and-markets-ikseondong',
    city: 'Seoul',
    displayName: 'Ikseon-dong Hanok Lanes',
    address: 'Ikseon-dong, Jongno-gu, Seoul',
    location: { lat: 37.5743, lng: 126.9896 },
    openingPeriods: dailyHours(10, 22),
  },
];

function hashNumber(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function cityCentre(city: string | null | undefined): LatLng | null {
  if (!city) return null;
  const key = city.trim().toLowerCase();
  if (CITY_CENTRES[key]) return CITY_CENTRES[key]!;
  const partial = Object.entries(CITY_CENTRES).find(([k]) => key.includes(k) || k.includes(key));
  return partial ? partial[1] : null;
}

export function offsetNear(centre: LatLng, seed: string): LatLng {
  const h = hashNumber(seed);
  const dLat = ((h % 100) / 100 - 0.5) * 0.04;
  const dLng = ((Math.floor(h / 100) % 100) / 100 - 0.5) * 0.04;
  return {
    lat: Number((centre.lat + dLat).toFixed(4)),
    lng: Number((centre.lng + dLng).toFixed(4)),
  };
}

function buildPlaceCatalog(): Map<string, MockPlaceEntry> {
  const map = new Map<string, MockPlaceEntry>();
  for (const entry of SEED_PLACES) {
    map.set(entry.placeId, entry);
  }
  // Ensure every stop in any loaded blueprint (including newly added JSON files) has an entry.
  for (const bp of BLUEPRINTS) {
    const city = bp.destinations[0] ?? 'Bali';
    const centre = cityCentre(city) ?? CITY_CENTRES.bali!;
    for (const day of bp.days) {
      for (const stop of day.stops) {
        const placeId = `mock-${bp.slug}-${stop.key}`;
        if (!map.has(placeId)) {
          map.set(placeId, {
            placeId,
            city,
            displayName: stop.label,
            address: `${city} area`,
            location: offsetNear(centre, placeId),
            openingPeriods: dailyHours(8, 20),
          });
        }
      }
    }
  }
  return map;
}

const CATALOG = buildPlaceCatalog();

export function blueprintPlaceId(slug: string, key: string): string {
  return `mock-${slug}-${key}`;
}

/** "mock-bali-monkey-forest" is "Monkey forest". */
function readable(placeId: string, city: string | null): string {
  const town = city?.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const key = placeId.replace(/^mock-/, '').replace(town ? new RegExp(`^${town}-`) : /^$/, '');
  return key.charAt(0).toUpperCase() + key.slice(1).replace(/-/g, ' ');
}

export function resolveLivePlace(placeId: string, city: string | null): LivePlace | null {
  const known = CATALOG.get(placeId);
  if (known) {
    return {
      displayName: known.displayName,
      location: known.location,
      openingPeriods: known.openingPeriods,
      rating: null,
      attribution: 'Google Maps',
    };
  }
  if (placeId.startsWith('unknown')) return null;
  const centre = cityCentre(city);
  if (!centre) return null;
  return {
    displayName: stayName(placeId) ?? readable(placeId, city),
    location: stayAt(placeId) ?? offsetNear(centre, placeId),
    openingPeriods: stayAt(placeId) ? null : dailyHours(8, 21),
    rating: null,
    attribution: 'Google Maps',
  };
}

export function lookupMockPlaces(
  query: string,
  destination: string | null,
): {
  placeId: string;
  displayName: string;
  address: string | null;
  location: LatLng;
  attribution: string;
}[] {
  const needle = query.trim().toLowerCase();
  const destLower = destination?.trim().toLowerCase() ?? null;
  const all = [...CATALOG.values()];
  const matches = (entry: MockPlaceEntry) =>
    entry.displayName.toLowerCase().includes(needle) ||
    entry.address.toLowerCase().includes(needle) ||
    entry.city.toLowerCase().includes(needle) ||
    entry.placeId.toLowerCase().includes(needle);

  const inCity = destLower
    ? all.filter((e) => e.city.toLowerCase() === destLower && matches(e))
    : [];
  const other = all.filter((e) => (!destLower || e.city.toLowerCase() !== destLower) && matches(e));
  const combined = [...inCity, ...other].slice(0, 6);

  if (combined.length > 0) {
    return combined.map((e) => ({
      placeId: e.placeId,
      displayName: e.displayName,
      address: e.address,
      location: e.location,
      attribution: 'Google Maps',
    }));
  }

  const centre = cityCentre(destination) ?? CITY_CENTRES.bali!;
  const slug = needle.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'spot';
  const title = query
    .trim()
    .split(/\s+/)
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(' ');
  const placeId = `mock-custom-${slug}`;
  return [
    {
      placeId,
      displayName: title,
      address: destination ? `Central ${destination}` : 'City centre',
      location: offsetNear(centre, placeId),
      attribution: 'Google Maps',
    },
  ];
}

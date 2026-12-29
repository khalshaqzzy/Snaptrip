import type { LatLng } from './common.js';
import type { KnownRegion } from './transport.js';
import type { TripDocument } from './trip.js';

// Public facts about cities and airports, written by hand. Nothing here comes from a provider.

interface Airport {
  zone: string;
  at: LatLng;
}
const airport = (zone: string, lat: number, lng: number): Airport => ({ zone, at: { lat, lng } });

/** Airports whose local time and position are known. Any other one has to be asked about. */
const AIRPORTS: Readonly<Record<string, Airport>> = {
  // Indonesia, west
  CGK: airport('Asia/Jakarta', -6.1256, 106.6559),
  HLP: airport('Asia/Jakarta', -6.2666, 106.891),
  BDO: airport('Asia/Jakarta', -6.9006, 107.5763),
  KJT: airport('Asia/Jakarta', -6.6489, 108.1669),
  SRG: airport('Asia/Jakarta', -6.9714, 110.3742),
  SOC: airport('Asia/Jakarta', -7.5161, 110.7569),
  YIA: airport('Asia/Jakarta', -7.9007, 110.0544),
  JOG: airport('Asia/Jakarta', -7.7882, 110.4318),
  SUB: airport('Asia/Jakarta', -7.3798, 112.7868),
  MLG: airport('Asia/Jakarta', -7.9266, 112.7145),
  BWX: airport('Asia/Jakarta', -8.3102, 114.3401),
  KNO: airport('Asia/Jakarta', 3.6422, 98.8853),
  DTB: airport('Asia/Jakarta', 2.2594, 98.9952),
  PDG: airport('Asia/Jakarta', -0.7869, 100.2809),
  PKU: airport('Asia/Jakarta', 0.4608, 101.4445),
  PLM: airport('Asia/Jakarta', -2.8983, 104.6999),
  TKG: airport('Asia/Jakarta', -5.2406, 105.1757),
  BTH: airport('Asia/Jakarta', 1.121, 104.1187),
  TNJ: airport('Asia/Jakarta', 0.9227, 104.5324),
  TJQ: airport('Asia/Jakarta', -2.7457, 107.7549),
  PGK: airport('Asia/Jakarta', -2.1622, 106.1391),
  BTJ: airport('Asia/Jakarta', 5.5235, 95.4204),
  PNK: airport('Asia/Pontianak', -0.1507, 109.4039),
  // Indonesia, centre
  DPS: airport('Asia/Makassar', -8.7482, 115.1672),
  LOP: airport('Asia/Makassar', -8.7573, 116.2767),
  LBJ: airport('Asia/Makassar', -8.4867, 119.889),
  KOE: airport('Asia/Makassar', -10.1716, 123.6711),
  TMC: airport('Asia/Makassar', -9.4097, 119.2444),
  UPG: airport('Asia/Makassar', -5.0616, 119.5541),
  MDC: airport('Asia/Makassar', 1.5493, 124.9259),
  BPN: airport('Asia/Makassar', -1.2683, 116.8944),
  BDJ: airport('Asia/Makassar', -3.4424, 114.7625),
  // Indonesia, east
  SOQ: airport('Asia/Jayapura', -0.8919, 131.2856),
  AMQ: airport('Asia/Jayapura', -3.7103, 128.0891),
  DJJ: airport('Asia/Jayapura', -2.5769, 140.5164),
  RJM: airport('Asia/Jayapura', -0.4231, 130.7731),
  // Asia
  SIN: airport('Asia/Singapore', 1.3644, 103.9915),
  KUL: airport('Asia/Kuala_Lumpur', 2.7456, 101.7099),
  PEN: airport('Asia/Kuala_Lumpur', 5.2971, 100.2769),
  BKK: airport('Asia/Bangkok', 13.69, 100.7501),
  DMK: airport('Asia/Bangkok', 13.9126, 100.6068),
  HKT: airport('Asia/Bangkok', 8.1132, 98.3169),
  CNX: airport('Asia/Bangkok', 18.7668, 98.9626),
  SGN: airport('Asia/Ho_Chi_Minh', 10.8188, 106.6519),
  HAN: airport('Asia/Ho_Chi_Minh', 21.2212, 105.8072),
  DAD: airport('Asia/Ho_Chi_Minh', 16.0439, 108.1994),
  MNL: airport('Asia/Manila', 14.5086, 121.0194),
  CEB: airport('Asia/Manila', 10.3075, 123.9794),
  HKG: airport('Asia/Hong_Kong', 22.308, 113.9185),
  TPE: airport('Asia/Taipei', 25.0797, 121.2342),
  PVG: airport('Asia/Shanghai', 31.1443, 121.8083),
  PEK: airport('Asia/Shanghai', 40.0799, 116.6031),
  HND: airport('Asia/Tokyo', 35.5494, 139.7798),
  NRT: airport('Asia/Tokyo', 35.772, 140.3929),
  KIX: airport('Asia/Tokyo', 34.4347, 135.244),
  ITM: airport('Asia/Tokyo', 34.7855, 135.4382),
  CTS: airport('Asia/Tokyo', 42.7752, 141.6923),
  FUK: airport('Asia/Tokyo', 33.5859, 130.4507),
  ICN: airport('Asia/Seoul', 37.4602, 126.4407),
  GMP: airport('Asia/Seoul', 37.5583, 126.7906),
  PUS: airport('Asia/Seoul', 35.1795, 128.9382),
  CJU: airport('Asia/Seoul', 33.5113, 126.493),
  DEL: airport('Asia/Kolkata', 28.5562, 77.1),
  BOM: airport('Asia/Kolkata', 19.0896, 72.8656),
  // Middle East
  DXB: airport('Asia/Dubai', 25.2532, 55.3657),
  AUH: airport('Asia/Dubai', 24.433, 54.6511),
  DOH: airport('Asia/Qatar', 25.2731, 51.6081),
  JED: airport('Asia/Riyadh', 21.6796, 39.1565),
  MED: airport('Asia/Riyadh', 24.5534, 39.7051),
  IST: airport('Europe/Istanbul', 41.2753, 28.7519),
  SAW: airport('Europe/Istanbul', 40.8986, 29.3092),
  // Europe
  CDG: airport('Europe/Paris', 49.0097, 2.5479),
  ORY: airport('Europe/Paris', 48.7262, 2.3652),
  LHR: airport('Europe/London', 51.47, -0.4543),
  LGW: airport('Europe/London', 51.1537, -0.1821),
  AMS: airport('Europe/Amsterdam', 52.3105, 4.7683),
  FRA: airport('Europe/Berlin', 50.0379, 8.5622),
  MUC: airport('Europe/Berlin', 48.3537, 11.775),
  BER: airport('Europe/Berlin', 52.3667, 13.5033),
  ZRH: airport('Europe/Zurich', 47.4582, 8.5555),
  GVA: airport('Europe/Zurich', 46.2381, 6.1089),
  FCO: airport('Europe/Rome', 41.8003, 12.2389),
  MXP: airport('Europe/Rome', 45.6306, 8.7281),
  VCE: airport('Europe/Rome', 45.5053, 12.3519),
  BCN: airport('Europe/Madrid', 41.2974, 2.0833),
  MAD: airport('Europe/Madrid', 40.4983, -3.5676),
  VIE: airport('Europe/Vienna', 48.1103, 16.5697),
  // Oceania and North America
  SYD: airport('Australia/Sydney', -33.9399, 151.1753),
  MEL: airport('Australia/Melbourne', -37.669, 144.841),
  PER: airport('Australia/Perth', -31.9385, 115.9672),
  AKL: airport('Pacific/Auckland', -37.0082, 174.785),
  JFK: airport('America/New_York', 40.6413, -73.7781),
  SFO: airport('America/Los_Angeles', 37.6213, -122.379),
  LAX: airport('America/Los_Angeles', 33.9416, -118.4085),
};

/** null for an airport outside the table; callers must then ask instead of guessing. */
export const airportZone = (iata: string): string | null => AIRPORTS[iata]?.zone ?? null;
export const airportLocation = (iata: string): LatLng | null => AIRPORTS[iata]?.at ?? null;

const CITY_AIRPORTS: Readonly<Record<string, string>> = {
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
  semarang: 'SRG',
  solo: 'SOC',
  medan: 'KNO',
  makassar: 'UPG',
  manado: 'MDC',
  bunaken: 'MDC',
  belitung: 'TJQ',
  batam: 'BTH',
  bintan: 'TNJ',
  balikpapan: 'BPN',
  banjarmasin: 'BDJ',
  pontianak: 'PNK',
  padang: 'PDG',
  palembang: 'PLM',
  pekanbaru: 'PKU',
  'banda aceh': 'BTJ',
  kupang: 'KOE',
  sumba: 'TMC',
  ambon: 'AMQ',
  jayapura: 'DJJ',
  banyuwangi: 'BWX',
  singapore: 'SIN',
  'kuala lumpur': 'KUL',
  penang: 'PEN',
  bangkok: 'BKK',
  phuket: 'HKT',
  'chiang mai': 'CNX',
  hanoi: 'HAN',
  'ho chi minh city': 'SGN',
  'da nang': 'DAD',
  manila: 'MNL',
  cebu: 'CEB',
  'hong kong': 'HKG',
  taipei: 'TPE',
  shanghai: 'PVG',
  beijing: 'PEK',
  tokyo: 'HND',
  kyoto: 'KIX',
  osaka: 'KIX',
  sapporo: 'CTS',
  fukuoka: 'FUK',
  seoul: 'ICN',
  busan: 'PUS',
  jeju: 'CJU',
  delhi: 'DEL',
  mumbai: 'BOM',
  dubai: 'DXB',
  doha: 'DOH',
  jeddah: 'JED',
  istanbul: 'IST',
  paris: 'CDG',
  london: 'LHR',
  amsterdam: 'AMS',
  frankfurt: 'FRA',
  munich: 'MUC',
  berlin: 'BER',
  zurich: 'ZRH',
  lucerne: 'ZRH',
  interlaken: 'ZRH',
  geneva: 'GVA',
  rome: 'FCO',
  milan: 'MXP',
  venice: 'VCE',
  barcelona: 'BCN',
  madrid: 'MAD',
  vienna: 'VIE',
  sydney: 'SYD',
  melbourne: 'MEL',
  perth: 'PER',
  auckland: 'AKL',
  'new york': 'JFK',
  'san francisco': 'SFO',
  'los angeles': 'LAX',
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

/** Whole words only, so Balikpapan is not taken for Bali. */
const holds = (text: string, words: string) => ` ${text} `.includes(` ${words} `);
const plainName = (city: string) =>
  city
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, ' ')
    .trim();

/** The airport travelers use for a city, or for a longer name that has the city in it. */
export function airportForCity(city: string | null | undefined): string | null {
  const key = city ? plainName(city) : '';
  if (!key) return null;
  return (
    CITY_AIRPORTS[key] ??
    Object.entries(CITY_AIRPORTS).find(([k]) => holds(key, k) || holds(k, key))?.[1] ??
    null
  );
}

/** Local time at a city, as far as its airport is known. */
export function zoneForCity(city: string | null | undefined): string | null {
  const iata = airportForCity(city);
  return iata && airportZone(iata);
}

/** Two cities that nobody flies between. */
export function isGroundOnlyPair(origin: string | null, destination: string | null): boolean {
  if (!origin || !destination) return false;
  const a = origin.trim().toLowerCase();
  const b = destination.trim().toLowerCase();
  return a === b || GROUND_PAIRS.has(a < b ? `${a}|${b}` : `${b}|${a}`);
}

/**
 * Whether a trip needs a flight that is not in it, so that what is left of the budget is not all there
 * is to spend. A train or a drive on the first day is another way there.
 */
export function lacksFlight(doc: TripDocument): boolean {
  const [from, to] = [doc.brief.origin.value, doc.brief.destinations.value[0] ?? null];
  const airports = [airportForCity(from), airportForCity(to)];
  if (!airports[0] || !airports[1] || airports[0] === airports[1]) return false;
  if (isGroundOnlyPair(from, to)) return false;
  const first = doc.days[0]?.id;
  return !Object.values(doc.items).some(
    (i) => i.type === 'flight' || (i.type === 'transfer' && i.dayId === first && first),
  );
}

const INDONESIA = /^Asia\/(Jakarta|Pontianak|Makassar|Jayapura)$/;
export const isIndonesianZone = (zone: string): boolean => INDONESIA.test(zone);

const REGION_CITIES: [KnownRegion, string[]][] = [
  ['singapore', ['singapore']],
  ['japan', ['tokyo', 'kyoto', 'osaka', 'sapporo', 'fukuoka', 'nara', 'hiroshima']],
  ['south_korea', ['seoul', 'busan', 'jeju', 'incheon']],
  ['france', ['paris', 'lyon', 'nice', 'marseille']],
];
/** Where the travel modes were checked. null is a place nobody checked, not one without rides. */
export function regionForCity(city: string | null | undefined): KnownRegion | null {
  const key = city ? plainName(city) : '';
  if (!key) return null;
  const abroad = REGION_CITIES.find(([, cities]) => cities.some((c) => holds(key, c)));
  if (abroad) return abroad[0];
  const zone = zoneForCity(city);
  return (zone && isIndonesianZone(zone)) || holds(key, 'bogor') ? 'indonesia' : null;
}

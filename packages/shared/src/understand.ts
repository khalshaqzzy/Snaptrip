import { MAX_SETUP_DAYS as MAX_DAYS } from './social.js';
import { addDays, daysBetween } from './time.js';
import type { DateRange, Travelers } from './trip.js';

// Reads the plain facts of a message without a model, in English and Indonesian. It fills in the
// form for a new trip, and it stands in for the model in the mock.

export interface ParsedPrompt {
  destination: string | null;
  /** Further places in the same sentence. */
  others: string[];
  origin: string | null;
  days: number | null;
  /** How many days were asked for, when that is more than a trip can have. `days` is the most. */
  tooLong: number | null;
  dates: DateRange | null;
  /** Where to start when the message names a month or a weekend, but no day. */
  around: string | null;
  travelers: number | null;
  /** The same people by age, when the message names children or infants. */
  party: Travelers | null;
  /** For everyone together, also when it was said per person. */
  budgetIdr: number | null;
  /** The amount for one person, when it was said that way. */
  budgetEachIdr: number | null;
}

/** Numbers as words, up to the longest trip. */
export const NUMBER_WORDS: Readonly<Record<string, number>> = {
  ...{ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 },
  ...{ ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14 },
  ...{ satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8 },
  ...{ sembilan: 9, sepuluh: 10, sebelas: 11 },
};
const LENGTH = `(\\d{1,2}|an?|se|${Object.keys(NUMBER_WORDS).join('|')})`;
const lengthOf = (said: string) =>
  /^(?:an?|se)$/i.test(said) ? 1 : (NUMBER_WORDS[said.toLowerCase()] ?? Number(said));

/**
 * The city of Solo, by where the word stands: "Bali solo" and "a solo trip" are about one traveler.
 * In English only the capital tells "Yogyakarta and Solo" from "relaxed and solo".
 */
const SOLO_CITY = new RegExp(
  [
    '(?<=\\b(?:[Kk]e|[Dd]i|[Dd]ari|[Ff]rom|[Tt]o|[Ii]n|[Vv]isit|dan|terus|lalu|kemudian)\\s+)[Ss]olo\\b(?!\\s+(?:trip|travel|backpack|adventure))',
    '(?<=\\b(?:and|then)\\s+)Solo\\b(?!\\s+(?:trip|travel))',
    '\\b[Ss]olo(?=\\s+(?:dan|terus|lalu|kemudian)\\s)',
    '\\b[Ss]urakarta\\b',
  ].join('|'),
);

const DESTINATION_ALIASES: [RegExp, string][] = [
  [SOLO_CITY, 'Solo'],
  [/\b(bali|ubud|seminyak|canggu|sanur|uluwatu)\b/i, 'Bali'],
  [/\b(yogyakarta|jogja|yogya|jogjakarta)\b/i, 'Yogyakarta'],
  [/\b(singapore|singapura|sgp)\b/i, 'Singapore'],
  [/\b(bandung|bdg|lembang)\b/i, 'Bandung'],
  [/\b(lombok|gili)\b/i, 'Lombok'],
  [/\b(labuan bajo|komodo)\b/i, 'Labuan Bajo'],
  [/\b(malang|bromo|tumpak sewu)\b/i, 'Malang'],
  [/\b(lake toba|danau toba|toba|samosir)\b/i, 'Lake Toba'],
  [/\b(raja ampat|waisai)\b/i, 'Raja Ampat'],
  [/\b(istanbul)\b/i, 'Istanbul'],
  [/\b(tokyo|shibuya|asakusa)\b/i, 'Tokyo'],
  [/\b(kyoto)\b/i, 'Kyoto'],
  [/\b(seoul)\b/i, 'Seoul'],
  [/\b(paris)\b/i, 'Paris'],
  [/\b(bangkok)\b/i, 'Bangkok'],
  [/\b(kuala lumpur)\b/i, 'Kuala Lumpur'],
  [/\b(jakarta|jkt)\b/i, 'Jakarta'],
  [/\b(surabaya|sby)\b/i, 'Surabaya'],
  [/\b(london)\b/i, 'London'],
  [/\b(busan)\b/i, 'Busan'],
  [/\b(osaka)\b/i, 'Osaka'],
];

/** Places that can be planned well, with where they are, for suggestions while typing. */
export const KNOWN_PLACES: readonly { name: string; country: string }[] = [
  ...(
    [
      'Bali',
      'Yogyakarta',
      'Solo',
      'Bandung',
      'Lombok',
      'Labuan Bajo',
      'Malang',
      'Lake Toba',
      'Raja Ampat',
      'Jakarta',
      'Surabaya',
    ] as const
  ).map((name) => ({ name, country: 'Indonesia' })),
  { name: 'Singapore', country: 'Singapore' },
  { name: 'Kuala Lumpur', country: 'Malaysia' },
  { name: 'Bangkok', country: 'Thailand' },
  { name: 'Tokyo', country: 'Japan' },
  { name: 'Kyoto', country: 'Japan' },
  { name: 'Osaka', country: 'Japan' },
  { name: 'Seoul', country: 'South Korea' },
  { name: 'Busan', country: 'South Korea' },
  { name: 'Istanbul', country: 'Türkiye' },
  { name: 'Paris', country: 'France' },
  { name: 'London', country: 'England' },
];

/** A place written as its name is, however it was typed. Other capitals are the traveler's own. */
export function placeName(text: string): string {
  const place = text.trim();
  const known = KNOWN_PLACES.find((p) => p.name.toLowerCase() === place.toLowerCase());
  if (known) return known.name;
  return place === place.toLowerCase()
    ? place.replace(
        /(^|[\s-])(\p{L})/gu,
        (_, gap: string, letter: string) => gap + letter.toUpperCase(),
      )
    : place;
}

/** Countries, and the places in them that can be planned. */
const COUNTRIES: [RegExp, string, string[]][] = [
  [/\b(japan|jepang)\b/i, 'Japan', ['Tokyo', 'Kyoto', 'Osaka']],
  [/\b(south korea|korea|korea selatan)\b/i, 'South Korea', ['Seoul', 'Busan']],
  [/\b(malaysia)\b/i, 'Malaysia', ['Kuala Lumpur']],
  [/\b(thailand)\b/i, 'Thailand', ['Bangkok']],
  [/\b(turkey|türkiye|turkiye|turki)\b/i, 'Türkiye', ['Istanbul']],
  [/\b(france|prancis)\b/i, 'France', ['Paris']],
  [/\b(england|united kingdom|uk|inggris)\b/i, 'England', ['London']],
  [/\b(indonesia)\b/i, 'Indonesia', ['Bali', 'Yogyakarta', 'Lombok', 'Bandung']],
  [/\b(viet ?nam)\b/i, 'Vietnam', ['Hanoi', 'Ho Chi Minh City', 'Da Nang']],
  [/\b(philippines|filipina)\b/i, 'the Philippines', ['Manila', 'Cebu', 'Palawan']],
  [/\b(china|cina|tiongkok)\b/i, 'China', ['Beijing', 'Shanghai', 'Chengdu']],
  [/\b(india)\b/i, 'India', ['Delhi', 'Jaipur', 'Mumbai']],
  [/\b(australia)\b/i, 'Australia', ['Sydney', 'Melbourne', 'Perth']],
  [/\b(new zealand|selandia baru)\b/i, 'New Zealand', ['Auckland', 'Queenstown']],
  [/\b(italy|italia)\b/i, 'Italy', ['Rome', 'Florence', 'Venice']],
  [/\b(spain|spanyol)\b/i, 'Spain', ['Barcelona', 'Madrid', 'Seville']],
  [/\b(germany|jerman)\b/i, 'Germany', ['Berlin', 'Munich', 'Hamburg']],
  [/\b(netherlands|holland|belanda)\b/i, 'the Netherlands', ['Amsterdam', 'Rotterdam']],
  [/\b(switzerland|swiss)\b/i, 'Switzerland', ['Zurich', 'Lucerne', 'Interlaken']],
  [/\b(united states|america|amerika|usa)\b/i, 'the United States', ['New York', 'San Francisco']],
  [/\b(europe|eropa)\b/i, 'Europe', ['Paris', 'London', 'Rome', 'Istanbul']],
  [/\b(asia)\b/i, 'Asia', ['Bali', 'Singapore', 'Tokyo', 'Bangkok']],
];

/** The country a message names when it names no place in it. */
export function countryIn(prompt: string): { name: string; places: string[] } | null {
  const found = COUNTRIES.find(([re]) => re.test(parseOrigin(prompt).stripped));
  return found ? { name: found[1], places: found[2] } : null;
}

const ORIGIN_CITIES: [RegExp, string][] = [
  [/\b(?:jakarta|jkt)\b/i, 'Jakarta'],
  [/\b(?:surabaya|sby)\b/i, 'Surabaya'],
  [/\b(?:bandung|bdg)\b/i, 'Bandung'],
  [/\byogyakarta|jogja|yogya\b/i, 'Yogyakarta'],
  [/\bbali|denpasar\b/i, 'Bali'],
  [/\bsingapore|singapura\b/i, 'Singapore'],
  [/\bmedan\b/i, 'Medan'],
  [/\bsemarang\b/i, 'Semarang'],
  [/\bmakassar\b/i, 'Makassar'],
  [/\bpalembang\b/i, 'Palembang'],
  [/\bpadang\b/i, 'Padang'],
  [/\bbalikpapan\b/i, 'Balikpapan'],
  [/\bkuala lumpur\b/i, 'Kuala Lumpur'],
  [/^(?:solo|surakarta)\b/i, 'Solo'],
];

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  januari: 1,
  feb: 2,
  february: 2,
  februari: 2,
  mar: 3,
  march: 3,
  maret: 3,
  apr: 4,
  april: 4,
  may: 5,
  mei: 5,
  jun: 6,
  june: 6,
  juni: 6,
  jul: 7,
  july: 7,
  juli: 7,
  aug: 8,
  august: 8,
  agustus: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  oktober: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  desember: 12,
};

function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

/** Where people live and leave from. Between two others, "Bali - Lombok" is a tour of both. */
const HOMES = 'jakarta|jkt|surabaya|sby|bandung|bdg|medan|semarang|makassar|palembang|balikpapan';
/** "Jakarta to Bali", "Bandung ke Singapura", "Surabaya - Bali": the first one is where they are now. */
const ROUTE = new RegExp(
  `(?<!\\b(?:to|ke|in|di|visit|and|dan)\\s+)\\b(?:(${HOMES}|padang|yogyakarta|jogja|yogya|bali|denpasar|singapore|singapura|kuala lumpur|surakarta)\\s+(?:to|ke)|(${HOMES})\\s*(?:-|–|→|>))\\s+(?=(\\p{L}+(?:\\s+\\p{L}+)?))`,
  'iu',
);

function parseRoute(prompt: string): { origin: string; stripped: string } | null {
  const [all, said, home, next] = ROUTE.exec(prompt) ?? [];
  const from = said ?? home;
  if (!all || !from || !next) return null;
  const origin = ORIGIN_CITIES.find(([re]) => re.test(from))![1];
  const known = DESTINATION_ALIASES.find(([re]) => next.search(re) === 0)?.[1];
  // "Bali to Ubud" stays on the island, and "Jakarta to see friends" goes nowhere else.
  if (known === origin) return null;
  const word = next.split(/\s/)[0]!;
  const isPlace =
    known ??
    (COUNTRIES.some(([re]) => next.search(re) === 0) ||
      ((/^\p{Lu}/u.test(word) || /\bke\s+$/i.test(all)) &&
        !NO_PLACE.test(word) &&
        !MONTHS[word.toLowerCase()] &&
        (!CARRIERS.test(word) || ORIGIN_CITIES.some(([re]) => re.test(word)))));
  if (!isPlace) return null;
  const at = prompt.indexOf(all);
  return { origin, stripped: `${prompt.slice(0, at)} to ${prompt.slice(at + all.length)}` };
}

/** "From Jakarta", and "I live in Jakarta" or "aku tinggal di Bandung", which say the same. */
const FROM =
  /\b(?:from|dari|(?:i(?:['’]m| am)?|we(?:['’]re| are)?)\s+(?:(?:live|living|based|currently|now)\s+)*in|(?:tinggal|domisili|berdomisili)(?:\s+di)?|(?:aku|saya|kami|kita|gue)\s+di)\s+([a-z]+(?:\s+[a-z]+)?)/i;

function parseOrigin(prompt: string): { origin: string | null; stripped: string } {
  const match = FROM.exec(prompt);
  if (!match) return parseRoute(prompt) ?? { origin: null, stripped: prompt };
  const candidate = match[1]!;
  for (const [re, city] of ORIGIN_CITIES) {
    if (re.test(candidate)) {
      const stripped =
        prompt.slice(0, match.index) + ' ' + prompt.slice(match.index + match[0].length);
      return { origin: city, stripped };
    }
  }
  return { origin: null, stripped: prompt };
}

/** Kinds of trips and places, which can stand where the name of a place does. */
const NO_PLACE = new RegExp(
  `^(?:${[
    'somewhere|anywhere|nowhere|everywhere|where|place|places|town|city|cities|country|countries|abroad|overseas|home|there|here|total|general|case|mind|advance|luar|mana|sana|tempat|kota',
    'nature|beach|beaches|sea|seaside|mountains?|island|islands|countryside|jungle|desert|snow|sun|pantai|gunung|pulau|alam|laut',
    'honeymoon|babymoon|backpacking|relaxing|relaxed|road|food|foodie|hiking|diving|surfing|shopping|culture|cultural|romantic|adventure|budget|luxury|cheap|quick|short|surprise|birthday|anniversary|graduation|company|office|team|friends?|couples?|temples?|coffee|kopi|museums?|kuliner|wedding|school|business|summer|winter|spring|autumn|ramadan|lebaran|eid|christmas|natal|easter',
    'eat|relax|rest|surf|dive|hike|walk|shop|explore|celebrate|do|get|have|be|stay|travel|find|chill|escape|makan|main|santai|healing|bulan|hello|hi|halo|hai|hey|ok|okay|yes|no|thanks|test',
  ].join('|')})$`,
  'i',
);
/** A place this file does not know, by where its name stands: "4 days in Hanoi", "Ho Chi Minh City for 4 days". */
function unknownPlace(text: string): string | null {
  const word = "(?!(?:in|to|ke|di)\\b)\\p{L}[\\p{L}'’.-]*";
  const found =
    new RegExp(
      `(?:^|\\s)(?:in|to|ke|di|visit|visiting)\\s+(${word}(?:\\s+${word}){0,3}?)(?=\\s*(?:$|[,.;:!?]|\\d|\\b(?:for|from|with|on|in|next|this|starting|and|by|budget|max|under|around|untuk|buat|dari|dengan|sama|selama|mulai|dan|bulan|tanggal|tgl|awal|akhir|pertengahan|besok|terus|lalu|kemudian|sampai|bareng|bersama|sekeluarga|sendiri|sendirian|naik|tanpa|yang|trip|solo|day|by|via|during|when|because|leaving|departing|using|but|so|please|berangkat|pakai|pake|bawa|gak|ga|nggak|tidak|kira|sekitar|pas|saat|waktu|kalau|karena|biar|supaya|ada|aja|saja|dong|ya|yuk|lagi|hemat|murah|${Object.keys(TOGETHER).join('|')})\\b))`,
      'iu',
    ).exec(text)?.[1] ??
    // At the start only a name with capitals, or one that is followed by how long.
    new RegExp(
      `^\\s*(\\p{Lu}[\\p{L}'’.-]*(?:\\s+\\p{Lu}[\\p{L}'’.-]*){0,3})(?=\\s*(?:,\\s*)?(?:for\\s+|untuk\\s+|selama\\s+)?(?:\\d|day\\s+trip|\\b(?:a|an|one|two|three|four|five|six|seven|dua|tiga|empat|lima|enam)\\s+(?:days?|weeks?|hari|minggu)))`,
      'u',
    ).exec(text)?.[1];
  return found ? asPlace(found) : null;
}

/** "Nara, Kyoto and Osaka", "Penang then Kuala Lumpur": the first of several names, when this file does not know it. */
function firstOfSeveral(text: string): string | null {
  const name = "\\p{Lu}[\\p{L}'’.-]*(?:\\s+\\p{Lu}[\\p{L}'’.-]*){0,2}";
  const [, first] =
    new RegExp(
      `(?:^\\s*|\\b(?:[Ii]n|[Tt]o|[Kk]e|[Dd]i|[Vv]isit)\\s+)(${name})(?:\\s*[,&]\\s*|\\s+(?:and|then|dan|terus|lalu|kemudian)\\s+)${name}`,
      'u',
    ).exec(text) ?? [];
  return first && text.indexOf(first) < firstKnown(text) ? asPlace(first) : null;
}
const firstKnown = (text: string) =>
  Math.min(
    ...DESTINATION_ALIASES.map(([re]) => text.search(re)).filter((index) => index >= 0),
    Infinity,
  );

function asPlace(found: string): string | null {
  const words = found.trim().split(/\s+/);
  const plain = (w: string) => w.replace(/[^\p{L}]/gu, '');
  const first = plain(words[0]!);
  const isCity = ORIGIN_CITIES.some(([re]) => re.test(first));
  return NO_PLACE.test(first) ||
    (CARRIERS.test(first) && !isCity) ||
    words.some((w) => MONTHS[w.toLowerCase()])
    ? null
    : placeName(found);
}

/** The place named first, so "Bali, we did Lombok last year" is about Bali. */
function parseDestination(text: string): string | null {
  const named = DESTINATION_ALIASES.flatMap(([re, place]) => {
    const index = text.search(re);
    return index < 0 ? [] : [{ place, index }];
  });
  return named.sort((a, b) => a.index - b.index)[0]?.place ?? null;
}

/** "01/02/2027" as Indonesia and Britain write it, and "Feb 5th", in forms the rest of this file reads. */
function tidy(prompt: string): string {
  const dated = prompt.replace(
    /\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/g,
    (all: string, a: string, b: string, year: string) =>
      isoDate(Number(year), Number(b), Number(a)) ??
      isoDate(Number(year), Number(a), Number(b)) ??
      all,
  );
  const month = Object.keys(MONTHS).join('|');
  return new RegExp(`\\b(?:${month})\\b`, 'i').test(dated)
    ? dated.replace(/\b(\d{1,2})(?:st|nd|rd|th)\b(?!\s+(?:birthday|anniversary))/gi, '$1')
    : dated;
}

function parseDates(prompt: string, nowMs: number): DateRange | null {
  // ISO range: 2027-02-12 to 2027-02-15 or 2027-02-12 - 2027-02-15
  const isoRange = /(\d{4}-\d{2}-\d{2})\s*(?:to|-|–|sampai|s\/d)\s*(\d{4}-\d{2}-\d{2})/i.exec(
    prompt,
  );
  if (isoRange) {
    const startDate = isoRange[1]!;
    const endDate = isoRange[2]!;
    if (startDate <= endDate && daysBetween(startDate, endDate) < 60) {
      return { startDate, endDate };
    }
  }

  const nowDate = new Date(nowMs);
  const currentYear = nowDate.getUTCFullYear();
  const pickYear = (month: number, day: number): number => {
    const thisYear = isoDate(currentYear, month, day);
    if (!thisYear) return currentYear + 1;
    return thisYear < nowDate.toISOString().slice(0, 10) ? currentYear + 1 : currentYear;
  };

  // "30 January - 5 February" and "Jan 30 to Feb 5"
  const TO = '\\s*(?:-|–|to|until|till|sampai|hingga|s\\/d)\\s*';
  const across =
    new RegExp(
      `\\b(\\d{1,2})\\s+([a-z]{3,9})(?:\\s+(\\d{4}))?${TO}(\\d{1,2})\\s+([a-z]{3,9})(?:\\s+(\\d{4}))?\\b`,
      'i',
    ).exec(prompt) ??
    // The same groups with the month in front.
    (([all, m1, d1, y1, m2, d2, y2]) => (all ? [all, d1, m1, y1, d2, m2, y2] : null))(
      new RegExp(
        `\\b([a-z]{3,9})\\s+(\\d{1,2})(?:,?\\s*(\\d{4}))?${TO}([a-z]{3,9})\\s+(\\d{1,2})(?:,?\\s*(\\d{4}))?\\b`,
        'i',
      ).exec(prompt) ?? [],
    );
  const [from, to] = [across?.[2], across?.[5]].map((m) =>
    m ? MONTHS[m.toLowerCase()] : undefined,
  );
  if (across && from && to) {
    const [d1, d2] = [Number(across[1]), Number(across[4])];
    const said =
      Number(across[3] ?? 0) || (across[6] ? Number(across[6]) - (to < from ? 1 : 0) : 0);
    const year = said || pickYear(from, d1);
    const startDate = isoDate(year, from, d1);
    const endDate = isoDate(to < from ? year + 1 : year, to, d2);
    if (startDate && endDate && startDate <= endDate && daysBetween(startDate, endDate) < 60) {
      return { startDate, endDate };
    }
  }

  // "Feb 12-15" or "Feb 12 to 15"
  const monthFirst =
    /\b([a-z]{3,9})\s+(\d{1,2})\s*(?:-|–|to|sampai)\s*(\d{1,2})(?:,?\s*(\d{4}))?\b/i.exec(prompt);
  if (monthFirst) {
    const m = MONTHS[monthFirst[1]!.toLowerCase()];
    const d1 = Number(monthFirst[2]);
    const d2 = Number(monthFirst[3]);
    if (m && d2 >= d1) {
      const year = monthFirst[4] ? Number(monthFirst[4]) : pickYear(m, d1);
      const startDate = isoDate(year, m, d1);
      const endDate = isoDate(year, m, d2);
      if (startDate && endDate) return { startDate, endDate };
    }
  }

  // "12-15 Feb" or "12 - 15 February"
  const dayFirst =
    /\b(\d{1,2})\s*(?:-|–|to|sampai)\s*(\d{1,2})\s+([a-z]{3,9})(?:\s+(\d{4}))?\b/i.exec(prompt);
  if (dayFirst) {
    const d1 = Number(dayFirst[1]);
    const d2 = Number(dayFirst[2]);
    const m = MONTHS[dayFirst[3]!.toLowerCase()];
    if (m && d2 >= d1) {
      const year = dayFirst[4] ? Number(dayFirst[4]) : pickYear(m, d1);
      const startDate = isoDate(year, m, d1);
      const endDate = isoDate(year, m, d2);
      if (startDate && endDate) return { startDate, endDate };
    }
  }

  // Single ISO start date with no end
  const singleIso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(prompt);
  if (singleIso) {
    const startDate = singleIso[1]!;
    return { startDate, endDate: addDays(startDate, 2) };
  }

  return null;
}

const DAY_NAMES = [
  'sun(?:day)?|minggu|ahad',
  'mon(?:day)?|senin',
  'tue(?:s(?:day)?)?|selasa',
  'wed(?:nesday)?|rabu',
  'thu(?:rs(?:day)?)?|kamis',
  "fri(?:day)?|jum'?at",
  'sat(?:urday)?|sabtu',
];
/** "Friday to Sunday", "Jumat sampai Minggu" */
const DAY_RANGE = new RegExp(
  `(?:\\b(next)\\s+)?\\b(${DAY_NAMES.join('|')})\\s*(?:-|–|to|until|till|through|sampai|hingga)\\s*(${DAY_NAMES.join('|')})\\b(?:\\s+(depan))?`,
  'i',
);
const dayAt = (name: string) =>
  DAY_NAMES.findIndex((n) => new RegExp(`^(?:${n})$`, 'i').test(name));

/** "3D2N" and "3H2M" are how packages are sold. */
const PACKAGE = /\b(\d{1,2})\s*[dh]\s*\d{1,2}\s*[nm]\b/i;

/** The length that was asked for, which can be more than a trip can have. */
function parseDays(prompt: string): number | null {
  const pack = PACKAGE.exec(prompt)?.[1];
  if (pack && Number(pack) > 0) return Number(pack);
  const [, n, unit] =
    new RegExp(
      `(?<!\\bin\\s)\\b${LENGTH}[\\s-]*(?:full\\s+|whole\\s+)?(days?|hari|weeks?|minggu|months?|bulan)\\b(?!\\s+(?:later|earlier|before|after|ago|lagi))`,
      'i',
    ).exec(prompt) ?? [];
  // "With a day at the beach" is not how long the trip is.
  if (n && unit && !(/^an?$/i.test(n) && /^day/i.test(unit) && !/\bday trip\b/i.test(prompt))) {
    const count =
      lengthOf(n) * (/^(?:w|minggu)/i.test(unit) ? 7 : /^(?:m|bulan)/i.test(unit) ? 30 : 1);
    if (count >= 1) return count;
  }
  const nights = new RegExp(`\\b${LENGTH}[\\s-]*(?:nights?|malam)\\b`, 'i').exec(prompt)?.[1];
  if (nights) return lengthOf(nights) + 1;
  if (/\b(long weekend)\b/i.test(prompt)) return 3;
  const [, , first, last] = DAY_RANGE.exec(prompt) ?? [];
  if (first && last) return ((dayAt(last) - dayAt(first) + 7) % 7) + 1;
  if (/\b(weekend|akhir pekan)\b/i.test(prompt)) return 2;
  // "Rome and Venice in 10 days", but not "leaving in 10 days".
  const [, within] = /\p{Lu}\p{L}+\s+in\s+(\d{1,2})\s+days\b/u.exec(prompt) ?? [];
  if (within) return Number(within);
  if (/\bday trip\b/i.test(prompt)) return 1;
  return null;
}

/** "Jogja 2 hari terus Solo 2 hari": a length for each place makes four days together. */
function parseDaysPerPlace(prompt: string, places: number): number | null {
  const each = [...prompt.matchAll(new RegExp(`\\b${LENGTH}[\\s-]*(?:days?|hari)\\b`, 'gi'))];
  return each.length === places ? each.reduce((sum, [, n]) => sum + lengthOf(n!), 0) : null;
}

/** "12 January" and "January 12", the next one that is coming. */
export function dayIn(message: string, nowMs: number): string | null {
  const prompt = tidy(message);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const iso = /\b\d{4}-\d{2}-\d{2}\b/.exec(prompt)?.[0];
  if (iso) return iso;
  // The second word is only looked at, because in "starting 3 March" it is the first of the next pair.
  // A number that counts something, as in "in March 3 people", is no day.
  for (const [, a, b, said] of prompt.matchAll(
    /\b(\d{1,2}|[a-z]{3,9})\s+(?=(\d{1,2}|[a-z]{3,9})\b(?!\s*(?:people|persons?|pax|adults?|orang|days?|hari|nights?|malam|weeks?|minggu)\b)(?:,?\s+(20\d{2})\b)?)/gi,
  )) {
    const [day, name] = /^\d/.test(a!) ? [a!, b!] : [b!, a!];
    const month = MONTHS[name.toLowerCase()];
    if (!month || !/^\d/.test(day)) continue;
    if (said) return isoDate(Number(said), month, Number(day));
    const year = Number(today.slice(0, 4));
    const date = isoDate(year, month, Number(day));
    return date && date <= today ? isoDate(year + 1, month, Number(day)) : date;
  }
  return null;
}

/** The first Saturday on or after a date. */
const saturday = (date: string) =>
  addDays(date, (6 - new Date(`${date}T00:00:00Z`).getUTCDay() + 7) % 7);

/** "Next weekend" names its days. "In March" and "a weekend" only say where to look. */
function parseLoosely(
  prompt: string,
  today: string,
  days: number | null,
): Pick<ParsedPrompt, 'dates' | 'around'> {
  const from = (startDate: string, length: number) => ({
    dates: { startDate, endDate: addDays(startDate, length - 1) },
    around: null,
  });
  if (/\b(?:tomorrow|besok)\b/i.test(prompt)) return from(addDays(today, 1), days ?? 3);
  const said = Object.keys(MONTHS).filter((m) => m.length > 3 || m === 'may' || m === 'mei');
  const [, name] =
    new RegExp(`\\b(?:in|early|mid|late|during|di|bulan)\\s+(${said.join('|')})\\b`, 'i').exec(
      prompt,
    ) ?? [];
  const inMonth = (day: number) => {
    const month = MONTHS[name!.toLowerCase()]!;
    const year = Number(today.slice(0, 4));
    const start = isoDate(year, month, day)!;
    return start > today ? start : isoDate(year + 1, month, day)!;
  };
  // "A weekend, next Saturday" names its day further down.
  if (/\b(?:weekend|akhir pekan)\b/i.test(prompt) && !WEEKDAY.test(prompt)) {
    const long = /\blong weekend\b/i.test(prompt);
    const start = (date: string) => (long ? addDays(date, -1) : date);
    const coming = saturday(addDays(today, 1));
    if (/\bnext (?:long )?weekend\b|\bakhir pekan (?:depan|berikutnya)\b/i.test(prompt)) {
      return from(start(addDays(coming, 7)), days ?? (long ? 3 : 2));
    }
    if (/\bthis (?:coming )?(?:long )?weekend\b|\bakhir pekan ini\b/i.test(prompt)) {
      return from(start(coming), days ?? (long ? 3 : 2));
    }
    return { dates: null, around: start(saturday(name ? inMonth(5) : addDays(today, 14))) };
  }
  const [range, nextRange, firstDay, , rangeAfter] = DAY_RANGE.exec(prompt) ?? [];
  if (range && !name) {
    const day = comingDay(today, dayAt(firstDay!), Boolean(nextRange ?? rangeAfter));
    return days ? from(day, days) : { dates: null, around: day };
  }
  // "From Friday", "next Saturday": a day of the week, which is a date once the length is known.
  const day = weekdayIn(prompt, today);
  if (day && !name) return days ? from(day, days) : { dates: null, around: day };
  return { dates: null, around: name ? inMonth(10) : null };
}
const WEEKDAYS = [
  ['sunday'],
  ['monday', 'senin'],
  ['tuesday', 'selasa'],
  ['wednesday', 'rabu'],
  ['thursday', 'kamis'],
  ['friday', 'jumat'],
  ['saturday', 'sabtu'],
];
/** With a word that makes it a start: "Sunday market" and "Friday prayers" are no dates. */
const WEEKDAY = new RegExp(
  `\\b(?:from|on|this|coming|(next)|starting|leaving|mulai|hari|dari)\\s+(${WEEKDAYS.flat().join('|')})\\b(?!\\s*(?:markets?|brunch|prayers?|mass|night)\\b)(?:\\s+(depan))?`,
  'i',
);

/** The coming one, or the one a week after it. */
function comingDay(today: string, at: number, later: boolean): string {
  const soon = addDays(today, 1);
  const wait = (at - new Date(`${soon}T00:00:00Z`).getUTCDay() + 7) % 7;
  return addDays(soon, wait + (later ? 7 : 0));
}
/** "From Friday", "next Saturday", "mulai Jumat" */
export function weekdayIn(prompt: string, today: string): string | null {
  const [, next, weekday, after] = WEEKDAY.exec(prompt) ?? [];
  if (!weekday) return null;
  const at = WEEKDAYS.findIndex((names) => names.includes(weekday.toLowerCase()));
  return comingDay(today, at, Boolean(next ?? after));
}

const NUMBER = `(\\d|an?|${Object.keys(NUMBER_WORDS).join('|')})`;
const NUMBERS: Record<string, number> = { a: 1, an: 1, ...NUMBER_WORDS };
const numberOf = (said: string) => NUMBERS[said.toLowerCase()] ?? Number(said);
const YOUNG = '(?:(?:small|young|little|\\d{1,2}[- ]years?[- ]old)\\s+)*';
const AND = 'with|and|plus|sama|dan|bareng|bersama|dengan';
/** Whoever is counted, and one who is only named: "our toddler", "sama istri dan anak". */
const counted = (many: string, one: string): [RegExp, RegExp] => [
  new RegExp(`\\b${NUMBER}\\s+${YOUNG}(?:${many})\\b(?!-|\\s+friendly)`, 'gi'),
  new RegExp(
    `\\b(?:(?:${AND})\\s+(?:(?:my|our|a|an)\\s+)?|(?:my|our)\\s+)${YOUNG}(?:${one})(?:ku|nya)?\\b(?!-|['’]s|\\s+(?:friendly|muda|tangga|buah))`,
    'gi',
  ),
];
const CHILDREN = counted(
  'kids?|child(?:ren)?|sons?|daughters?|toddlers?|anak(?:-anak)?|balita',
  'kid|child|son|daughter|toddler|anak(?:\\s+balita)?|balita',
);
const INFANTS = counted('infants?|baby|babies|bayi', 'infant|baby|bayi');
/** Children without a number. No field can hold them, so the words have to stay. */
const SOME_CHILDREN = new RegExp(
  `\\b(?:${AND})\\s+(?:(?:my|our|the|small|young|little)\\s+)*(?:kids|children|sons|daughters|toddlers|babies|twins|grandchildren|anak-anak)\\b`,
  'i',
);

function countIn(prompt: string, [many, one]: [RegExp, RegExp]): { n: number; rest: string } {
  const [first, ...more] = [...prompt.matchAll(many)];
  // "2 kids and a toddler" are three. "2 kids, 1 of them a toddler" are two.
  const others = more.filter((m) =>
    /(?:\b(?:and|plus|dan)|[&+])\s*$/i.test(prompt.slice(0, m.index)),
  );
  const said = [...(first ? [first] : []), ...others].reduce((sum, m) => sum + numberOf(m[1]!), 0);
  const left = prompt.replace(many, ' ');
  return { n: said + (left.match(one)?.length ?? 0), rest: left.replace(one, ' ') };
}

/** How many go, in one word. */
const TOGETHER: Record<string, number> = {
  ...{ berdua: 2, bertiga: 3, berempat: 4, berlima: 5, berenam: 6, bertujuh: 7, berdelapan: 8 },
};
const TOGETHER_WORD = new RegExp(`\\b(?:${Object.keys(TOGETHER).join('|')})\\b`, 'i');
/** "With my wife", "sama istri", and in a list: "Saya, istri dan 2 anak". One more adult each, two for parents. */
const COMPANION = new RegExp(
  `(?:\\b(?:${AND})\\s+|(?:^|[,&+])\\s*(?=(?:my\\s+|our\\s+)?\\p{L}+\\s*(?:$|[,&+\\d]|(?:and|dan|sama|plus|ke|to)\\b)))(?:my\\s+|our\\s+|a\\s+)?(wife|husband|girlfriend|boyfriend|fianc[eé]e?|partner|spouse|friend|mom|mum|mother|dad|father|sister|brother|parents|istri|suami|pacar|pasangan|tunangan|ibu|ayah|adik|kakak|orang tua)(?:ku|nya)?(?![\\p{L}'’-])`,
  'giu',
);
const companionsIn = (prompt: string) =>
  [...prompt.matchAll(COMPANION)].reduce(
    (sum, [, who]) => sum + (/^(?:parents|orang tua)$/i.test(who!) ? 2 : 1),
    0,
  );
/** "With 3 friends", "sama 3 teman": they and the traveler. */
const FRIENDS = new RegExp(
  `(\\b(?:${AND})\\s+)?\\b(\\d{1,2}|${Object.keys(NUMBER_WORDS).join('|')})\\s+(?:(?:of\\s+my|other|close|orang)\\s+)?(?:friends|mates|colleagues|others|teman|kawan|sahabat)\\b`,
  'i',
);
/** More than this do not fit into one booking, so the form ends here. */
const MOST_ADULTS = 9;

function parseAdults(prompt: string): number | null {
  const words = Object.keys(NUMBER_WORDS).join('|');
  const num = new RegExp(
    `\\b(\\d{1,2}|${words})\\s*(?:people|persons?|pax|adults?|travelers?|travellers?|orang(?!\\s+(?:teman|tua))|dewasa)\\b`,
    'i',
  ).exec(prompt);
  if (num) return numberOf(num[1]!);
  const [, along, friends] = FRIENDS.exec(prompt) ?? [];
  if (friends) return numberOf(friends) + (along ? 1 : 0) + companionsIn(prompt);
  const [, couples] =
    new RegExp(`\\b(\\d|${words})\\s+(?:couples|pasang(?:an)?)\\b`, 'i').exec(prompt) ?? [];
  if (couples) return numberOf(couples) * 2;
  // "for two", "untuk 4", but not "for 4 days".
  const party = new RegExp(
    `\\b(?:for|untuk|buat)\\s+(?:the\\s+)?(\\d|${words})\\b(?!\\s*-?\\s*(?:full\\s+)?(?:days?|nights?|weeks?|months?|hari|malam|minggu|bulan))(?!\\s*(?:million|mil|juta|jt)\\b)(?![.,]\\d)`,
    'i',
  ).exec(prompt)?.[1];
  if (party) return numberOf(party);
  const together = TOGETHER_WORD.exec(prompt)?.[0];
  if (together) return TOGETHER[together.toLowerCase()]!;
  const companions = companionsIn(prompt);
  if (companions) return 1 + companions;
  if (/\bcouple\b/i.test(prompt)) return 2;
  if (/\b(sendiri|sendirian|alone)\b/i.test(prompt)) return 1;
  // The city is no traveler.
  if (/\bsolo\b/i.test(prompt.replace(SOLO_CITY, ' '))) return 1;
  return null;
}

/** Who goes. Children and infants pay other fares, so they are never counted as adults. */
function parseParty(prompt: string): Travelers | null {
  const kids = countIn(prompt, CHILDREN);
  const babies = countIn(kids.rest, INFANTS);
  const children = Math.min(8, kids.n);
  const infants = Math.min(4, babies.n);
  const between = (n: number) => Math.max(1, Math.min(MOST_ADULTS, n));
  // "A family of 4 with 2 kids" counts everyone. "2 people and 2 kids" counts the adults.
  const family = /\b(?:family|keluarga)\s+(?:of\s+)?(\d{1,2})\b/i.exec(prompt);
  if (family) return { adults: between(Number(family[1]) - children - infants), children, infants };
  // "Me and my son" are one adult and one child.
  const alone = /\b(?:me|aku|saya|gue)\s*(?:$|[,.])/i.test(babies.rest) && children + infants > 0;
  const adults = parseAdults(babies.rest) ?? (alone ? 1 : null);
  if (adults === null && !children && !infants) return null;
  return { adults: between(adults ?? 2), children, infants };
}

/** Amounts in the money of another country. No field takes them. */
const FOREIGN =
  /(?:(?:us|s|a)?[$€£¥]\s?\d[\d.,]*\s?(?:k|m)?\b|\b\d[\d.,]*\s?k?\s?(?:usd|sgd|aud|eur|euros?|gbp|pounds?|dollars?|jpy|yen|myr|ringgit|baht|thb|won|krw)\b)/gi;

function parseBudgetIdr(message: string): number | null {
  const prompt = message.replace(FOREIGN, ' ');
  // e.g. "max Rp 8.5 million", "8,5 juta", "8.5jt", "10 jt", "3 jutaan"
  const mil =
    /\b(?:max|budget|maks|anggaran|rp\.?)?\s*(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(?:million|mil|juta(?:an)?|jt(?:an)?|m)\b/i.exec(
      prompt,
    );
  if (mil) {
    const n = Number(mil[1]!.replace(',', '.'));
    if (Number.isFinite(n) && n > 0) return Math.round(n * 1_000_000);
  }
  // e.g. "800 ribu", "500rb", "750k", but not "lunch for 50k" or a room of 300 ribu a night
  const thousand =
    /\b(\d{3})\s*(?:ribu(?:an)?|rb(?:an)?|k)\b(?!\s*(?:(?:per|a|each|\/)\s*(?:night|malam)|semalam))/i.exec(
      prompt,
    );
  if (thousand && Number(thousand[1]) >= 300) return Number(thousand[1]) * 1000;
  // e.g. "Rp 8.500.000" or "8500000"
  const raw = /\b(?:rp\.?\s*|budget\s+|max\s+)?(\d{1,3}(?:[.,]\d{3}){2,}|\d{6,9})\b/i.exec(prompt);
  if (raw) {
    const cleaned = Number(raw[1]!.replace(/[.,]/g, ''));
    if (Number.isFinite(cleaned) && cleaned >= 500_000) return Math.round(cleaned);
  }
  return null;
}

/** "2 juta per person", "each", "/orang" */
export const isEach = (prompt: string) =>
  /\b(?:per (?:person|pax|head|orang|kepala)|each|a head|seorang)\b|\/\s*(?:person|pax|orang|org)\b/i.test(
    prompt,
  );

/** Every known place a message names, apart from where it leaves from. */
export const placesIn = (prompt: string): string[] => {
  const { stripped } = parseOrigin(prompt);
  return [
    ...new Set(DESTINATION_ALIASES.flatMap(([re, city]) => (re.test(stripped) ? [city] : []))),
  ];
};

export function parseTripPrompt(message: string, nowMs = Date.now()): ParsedPrompt {
  const prompt = tidy(message);
  const { origin, stripped } = parseOrigin(prompt);
  const destination =
    firstOfSeveral(stripped) ??
    parseDestination(stripped) ??
    (countryIn(prompt) ? null : unknownPlace(stripped));
  const others = placesIn(prompt).filter((city) => destination !== null && city !== destination);
  const asked =
    (others.length && parseDaysPerPlace(prompt, others.length + 1)) || parseDays(prompt);
  const said = asked && Math.min(asked, MAX_DAYS);
  const loose = parseLoosely(prompt, new Date(nowMs).toISOString().slice(0, 10), said);
  // "5 days from 28 February" is a range too. Without a length the day only says where to start.
  const day = dayIn(prompt, nowMs);
  const range = parseDates(prompt, nowMs);
  const length = range ? daysBetween(range.startDate, range.endDate) + 1 : asked;
  const dates = range
    ? length! > MAX_DAYS
      ? { ...range, endDate: addDays(range.startDate, MAX_DAYS - 1) }
      : range
    : day && said
      ? { startDate: day, endDate: addDays(day, said - 1) }
      : loose.dates;
  const days = dates ? daysBetween(dates.startDate, dates.endDate) + 1 : said;
  const party = parseParty(prompt);
  const travelers = party && party.adults + party.children + party.infants;
  const amount = parseBudgetIdr(prompt);
  const each = amount !== null && isEach(prompt);
  return {
    destination,
    others,
    origin,
    days,
    tooLong: length && length > MAX_DAYS ? length : null,
    dates,
    around: dates ? null : (day ?? loose.around),
    travelers,
    party,
    // A trip is for two when nobody says how many.
    budgetIdr: each ? amount * (travelers ?? 2) : amount,
    budgetEachIdr: each ? amount : null,
  };
}

/** "In March" or "early March": when a message names a month but no day, so no field can hold it. */
export const monthIn = (prompt: string): string | null =>
  new RegExp(
    `\\b(?:(?:in|early|mid|late|di|bulan|awal|akhir|pertengahan|(?:the )?(?:first|second|third|last) (?:week|half) of)\\s+)?(?:${Object.keys(
      MONTHS,
    )
      .filter((m) => m.length > 3 || m === 'may' || m === 'mei')
      .join('|')})\\b`,
    'i',
  ).exec(prompt)?.[0] ?? null;

/** Words that only carry the facts. What is left of a sentence without them is a wish. */
const CARRIERS = new RegExp(
  `^(?:${[
    'i|we|me|us|our|my|the|a|an|to|in|on|at|for|from|of|and|with|by|around|about|per|each|all|everyone|together',
    'im|were|take|bring|want|wants|like|would|love|go|going|visit|see|plan|planning|make|please|can|you|help|need|starting|start|starts|leave|leaving',
    'trip|holiday|vacation|getaway|days?|nights?|weeks?|weekend|long|next|this|coming|early|mid|late|tomorrow',
    ...WEEKDAYS.flat(),
    'people|persons?|pax|adults?|travell?ers?|orang|dewasa|kids?|child|children|sons?|daughters?|toddlers?|infants?|couples|pasang|rombongan|live|living|based|tinggal|domisili|berangkat|baby|babies|anak|balita|bayi|family|couple|solo|alone|small|young|little',
    'budget|max|maximum|under|maks|anggaran|rp|idr|rupiah|million|mil|juta|jutaan|jt|jtan|ribu|ribuan|rb|rban|k|m',
    'semalam|sehari|months?|sebulan|mulai|berangkat|ke|di|dari|untuk|buat|dan|dengan|mau|ingin|liburan|jalan|hari|malam|minggu|seminggu|akhir|pekan|depan|ini|besok|sendiri|sendirian|keluarga|sekeluarga|tanggal|tgl|awal|pertengahan|sama|bareng|bersama|bulan|sampai|kami|kita|aku|saya|anakku',
    ...Object.keys(TOGETHER),
    ...Object.keys(NUMBERS),
    ...Object.keys(MONTHS),
    ...KNOWN_PLACES.flatMap((p) => `${p.name} ${p.country}`.toLowerCase().split(' ')),
    'jepang|selatan|turkey|turki|turkiye|prancis|inggris|uk|united|kingdom',
    'medan|semarang|makassar|palembang|padang|balikpapan|jkt|sby|bdg|denpasar|jogja|yogya|jogjakarta|singapura',
  ].join('|')})$`,
  'i',
);

/**
 * What a message says beyond the facts read from it, such as "love coffee". Only words whose fact
 * has a field are left out, so nothing the traveler wrote is lost.
 */
export function wishesIn(message: string): string {
  // A place that is not in the list above has its field too.
  const { destination: place, others, party } = parseTripPrompt(message);
  // "2 adults and my parents": the number is what counts, so the parents are only words.
  const isCounted = (party?.adults ?? 0) > companionsIn(message);
  const named =
    place && !others.length
      ? tidy(message).replace(new RegExp(`\\b${place}\\b`, 'i'), ' ')
      : tidy(message);
  const prompt = named
    .replace(PACKAGE, ' ')
    .replace(DAY_RANGE, ' ')
    // Who comes along is counted. "My wife loves museums" says more than that.
    .replace(
      new RegExp(`${COMPANION.source}(?=\\s*(?:$|[,.;&+\\d]|${ENDS_COMPANY}\\b))`, 'giu'),
      (words) => (isCounted ? ' ' : words),
    )
    .replace(FRIENDS, ' ')
    .replace(FOREIGN, ' ');
  const wishes = prompt
    .split(/[,.;\n]\s+/)
    .map((part) => {
      // How the days are shared between two places has no field, so the words stay as they are.
      if (others.some((city) => placesIn(part).includes(city))) return part.trim();
      const words = part
        .trim()
        .replace(/[.,;]$/, '')
        .split(/\s+/);
      const says = words.map(
        (w) => /[a-z]/i.test(w) && !CARRIERS.test(w.replace(/[^\p{L}]/gu, '')),
      );
      // "Love coffee" says more than "coffee", so a part without a fact stays whole.
      const facts = holdsFact(part);
      const first = says.indexOf(true);
      if (first < 0) return '';
      return (facts ? words.slice(first, says.lastIndexOf(true) + 1) : words).join(' ');
    })
    .filter(Boolean)
    .join(', ');
  const [some] = SOME_CHILDREN.exec(message) ?? [];
  return [wishes, some && !wishes.includes(some.split(/\s+/).at(-1)!) && some, ...unread(message)]
    .filter(Boolean)
    .join(', ');
}

/** What was said in numbers and fits no field, so it is not lost without a word. */
function unread(message: string): string[] {
  const foreign = [...message.matchAll(FOREIGN)].map(([amount]) => `budget ${amount.trim()}`);
  const adults = parseAdults(countIn(message, CHILDREN).rest);
  const crowd = adults && adults > MOST_ADULTS ? [`${adults} people in all`] : [];
  // "01/02" is January or February, depending on who writes it.
  const days = [...tidy(message).matchAll(/\b\d{1,2}\/\d{1,2}\b/g)].map(([day]) => day);
  return [...foreign, ...crowd, ...(days.length ? [days.join(' to ')] : [])];
}
const ENDS_COMPANY =
  '(?:and|dan|budget|dari|from|ke|to|in|di|for|untuk|selama|tanggal|tgl|mulai|bulan)';
const holdsFact = (part: string) =>
  Object.values(parseTripPrompt(part)).some((v) => (Array.isArray(v) ? v.length > 0 : v !== null));

import { addDays, daysBetween } from './time.js';
import type { DateRange, Travelers } from './trip.js';

// Reads the plain facts of a message without a model, in English and Indonesian. It fills in the
// form for a new trip, and it stands in for the model in the mock.

export interface ParsedPrompt {
  destination: string | null;
  /** Further places in the same sentence, which the draft does not cover. */
  others: string[];
  origin: string | null;
  days: number | null;
  dates: DateRange | null;
  /** Where to start when the message names a month or a weekend, but no day. */
  around: string | null;
  travelers: number | null;
  /** The same people by age, when the message names children or infants. */
  party: Travelers | null;
  budgetIdr: number | null;
}

const DESTINATION_ALIASES: [RegExp, string][] = [
  [/\b(bali|ubud|seminyak|canggu|sanur|uluwatu)\b/i, 'Bali'],
  [/\b(yogyakarta|jogja|yogya|jogjakarta)\b/i, 'Yogyakarta'],
  [/\b(singapore|singapura|sgp)\b/i, 'Singapore'],
  [/\b(bandung|lembang)\b/i, 'Bandung'],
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
  [/\b(jakarta)\b/i, 'Jakarta'],
  [/\b(surabaya)\b/i, 'Surabaya'],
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
];

/** The country a message names when it names no place in it. */
export function countryIn(prompt: string): { name: string; places: string[] } | null {
  const found = COUNTRIES.find(([re]) => re.test(parseOrigin(prompt).stripped));
  return found ? { name: found[1], places: found[2] } : null;
}

const ORIGIN_CITIES: [RegExp, string][] = [
  [/\bjakarta\b/i, 'Jakarta'],
  [/\bsurabaya\b/i, 'Surabaya'],
  [/\bbandung\b/i, 'Bandung'],
  [/\byogyakarta|jogja|yogya\b/i, 'Yogyakarta'],
  [/\bbali|denpasar\b/i, 'Bali'],
  [/\bsingapore|singapura\b/i, 'Singapore'],
  [/\bmedan\b/i, 'Medan'],
  [/\bsemarang\b/i, 'Semarang'],
  [/\bmakassar\b/i, 'Makassar'],
  [/\bkuala lumpur\b/i, 'Kuala Lumpur'],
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

function parseOrigin(prompt: string): { origin: string | null; stripped: string } {
  const match = /\b(?:from|dari)\s+([a-z]+(?:\s+[a-z]+)?)/i.exec(prompt);
  if (!match) return { origin: null, stripped: prompt };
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

/** The place named first, so "Bali, we did Lombok last year" is about Bali. */
function parseDestination(text: string): string | null {
  const named = DESTINATION_ALIASES.flatMap(([re, place]) => {
    const index = text.search(re);
    return index < 0 ? [] : [{ place, index }];
  });
  return named.sort((a, b) => a.index - b.index)[0]?.place ?? null;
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

function parseDays(prompt: string): number | null {
  const explicit = /\b(\d{1,2})\s*(?:-|\s)?(?:days?|hari)\b/i.exec(prompt);
  if (explicit) {
    const n = Number(explicit[1]);
    if (n >= 1 && n <= 14) return n;
  }
  const weeks = /(?<!\bin\s)\b(a|one|1|two|2|satu|dua|se)[\s-]*(?:weeks?|minggu)\b/i.exec(
    prompt,
  )?.[1];
  if (weeks) return /^(two|2|dua)$/i.test(weeks) ? 14 : 7;
  if (/\b(long weekend)\b/i.test(prompt)) return 3;
  if (/\b(weekend|akhir pekan)\b/i.test(prompt)) return 2;
  return null;
}

/** "12 January" and "January 12", the next one that is coming. */
export function dayIn(prompt: string, nowMs: number): string | null {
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
  // "From Friday", "next Saturday": a day of the week, which is a date once the length is known.
  const [, next, weekday, after] = WEEKDAY.exec(prompt) ?? [];
  if (weekday && !name) {
    const at = WEEKDAYS.findIndex((names) => names.includes(weekday.toLowerCase()));
    const soon = addDays(today, 1);
    const wait = (at - new Date(`${soon}T00:00:00Z`).getUTCDay() + 7) % 7;
    const day = addDays(soon, wait + (/next/i.test(next ?? '') || after ? 7 : 0));
    return days ? from(day, days) : { dates: null, around: day };
  }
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

const NUMBER = '(\\d|an?|one|two|three|four|five|six|satu|dua|tiga|empat|lima|enam)';
const NUMBERS: Record<string, number> = {
  ...{ a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 },
  ...{ satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6 },
};
const numberOf = (said: string) => NUMBERS[said.toLowerCase()] ?? Number(said);
const CHILDREN = new RegExp(
  `\\b${NUMBER}\\s+(?:small |young |little )?(?:kids?|child(?:ren)?|toddlers?|anak(?:-anak)?|balita)\\b(?!-)`,
  'i',
);
const INFANTS = new RegExp(`\\b${NUMBER}\\s+(?:infants?|baby|babies|bayi)\\b(?!-)`, 'i');

function parseAdults(prompt: string): number | null {
  const num =
    /\b(?:for\s+|untuk\s+)?(\d)\s*(?:people|persons?|pax|adults?|travelers?|travellers?|orang|dewasa)\b/i.exec(
      prompt,
    );
  if (num) return Number(num[1]);
  // "for two", "untuk 4", but not "for 4 days".
  const party =
    /\b(?:for|untuk|buat)\s+(?:the\s+)?(\d|two|three|four|five|six|dua|tiga|empat|lima|enam)\b(?!\s*-?\s*(?:full\s+)?(?:days?|nights?|weeks?|hari|malam|minggu))/i.exec(
      prompt,
    )?.[1];
  if (party) return numberOf(party);
  if (/\b(couple|berdua)\b/i.test(prompt)) return 2;
  if (/\b(solo|sendiri|alone)\b/i.test(prompt)) return 1;
  return null;
}

/** Who goes. Children and infants pay other fares, so they are never counted as adults. */
function parseParty(prompt: string): Travelers | null {
  const [kids, babies] = [CHILDREN, INFANTS].map((re) => numberOf(re.exec(prompt)?.[1] ?? '0'));
  const children = Math.min(8, kids!);
  const infants = Math.min(4, babies!);
  const between = (n: number) => Math.max(1, Math.min(9, n));
  // "A family of 4 with 2 kids" counts everyone. "2 people and 2 kids" counts the adults.
  const family = /\b(?:family|keluarga)\s+(?:of\s+)?(\d)\b/i.exec(prompt);
  if (family) return { adults: between(Number(family[1]) - children - infants), children, infants };
  const adults = parseAdults(prompt.replace(CHILDREN, ' ').replace(INFANTS, ' '));
  if (adults === null && !children && !infants) return null;
  return { adults: between(adults ?? 2), children, infants };
}

function parseBudgetIdr(prompt: string): number | null {
  // e.g. "max Rp 8.5 million", "8,5 juta", "8.5jt", "10 jt"
  const mil =
    /\b(?:max|budget|maks|anggaran|rp\.?)?\s*(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(?:million|mil|juta|jt|m)\b/i.exec(
      prompt,
    );
  if (mil) {
    const n = Number(mil[1]!.replace(',', '.'));
    if (Number.isFinite(n) && n > 0) return Math.round(n * 1_000_000);
  }
  // e.g. "Rp 8.500.000" or "8500000"
  const raw = /\b(?:rp\.?\s*|budget\s+|max\s+)?(\d{1,3}(?:[.,]\d{3}){2,}|\d{6,9})\b/i.exec(prompt);
  if (raw) {
    const cleaned = Number(raw[1]!.replace(/[.,]/g, ''));
    if (Number.isFinite(cleaned) && cleaned >= 500_000) return Math.round(cleaned);
  }
  return null;
}

/** Every known place a message names, apart from where it leaves from. */
export const placesIn = (prompt: string): string[] => {
  const { stripped } = parseOrigin(prompt);
  return [
    ...new Set(DESTINATION_ALIASES.flatMap(([re, city]) => (re.test(stripped) ? [city] : []))),
  ];
};

export function parseTripPrompt(prompt: string, nowMs = Date.now()): ParsedPrompt {
  const { origin, stripped } = parseOrigin(prompt);
  const destination = parseDestination(stripped);
  const others = placesIn(prompt).filter((city) => destination !== null && city !== destination);
  const loose = parseLoosely(prompt, new Date(nowMs).toISOString().slice(0, 10), parseDays(prompt));
  const said = parseDays(prompt);
  // "5 days from 28 February" is a range too. Without a length the day only says where to start.
  const day = dayIn(prompt, nowMs);
  const dates =
    parseDates(prompt, nowMs) ??
    (day && said ? { startDate: day, endDate: addDays(day, said - 1) } : loose.dates);
  const days = dates ? daysBetween(dates.startDate, dates.endDate) + 1 : said;
  const party = parseParty(prompt);
  return {
    destination,
    others,
    origin,
    days,
    dates,
    around: dates ? null : (day ?? loose.around),
    travelers: party && party.adults + party.children + party.infants,
    party,
    budgetIdr: parseBudgetIdr(prompt),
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
    'want|wants|like|would|love|go|going|visit|see|plan|planning|make|please|can|you|help|need|starting|start|starts|leave|leaving',
    'trip|holiday|vacation|getaway|days?|nights?|weeks?|weekend|long|next|this|coming|early|mid|late|tomorrow',
    ...WEEKDAYS.flat(),
    'people|persons?|pax|adults?|travell?ers?|orang|dewasa|kids?|child|children|toddlers?|infants?|baby|babies|anak|balita|bayi|family|couple|solo|alone|small|young|little',
    'budget|max|maximum|under|maks|anggaran|rp|idr|rupiah|million|mil|juta|jt|m',
    'mulai|berangkat|ke|di|dari|untuk|buat|dan|dengan|mau|ingin|liburan|jalan|hari|malam|minggu|seminggu|akhir|pekan|depan|ini|besok|berdua|sendiri|keluarga|bulan|sampai',
    ...Object.keys(NUMBERS),
    ...Object.keys(MONTHS),
    ...KNOWN_PLACES.flatMap((p) => `${p.name} ${p.country}`.toLowerCase().split(' ')),
    'jepang|selatan|turkey|turki|turkiye|prancis|inggris|uk|united|kingdom',
    'medan|semarang|makassar|denpasar|jogja|yogya|jogjakarta|singapura',
  ].join('|')})$`,
  'i',
);

/**
 * What a message says beyond the facts read from it, such as "love coffee". Only words whose fact
 * has a field are left out, so nothing the traveler wrote is lost.
 */
export function wishesIn(prompt: string): string {
  return prompt
    .split(/[,.;\n]\s+/)
    .map((part) => {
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
}
const holdsFact = (part: string) =>
  Object.values(parseTripPrompt(part)).some((v) => (Array.isArray(v) ? v.length > 0 : v !== null));

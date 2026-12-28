import {
  dayIn,
  isEach,
  NUMBER_WORDS,
  parseTripPrompt,
  weekdayIn,
  type Travelers,
} from '@snaptrip/shared';

/** What a message asks for, read from its words. Pure, so every rule can be tested on its own. */

export type Window = [from: string, to: string];

const SPOKEN: Record<string, string> = {
  ...{ tambah: 'tambahkan', masuk: 'tambahkan', pindah: 'pindahkan', hapus: 'hapus' },
  ...{ ganti: 'ganti', cari: 'carikan', buat: 'buatkan', pesan: 'pesan', geser: 'geser' },
  ...{ kurang: 'kurangi', turun: 'turunkan', kosong: 'kosongkan', isi: 'isi', tukar: 'tukar' },
  ...{ pesen: 'pesan', pesankan: 'pesan', booking: 'pesan' },
  ...{ batal: 'batalkan', balik: 'balikkan', jadi: 'jadikan', hilang: 'hapus', ilang: 'hapus' },
  ...{ mundur: 'mundurkan', undur: 'mundurkan', maju: 'majukan' },
};
const ORDINALS: Record<string, number> = { pertama: 1, kedua: 2, ketiga: 3, keempat: 4, kelima: 5 };
/**
 * Everyday Indonesian as the rules below know it: "tambahin" is "tambahkan", and "hotelnya" is the
 * hotel. What the traveler wrote stays as it is on the page.
 */
export const plainWords = (words: string) =>
  words
    .replace(/\b(\p{L}+?)in\b/giu, (said, verb: string) => SPOKEN[verb.toLowerCase()] ?? said)
    .replace(/\bpesen\b/gi, 'pesan')
    .replace(/\bngopi\b/gi, 'kopi')
    .replace(/\b(?:hilangkan|ilangkan)\b/gi, 'hapus')
    .replace(/\bundurkan\b/gi, 'mundurkan')
    // "Hari ke 2", "hari ke-2" and "hari kedua" are one day.
    .replace(/\b(hari)\s+ke[-\s]*(\d+)\b/gi, '$1 $2')
    .replace(
      /\b(hari)\s+(pertama|kedua|ketiga|keempat|kelima)\b/gi,
      (_, day: string, nth: string) => `${day} ${ORDINALS[nth.toLowerCase()]}`,
    )
    .replace(/\b(\p{Ll}{3,})nya\b/gu, '$1');

const PARTS: [RegExp, string, Window][] = [
  [/\b(?:early )?morning\b|\bpagi\b/i, 'in the morning', ['08:00', '11:00']],
  [/\bafternoon\b|\bsiang\b|\bsore\b/i, 'in the afternoon', ['13:00', '17:00']],
  [/\bevening\b|\btonight\b|\bnight\b|\bmalam\b/i, 'in the evening', ['18:00', '20:30']],
];
/** "In the morning", "sore hari" */
export function partOfDay(words: string): { said: string; window: Window } | null {
  // "Makan siang" and "makan malam" are meals, not hours.
  const plain = words.replace(/\bmakan (?:pagi|siang|malam)\b/gi, '');
  const found = PARTS.find(([is]) => is.test(plain));
  return found ? { said: found[1], window: found[2] } : null;
}

export interface Want {
  /** One of them, and several. */
  one: string;
  many: string;
  said: RegExp;
  fits: RegExp;
  type?: 'food' | 'activity';
  window?: Window;
}
const WANTS: Want[] = [
  {
    one: 'breakfast',
    many: 'breakfasts',
    said: /\b(?:breakfast|sarapan|makan pagi)\b/i,
    fits: /breakfast|toast|morning.*(?:market|coffee)/i,
    type: 'food',
    window: ['07:00', '10:00'],
  },
  {
    one: 'lunch',
    many: 'lunches',
    said: /\b(?:lunch|brunch|makan siang)\b/i,
    fits: /lunch|brunch|nasi|noodle/i,
    type: 'food',
    window: ['11:30', '14:30'],
  },
  {
    one: 'dinner',
    many: 'dinners',
    said: /\b(?:dinner|supper|makan malam)\b/i,
    fits: /dinner|evening|sunset|satay|grill/i,
    type: 'food',
    window: ['18:00', '20:30'],
  },
  {
    one: 'coffee stop',
    many: 'coffee stops',
    said: /\b(?:coffee|kopi|caf[eé]s?|espresso)\b/i,
    fits: /coffee|roast|kopi|pour-over|espresso/i,
  },
  {
    one: 'beach',
    many: 'beaches',
    said: /\b(?:beach(?:es)?|pantai|snorkel(?:l?ing)?)\b/i,
    fits: /beach|pantai|gili|snorkel/i,
  },
  {
    one: 'temple',
    many: 'temples',
    said: /\b(?:temples?|shrines?|pura|candi)\b/i,
    fits: /temple|shrine|\bpura\b|candi|jingu/i,
  },
  {
    one: 'museum or gallery',
    many: 'museums',
    said: /\b(?:museums?|galler(?:y|ies)|galeri)\b/i,
    fits: /museum|gallery/i,
  },
  {
    one: 'shopping stop',
    many: 'shopping stops',
    said: /\b(?:shopping|souvenirs?|belanja|oleh-oleh)\b/i,
    fits: /market|bazaar|pasar|\bmall\b|shopp|arcade/i,
    type: 'activity',
  },
  {
    one: 'market',
    many: 'markets',
    said: /\b(?:markets?|pasar)\b/i,
    fits: /market|bazaar|pasar/i,
  },
  {
    one: 'waterfall',
    many: 'waterfalls',
    said: /\b(?:waterfalls?|air terjun)\b/i,
    fits: /waterfall|sewu/i,
  },
  {
    one: 'sunset stop',
    many: 'sunset stops',
    said: /\b(?:sunset|matahari terbenam)\b/i,
    fits: /sunset|cliff|ridge/i,
    window: ['16:30', '18:30'],
  },
  {
    one: 'walk',
    many: 'walks',
    said: /\b(?:walks?|hikes?|hiking|jalan[- ]jalan)\b/i,
    fits: /walk|ridge|trail/i,
    type: 'activity',
  },
  {
    one: 'place to eat',
    many: 'places to eat',
    said: /\b(?:food|eat|meals?|restaurants?|snacks?|makan|kuliner)\b/i,
    fits: /./,
    type: 'food',
  },
];
export const wantIn = (words: string) => WANTS.find((w) => w.said.test(words)) ?? null;
/** What else is asked for in the same breath: "add shopping and dinner" also wants dinner. */
export function alsoIn(words: string, want: Want): Want | null {
  if (!/\b(?:and|plus|then|dan|sama|terus)\b|[,&]/i.test(words)) return null;
  // "Dinner at the market" is one stop, so both sides of the "and" need a wish of their own.
  const parts = words.split(/\b(?:and|plus|then|dan|sama|terus)\b|[,&]/i).map(wantIn);
  return parts.find((w) => w && w !== want && w.one !== 'place to eat') ?? null;
}

const NUMBERS: Record<string, number> = { two: 2, dua: 2, three: 3, tiga: 3, both: 2 };
/** How many stops are asked for, three at most in one go. */
export function countIn(words: string): number {
  const [, said] =
    /\b(?:add|tambah(?:kan)?)\s+(?:the\s+)?(\d+|two|three|dua|tiga)\b/i.exec(words) ?? [];
  const n = said ? (NUMBERS[said.toLowerCase()] ?? Number(said)) : 1;
  return Math.min(3, Math.max(1, n));
}

/**
 * What the traveler wants to add in their own words: "add a scuba lesson on day 2" is "Scuba lesson".
 * Null when the message names nothing in particular.
 */
export function ownWords(words: string): string | null {
  const said = /\b(?:add|tambah(?:kan)?)\b(.+)$/i.exec(words)?.[1];
  if (!said) return null;
  const name = said
    .replace(
      /\b(?:to|on|in|for|at|di|ke|pada|untuk)\s+(?:the\s+|my\s+)?(?:day|hari|trip|plan|morning|afternoon|evening|pagi|siang|sore|malam|\d).*$/i,
      '',
    )
    .replace(/\b(?:on|in)?\s*(?:mon|tues|wednes|thurs|fri|satur|sun)day\b.*$/i, '')
    .replace(/^\s*(?:me\s+)?(?:a|an|the|some|another|one|more|satu|sebuah|\d+)\b/i, '')
    .replace(/[.!?]+\s*$/, '')
    .trim();
  if (
    name.length < 3 ||
    /^(?:stops?|something|activit(?:y|ies)|places?|things?|aktivitas|tempat)\b/i.test(name) ||
    // Days, nights and people are not stops, however many of them are meant.
    /^(?:(?:more|extra|full|days?|nights?|weeks?|hari|malam|minggu|people|persons?|orang|lagi)\s*)+$/i.test(
      name,
    )
  ) {
    return null;
  }
  return name.charAt(0).toUpperCase() + name.slice(1, 80);
}

export const asksForStay = (words: string) =>
  /\b(?:hotels?|hostels?|stays?|guesthouses?|homestays?|villas?|accommodation|penginapan)\b/i.test(
    words,
  );
export const asksForFlight = (words: string) =>
  /\b(?:flights?|fares?|airlines?|pesawat|penerbangan)\b/i.test(words);
export const asksForLess = (words: string) =>
  /\b(?:cheaper|cheapest|less expensive|too expensive|kemahalan|terlalu mahal|(?:under|within|below|over|to|on a) (?:the |my |our )?budget|budget[- ](?:friendly|hotels?|stays?|options?)|hemat|(?:lebih )?murah|kurangi|turunkan|(?:cut|lower|reduce) (?:the |my |our )?(?:costs?|prices?|total|spending))\b/i.test(
    words,
  );
/** Wants another one, not a word about the one there is. */
export const asksForOther = (words: string) =>
  /\b(?:change|other|another|different|find|compare|switch|better|earlier|later|ganti|cari|lain)\b/i.test(
    words,
  );
/** Wants to know what is still to be booked. */
export const asksToBook = (words: string) =>
  /\b(?:book(?:ed|ings?)?|reserv\w+|(?:di|me)?pesan)\b/i.test(words);
export const asksCost = (words: string) =>
  /\b(?:costs?|total|prices?|much|spend(?:ing)?|budget|afford|expensive|biaya|harga|berapa|mahal)\b/i.test(
    // "Too much travel" is about hours.
    words.replace(/\bmuch (?:travel(?:l?ing)?|driving|riding|walking|time)\b/gi, ' '),
  );
export const asksWeather = (words: string) =>
  /\b(?:weather|forecast|temperature|cuaca|suhu|(?:will|does|is|would) it (?:going to )?(?:be )?rain(?:ing|y)?|rainy season|(?:akan|bakal) hujan|hujan (?:ga|gak|nggak|enggak|tidak|apa))\b/i.test(
    words,
  );
/** Whether the trip itself can answer a question. */
export const asksAboutPlan = (words: string) =>
  /\b(?:cost|total|price|much|spend|budget|biaya|harga|berapa|plan|trip|schedule|timing|fits?|okay|ok|check|cek|jadwal|rencana|stops?)\b/i.test(
    words,
  );

/** Wants a day to have more in it. */
export const asksForMore = (words: string) =>
  /\b(?:fuller|busier|(?:more|something) to do|more (?:stops|things|activities)|(?:almost |too |so )?empty|sepi|kosong|penuhi|lebih padat)\b/i.test(
    words,
  );
/** Names a cost or the schedule without asking: "total cost". */
export const namesCost = (words: string) =>
  /^(?:the |my |our )?(?:total|costs?|budget|prices?|biaya|harga|schedule|jadwal)\b/i.test(
    words.trim(),
  );

/** "Swap day 2 and day 3" */
export function swapIn(words: string): [number, number] | null {
  const [, a, b] =
    /\b(?:swap|switch|tukar)\b.*?\b(?:day|hari)s?\s*(?:ke-?)?(\d+)\b.*?\b(?:(?:day|hari)\s*(?:ke-?)?)?(\d+)\b/i.exec(
      words,
    ) ?? [];
  return a && b && a !== b ? [Number(a), Number(b)] : null;
}

/** "Fill Day 6", "Fill Days 6 to 8", "Fill Days 2 and 5" */
export function daysToFill(words: string): number[] {
  const said = /^fill days? (.+)$/i.exec(words.trim())?.[1];
  if (!said) return [];
  const [, from, to] = /^(\d+) to (\d+)/.exec(said) ?? [];
  if (from && to) {
    return Array.from(
      { length: Math.max(0, Number(to) - Number(from) + 1) },
      (_, i) => Number(from) + i,
    );
  }
  return [...said.matchAll(/\d+/g)].map(([n]) => Number(n));
}

const DOES =
  'add|clear|empty|set|raise|increase|extend|shorten|postpone|ubah|naikkan|perpanjang|move|shift|put|swap|switch|remove|delete|drop|skip|make|find|fill|change|replace|cut|fix|lower|reduce|lighten|relax|look for|undo|plan|start|give|compare|book|bandingkan|' +
  'get rid of|take out|cancel|push|delay|bring|mundurkan|majukan|' +
  'tambah(?:kan)?|pindah(?:kan)?|geser|hapus|kosongkan|buang|ganti|cari(?:kan)?|kurangi|turunkan|buat(?:kan)?|tukar|isi|rapikan|batalkan';
/** "Move …", "Can you move …", "Tolong pindahkan …" and "How about …" ask for something to be done. */
const TELLS = new RegExp(
  `^(?:(?:(?:can|could|would|will) (?:you|we)|please|tolong|mohon|bisa(?:kah)?(?: kamu| kita)?|let'?s) (?:please |tolong )?)?(?:${DOES})\\b|^(?:how|what) about\\b|^(?:gimana|bagaimana) kalau\\b|^(?:please|tolong)\\b`,
  'i',
);
const ASKS =
  /\?\s*$|\b(?:ga|gak|nggak|enggak)(?: ya)?\s*[.!]*$|\b(?:ada )?apa (?:saja|aja)\b|^(?:check|how|what|which|when|where|who|why|is|are|am|was|do|does|did|can|could|will|would|should|have|has|cek|berapa|apa|apakah|kapan|di ?mana|mana|kenapa|siapa|bagaimana|gimana)\b/i;
/** Openers and endings that only make a request friendly. */
const FRIENDLY =
  /^(?:(?:please|pls|kindly|hey|hi|koper|oh|eh|ok(?:ay)?|actually|just|tolong|mohon|minta|coba|boleh(?:kah)?|bisa(?:kah)?|kamu|kita|(?:can|could|would|will) (?:you|we|i)|let'?s|(?:i|we)(?:'d| would) like (?:you )?to|(?:i|we) (?:want|need) (?:you )?to|(?:aku|saya|kami|kita)? ?(?:mau|ingin|pengen))[\s,]+)+/i;
const ENDINGS =
  /(?:[\s,]+(?:please|thanks?|thank you|ga|gak|nggak|enggak|ya|yah|dong|deh|aja|saja|kan|sih))+\s*[.?!]*$|\s*\?+$/i;
const STARTS = new RegExp(`^(?:${DOES})\\b`, 'i');
const PASSIVE =
  /^(.+?)\s+(?:mau |tolong |bisa )?di(hapus|buang|pindah(?:kan)?|geser|ganti)\b(.*)$/i;
/**
 * The request itself, without what makes it polite: "bisa hapus kopi ga?" is "hapus kopi". Words that
 * ask for nothing to be done stay as they are.
 */
export function plainRequest(words: string): string {
  const [, what, verb, rest] = PASSIVE.exec(words.trim()) ?? [];
  const said = (what ? `${verb} ${what}${rest}` : words.trim()).replace(FRIENDLY, '');
  return STARTS.test(said) ? said.replace(ENDINGS, '') : words;
}

/** What should go, in a request that takes something out. It never adds anything. */
export function unwantedIn(words: string): string | null {
  const said = words.trim();
  return (
    /^(?:remove|delete|drop|skip|cancel|get rid of|take out|hapus|buang|batalkan)\b\s*(.*)$/i.exec(
      said,
    )?.[1] ??
    // "We do not eat pork" is no request, and "no early mornings" is a wish for the hours.
    /^(?:(?:i|we) (?:don'?t|do not|no longer) (?:want|need)(?: to (?:go to|do|visit|have))?|no more|no need for|(?:aku |saya |kami |kita )?(?:ga|gak|nggak|enggak|tidak) (?:usah|perlu|jadi|mau)(?: ke| ada)?)\s+(.+?)(?:\s+(?:any ?more|any longer|lagi|deh|aja|ya|dong))*\s*[.!]*$/i.exec(
      said,
    )?.[1] ??
    null
  );
}

/** Names a stop to put somewhere else, even when it does not say where. */
export const asksToMove = (words: string) =>
  /^(?:move|shift|put|push|delay|bring|pindah(?:kan)?|geser|mundurkan|majukan)\b/i.test(
    words.trim(),
  );
/** Asks for something to be done. */
export const tells = (words: string) => TELLS.test(words.trim());
/** Wants an answer, so nothing in the plan may change. */
export const isQuestion = (words: string) => ASKS.test(words.trim()) && !TELLS.test(words.trim());

const minutesIn = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/**
 * "15:00", "3.30 pm", "jam 8 malam" or "to 8" in a message. A bare hour is read as the half of the
 * day that suits the words around it, so dinner "at 8" is at 20:00.
 */
export function timeIn(words: string, about = words): string | null {
  const plain = words.replace(/\b(?:day|hari)s? (?:ke-?)?\d+\b/gi, '');
  const [, h, m, half] =
    /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i.exec(plain) ??
    /\b(\d{1,2})[:.](\d{2})\b/.exec(plain) ??
    /\b(?:jam|pukul|at|to|by|around|until)\s+(\d{1,2})\b(?![:.]?\d|\s*(?:days?|people|stops?|hari|orang|jam|hours?|min|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)))/i.exec(
      plain,
    ) ??
    [];
  if (!h || Number(h) > 23 || Number(m ?? 0) > 59) return null;
  const clock = (hour: number) => `${String(hour % 24).padStart(2, '0')}:${m ?? '00'}`;
  if (half) return clock((Number(h) % 12) + (half.toLowerCase() === 'pm' ? 12 : 0));
  // "08:00" is written out. "8" and "8.00" can be either half of the day.
  if (h.length === 2 || Number(h) > 12 || Number(h) === 0) return clock(Number(h));
  const [from, to] = partOfDay(about)?.window ?? wantIn(about)?.window ?? ['07:00', '18:45'];
  const off = (time: string) =>
    Math.max(0, minutesIn(from) - minutesIn(time), minutesIn(time) - minutesIn(to));
  const [early, late] = [clock(Number(h)), clock(Number(h) + 12)];
  return off(late) < off(early) ? late : early;
}

/** "An hour later", "push it back 30 minutes", "mundurkan sejam": the minutes to move by. */
export function shiftBy(words: string): number | null {
  const [, n, unit] =
    /(?<!\b(?:day|hari) )\b(\d+|an?|one|two|half an|satu|dua|setengah|se)\s*(hours?|h|minutes?|min|jam|menit)\b/i.exec(
      words,
    ) ?? [];
  const way = /\blater\b|\blebih (?:lambat|telat)\b/i.test(words)
    ? 1
    : /\bearlier\b|\blebih (?:awal|cepat|pagi)\b/i.test(words)
      ? -1
      : // The verb says which way, as long as there is something to move by.
        !n
        ? 0
        : /^(?:push|delay|mundurkan|geser)\b/i.test(words.trim())
          ? 1
          : /^(?:bring|majukan)\b/i.test(words.trim())
            ? -1
            : 0;
  if (!way) return null;
  const counts: Record<string, number> = { two: 2, dua: 2, 'half an': 0.5, setengah: 0.5 };
  const count = n ? (counts[n.toLowerCase()] ?? (Number(n) || 1)) : 1;
  return way * count * (unit?.toLowerCase().startsWith('m') ? 1 : 60);
}

/** What should come in the place of a stop: "swap the dinner for seafood" is "seafood". */
export function wishIn(words: string): string | null {
  const said =
    /\b(?:swap|replace|change|switch|ganti|tukar)\b.*?\b(?:for|with|to|into|dengan|jadi|menjadi)\s+(?:an?\s+|some\s+|the\s+|something\s+)?(.+?)[.!?]*$/i.exec(
      words.trim(),
    )?.[1];
  if (!said || /^(?:something|another|other|else|sesuatu|yang lain)\b/i.test(said)) return null;
  return said.replace(/\s+(?:on|at|in) (?:day|hari) \d+$/i, '').slice(0, 60);
}

/** Something about the trip itself instead of a stop in it. */
export type TripFact =
  | { about: 'budget'; amountIdr: number | null; each: boolean }
  | { about: 'travelers'; count: number | null; by: number; party?: Travelers }
  /** Days to add at the end, or to take off it. */
  | { about: 'length'; days: number | null; by: number }
  | { about: 'start'; date: string }
  | { about: 'shift'; days: number }
  | { about: 'dates'; startDate: string; endDate: string }
  /** One day, by number, that should go. */
  | { about: 'dropDay'; day: number };

const WORDS = Object.keys(NUMBER_WORDS).join('|');
const COUNT = `(\\d{1,2}|an?|another|${WORDS}|se)`;
/** Without "a day" and "another day", which add one. */
const NUMBER = `(\\d{1,2}|${WORDS})`;
const count = (said: string | undefined) =>
  said === undefined ? 1 : (NUMBER_WORDS[said.toLowerCase()] ?? (Number(said) || 1));
const UNIT = '(days?|nights?|weeks?|months?|hari|malam|minggu|bulan)';
const inDays = (n: number, unit: string) =>
  n * (/^(?:week|minggu)/i.test(unit) ? 7 : /^(?:month|bulan)/i.test(unit) ? 28 : 1);
/** The length of a trip. Three nights are four days. */
const allDays = (n: string | undefined, unit: string) =>
  inDays(count(n), unit) + (/^(?:night|malam)/i.test(unit) ? 1 : 0);
/** Nothing follows that would make it a day of something else, such as "a 2 day trek". */
const ENDS =
  '(?=\\s*(?:(?:more|extra|longer|shorter|less|lagi|please|ya|dong|to (?:the|my|our) (?:trip|plan)|(?:from|off) (?:the|my|our) (?:trip|plan)|at the end|di akhir|instead)\\b|$|[.!?]))';
const THE_TRIP =
  /\b(?:trip|dates?|holiday|vacation|whole (?:plan|thing)|everything|perjalanan|liburan|tanggal(?:nya)?|semuanya)\b/i;

/** Without a month, "the 13th" and "tanggal 13" are in the month of the trip. */
export const withMonth = (words: string, tripStart: string | undefined) =>
  tripStart
    ? words.replace(
        /\b(?:the (\d{1,2})(?:st|nd|rd|th)|(?:tanggal|tgl) (\d{1,2}))\b(?!\s*(?:of\b|jan|feb|mar|apr|ma[yi]|jun|jul|a[ug]|sep|o[ck]t|nov|de[cs]|\d))/gi,
        (_, a?: string, b?: string) =>
          `${b ? 'tanggal ' : ''}${a ?? b} ${MONTH_NAMES[Number(tripStart.slice(5, 7)) - 1]}`,
      )
    : words;
const MONTH_NAMES = [
  ...['January', 'February', 'March', 'April', 'May', 'June', 'July'],
  ...['August', 'September', 'October', 'November', 'December'],
];
/** Says when the traveler goes: "we want to leave on 11 March instead". */
const LEAVES = /\b(?:leave|leaving|set off|depart(?:ing)?|fly out|berangkat)\b/i;

/** "Set the budget to 10 juta", "add one more day", "we are 3 people now", "move the trip a week later". */
export function tripFact(message: string, nowMs: number): TripFact | null {
  // "Stay 2 more nights" is about time, not about the hotel.
  const words = message
    .trim()
    .replace(/\b(?:stay|menginap)(?=\s+(?:for\s+)?(?:\d|an?|one|two|three)\b)/i, 'extend');
  const said = parseTripPrompt(words, nowMs);
  if (
    /\b(?:budget|anggaran)\b/i.test(words) &&
    !asksForStay(words) &&
    // That is what a room or a day may cost.
    !/\b(?:per|a|each) (?:night|day|malam|hari)\b/i.test(words)
  ) {
    const each = isEach(words);
    if (said.budgetIdr) {
      return { about: 'budget', amountIdr: said.budgetEachIdr ?? said.budgetIdr, each };
    }
    if (/\b(?:raise|increase|change|set|update|naikkan|ubah|ganti)\b/i.test(words)) {
      return { about: 'budget', amountIdr: null, each };
    }
  }

  const stop = wantIn(words) !== null || asksForStay(words) || asksForFlight(words);
  const more = new RegExp(
    `\\b${COUNT}\\s+(?:more\\s+|extra\\s+|other\\s+)?(?:people|persons?|travell?ers?|adults?|friends?|orang)\\b(\\s+(?:more|lagi))?`,
    'i',
  ).exec(words);
  if (more && !stop) {
    if (
      !/\b(?:we(?:'re| are)|there are|kami|kita)\s+(?:now\s+)?\w+\s+(?:people|persons?|orang|travell?ers?|adults?)\b(?!\s+more)/i.test(
        words,
      ) &&
      /\b(?:add|tambah(?:kan)?|join(?:s|ing)?|ikut)\b|\b(?:more|another|extra|lagi)\b/i.test(words)
    ) {
      return { about: 'travelers', count: null, by: count(more[1]) };
    }
    if (
      /\b(?:change|set|make|update|now|we(?:'re| are| will be)|there (?:are|will be)|only|just|jadi(?:kan)?|ubah|ganti|kami|kita|cuma|hanya)\b/i.test(
        words,
      )
    ) {
      return {
        about: 'travelers',
        count: said.travelers ?? count(more[1]),
        by: 0,
        ...(said.party && said.party.adults !== said.travelers && { party: said.party }),
      };
    }
  }
  // "We are 3 now"
  const now = new RegExp(
    `\\bwe(?:'re| are)\\s+(?:now\\s+)?${NUMBER}(?:\\s+now)?\\s*[.!]*$`,
    'i',
  ).exec(words);
  if (now) return { about: 'travelers', count: count(now[1]), by: 0 };
  if (stop) return null;

  const drop =
    /\b(?:remove|delete|drop|cut|skip|hapus|buang|hilangkan)\s+(?:the\s+)?(?:(?:day|hari)\s*(?:ke-?)?(\d+)|(last day|hari terakhir))\s*[.!?]*$/i.exec(
      words,
    );
  if (drop)
    return drop[1]
      ? { about: 'dropDay', day: Number(drop[1]) }
      : { about: 'length', days: null, by: -1 };

  // "A week later" moves the trip. "A day longer" makes it longer.
  const later = new RegExp(
    `\\b${COUNT}\\s*${UNIT}\\s+(later|earlier|forward|back|lebih (?:lambat|awal|cepat))\\b`,
    'i',
  ).exec(words);
  const postponed = new RegExp(
    `\\b(?:postpone|delay|undur(?:kan)?|mundurkan)\\b.*?\\b${COUNT}\\s*${UNIT}\\b`,
    'i',
  ).exec(words);
  if (postponed || (later && THE_TRIP.test(words))) {
    const [, n, unit, way = ''] = (postponed ?? later)!;
    return {
      about: 'shift',
      days: inDays(count(n), unit!) * (/earlier|awal|cepat/i.test(way) ? -1 : 1),
    };
  }
  if (THE_TRIP.test(words) || LEAVES.test(words) || /^(?:start|begin|mulai)\b/i.test(words)) {
    const date = dayIn(words, nowMs);
    const both =
      /\d(?:\s+[a-z]{3,9}(?:\s+\d{4})?)?\s*(?:-|–|to|until|sampai|hingga|s\/d)\s*(?:[a-z]{3,9}\s+)?\d/i.test(
        words,
      );
    // One date on its own only says where the trip starts.
    if (said.dates && said.tooLong) return { about: 'length', days: said.tooLong, by: 0 };
    if (said.dates && (both || !date)) return { about: 'dates', ...said.dates };
    // "Start next Saturday" keeps the length of the trip.
    const start = date ?? weekdayIn(words, new Date(nowMs).toISOString().slice(0, 10));
    if (start) return { about: 'start', date: start };
  }

  // "Extend to a week" says how long the trip is in all. "By a week" and "a week longer" add to it.
  const until = new RegExp(
    `\\b(?:extend|lengthen|stretch|shorten|cut|make|change|set|go|perpanjang|persingkat|jadikan|ubah|buat)\\b.*?(?<!\\bup )\\b(?:to|into|for|jadi|menjadi)\\s+(?:a (?:full|whole) )?${COUNT}(?:\\s+full)?[ -]?${UNIT}(?!\\s+(?:longer|shorter|more|less))${ENDS}`,
    'i',
  ).exec(words);
  if (until) return { about: 'length', days: allDays(until[1], until[2]!), by: 0 };
  const longer =
    new RegExp(
      `\\b${COUNT}\\s*(?:more |extra |additional |full )?${UNIT}(?:\\s+(?:longer|lebih lama))\\b`,
      'i',
    ).exec(words) ??
    new RegExp(
      `\\b(?:add|extend|stay|tambah(?:kan)?|perpanjang)\\b.*?\\b${COUNT}\\s*(?:more |extra |additional |full )?${UNIT}${ENDS}`,
      'i',
    ).exec(words) ??
    new RegExp(`^${COUNT}\\s+more\\s+${UNIT}${ENDS}`, 'i').exec(words);
  if (longer) return { about: 'length', days: null, by: inDays(count(longer[1]), longer[2]!) };
  const shorter =
    new RegExp(
      `\\b${COUNT}\\s*${UNIT}(?:\\s+(?:shorter|less|lebih (?:singkat|pendek)))\\b`,
      'i',
    ).exec(words) ??
    new RegExp(
      `\\b(?:shorten|remove|drop|cut|kurangi|persingkat)\\b.*?\\b${COUNT}\\s*${UNIT}${ENDS}`,
      'i',
    ).exec(words);
  if (shorter) return { about: 'length', days: null, by: -inDays(count(shorter[1]), shorter[2]!) };
  const length = new RegExp(
    `^(?:please |tolong )?(?:make|change|set|jadi(?:kan)?|ubah|buat)\\b(?!.*\\b(?:free|day \\d)).*?\\b(?:a (?:full|whole) )?${COUNT}[ -]?${UNIT}(?: trip)?${ENDS}`,
    'i',
  ).exec(words);
  // "Only 3 days please", "3 hari saja": the whole message is the length.
  const only =
    new RegExp(
      `^(?:(?:no|wait|actually|sorry|oh|eh|tunggu|maaf)[, ]+)?(?:(?:only|just|cuma|hanya)\\s+|(?:for|untuk)\\s+)?${NUMBER}[ -]?${UNIT}(?:\\s+(?:only|instead|in total|saja|aja))?(?:[, ]+(?:please|ya|dong|tolong))?\\s*[.!]*$`,
      'i',
    ).exec(words) ??
    new RegExp(
      `\\b(?:only have|only|just|cuma(?: punya)?|hanya(?: punya)?)\\s+${NUMBER}[ -]?${UNIT}${ENDS}`,
      'i',
    ).exec(words);
  if (length) return { about: 'length', days: allDays(length[1], length[2]!), by: 0 };
  if (only) {
    return { about: 'length', days: allDays(only[1], only[2]!), by: 0 };
  }
  return null;
}

const kindOf = (fact: TripFact) =>
  fact.about === 'budget' || fact.about === 'travelers' ? fact.about : 'when';
/** What a fact is said with, so the rest of the message can be read without it. */
const SAID: Partial<Record<TripFact['about'], RegExp>> = {
  travelers: new RegExp(
    `(?:\\b(?:now )?(?:we(?:'re| are| will be)|there (?:are|will be)|for|with|kami|kita|untuk|buat)\\s+)?\\b${COUNT}\\s+(?:people|persons?|travell?ers?|adults?|friends?|orang)\\b(?:\\s+(?:now|instead|sekarang))?`,
    'i',
  ),
  budget:
    /(?:\b(?:with|and|dengan)\s+)?(?:\b(?:set|raise|increase|change|naikkan|ubah)\s+)?(?:\b(?:the|my|our|a)\s+)?\b(?:budget|anggaran)(?:nya)?\b[^,;]*?\d[\d.,]*\s*(?:million|mil|juta|jt|m)?\b(?:\s*(?:per |\/)(?:person|pax|orang|org)| each)?/i,
};
const JOINS = /\s*(?:[,;]|[.!](?=\s)|\b(?:and|plus|also|then|dan|terus|sekalian|sama)\b)+\s*/i;

/**
 * What a message asks for, one after the other. The facts about the trip come first: "make it 3 days
 * and we are 4 people" has two. The rest are requests of their own, such as "add a museum".
 */
export function requestsIn(message: string, nowMs: number): { facts: TripFact[]; rest: string[] } {
  const facts: TripFact[] = [];
  const keep = (fact: TripFact | null) => {
    if (!fact || facts.some((f) => kindOf(f) === kindOf(fact))) return false;
    facts.push(fact);
    return true;
  };
  const parts = message
    .split(JOINS)
    .map((p) => p.trim())
    .filter(Boolean);
  let words = message;
  for (let fact = tripFact(message, nowMs); keep(fact); fact = tripFact(words, nowMs)) {
    const said = SAID[fact!.about];
    if (!said?.test(words)) break;
    words = words
      .replace(said, ' ')
      .trim()
      .replace(new RegExp(`^(?:${JOINS.source})+`, 'i'), '');
  }
  if (parts.length < 2) return { facts, rest: [] };
  // "Dinner for 4 people" and "a hotel with a budget of 2 jt" are about a stop.
  const others = parts.filter((part) => {
    const fact =
      tripFact(part, nowMs) ?? (GROUP.test(part) ? tripFact(`we are ${part}`, nowMs) : null);
    keep(fact);
    return !fact;
  });
  const adds = /^(?:please |tolong )?(?:add|tambah(?:kan)?)\b/i.test(message.trim());
  const rest = others.flatMap((part) =>
    tells(part) || (facts.length > 0 && isQuestion(part))
      ? [part]
      : // "Add one more day and a beach"
        facts.length > 0 && adds && wantIn(part)
        ? [`add ${part}`]
        : [],
  );
  // One request that is all there is stays in the words it was written in.
  return { facts, rest: facts.length || rest.length > 1 ? rest.slice(0, 3) : [] };
}
const GROUP = new RegExp(`^${NUMBER}\\s+(?:people|persons?|travell?ers?|adults?|orang)$`, 'i');

/** "Thanks", "ok" and "sip" want nothing. */
export const isThanks = (words: string) =>
  /^(?:(?:ok(?:ay|e)?|thanks?(?: you)?|thx|great|perfect|nice|cool|good|love it|looks good|awesome|makasih|terima kasih|sip|mantap|bagus|oke|keren|so much|a lot|banyak|ya|koper)[\s,.!]*)+$/i.test(
    words.trim(),
  );

/** Wants a time of day, not a price or a plan. */
export const asksWhen = (words: string) =>
  /\b(?:what time|when|how (?:early|late)|jam berapa|kapan|pukul berapa)\b/i.test(words);

/** Words before a meal that say nothing about the dish. */
const ANY_MEAL =
  /^(?:nice|good|great|quick|cheap(?:er)?|late|later|early|earlier|light|simple|local|proper|big|small|romantic|fancy|family|second|third|last|first|new|another|other|different|one|two|a|an|the|this|that|some|any|my|our|your|for|to|and|or|of|on|with|after|before|no|add|book|find|move|shift|put|swap|switch|change|replace|remove|delete|drop|skip|make|have|get|want|need|like|plan|include|reserve|cancel|lovely|special|traditional|relaxed|day|team|group|hotel|tambah(?:kan)?|cari(?:kan)?)$/i;
const NO_DISH = /^(?:di|ke|hari|jam|untuk|yang|dan|pukul|besok|lagi|saja|aja)$/i;
/** "ramen dinner" out of "Add a ramen dinner on day 2", or null for any dinner. */
export function mealWish(words: string): string | null {
  const [, dish, meal] = /([\p{L}-]+)\s+(breakfast|brunch|lunch|dinner)\b/iu.exec(words) ?? [];
  if (dish && meal && !ANY_MEAL.test(dish) && !STARTS.test(dish))
    return `${dish} ${meal}`.toLowerCase();
  const [, part, makan] = /\bmakan\s+(pagi|siang|malam)\s+([\p{L}-]+)/iu.exec(words) ?? [];
  if (!part || !makan || NO_DISH.test(makan)) return null;
  return `${makan} ${{ pagi: 'breakfast', siang: 'lunch', malam: 'dinner' }[part.toLowerCase()]}`.toLowerCase();
}

/** What a place has to offer that no plan knows: a diet, or a way in. */
export function needIn(words: string): { what: string; diet: string | null } | null {
  const diet = /\b(halal|vegetarian|vegan|kosher|gluten[- ]free|bebas gluten)\b/i
    .exec(words)?.[1]
    ?.toLowerCase();
  if (diet) return { what: `${diet} food`, diet };
  if (/\b(?:allerg\w+|alergi|pork|babi)\b/i.test(words))
    return { what: 'what is in the food', diet: null };
  if (/\b(?:wheelchairs?|accessib\w+|step[- ]free|kursi roda|disabilitas)\b/i.test(words))
    return { what: 'wheelchair access', diet: null };
  if (/\b(?:strollers?|prams?|kid[- ]friendly|child[- ]friendly|ramah anak)\b/i.test(words))
    return { what: 'how it is with children', diet: null };
  return null;
}

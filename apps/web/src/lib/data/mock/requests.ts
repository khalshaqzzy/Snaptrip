/** What a message asks for, read from its words. Pure, so every rule can be tested on its own. */

export type Window = [from: string, to: string];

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
    /^(?:stops?|something|activit(?:y|ies)|places?|things?|aktivitas|tempat)\b/i.test(name)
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
  /\b(?:cheaper|cheapest|less expensive|budget|hemat|(?:lebih )?murah|kurangi|turunkan|(?:cut|lower|reduce) (?:the |my |our )?(?:costs?|prices?|total|spending))\b/i.test(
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
    words,
  );
export const asksWeather = (words: string) =>
  /\b(?:weather|forecast|temperature|cuaca|suhu|(?:will|does|is|would) it (?:going to )?(?:be )?rain(?:ing|y)?|rainy season|(?:akan|bakal) hujan)\b/i.test(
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
  'add|move|shift|put|swap|switch|remove|delete|drop|skip|make|find|fill|change|replace|cut|fix|lower|reduce|lighten|relax|look for|undo|plan|start|give|' +
  'tambah(?:kan)?|pindah(?:kan)?|geser|hapus|buang|ganti|cari(?:kan)?|kurangi|turunkan|buat(?:kan)?|tukar|isi|rapikan|batalkan';
/** "Move …", "Can you move …", "Tolong pindahkan …" and "How about …" ask for something to be done. */
const TELLS = new RegExp(
  `^(?:(?:(?:can|could|would|will) (?:you|we)|please|tolong|mohon|bisa(?:kah)?(?: kamu| kita)?|let'?s) (?:please |tolong )?)?(?:${DOES})\\b|^(?:how|what) about\\b|^(?:gimana|bagaimana) kalau\\b|^(?:please|tolong)\\b`,
  'i',
);
const ASKS =
  /\?\s*$|^(?:check|how|what|which|when|where|who|why|is|are|am|was|do|does|did|can|could|will|would|should|have|has|cek|berapa|apa|apakah|kapan|di ?mana|mana|kenapa|siapa|bagaimana|gimana)\b/i;
/** Names a stop to put somewhere else, even when it does not say where. */
export const asksToMove = (words: string) =>
  /^(?:(?:please|tolong|can you|could you) )?(?:move|shift|put|pindah(?:kan)?|geser)\b/i.test(
    words.trim(),
  );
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

/** "An hour later", "30 minutes earlier", "later": the minutes to move by. */
export function shiftBy(words: string): number | null {
  const way = /\b(?:(later)|(earlier))\b/i.exec(words);
  if (!way) return null;
  const [, n, unit] = /\b(\d+|an?|half an)\s*(hours?|h|minutes?|min)\b/i.exec(words) ?? [];
  const count = !n || /^an?$/i.test(n) ? 1 : /half/i.test(n) ? 0.5 : Number(n);
  return (way[1] ? 1 : -1) * count * (unit?.toLowerCase().startsWith('m') ? 1 : 60);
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

import type { Doc, Kit } from './kit.ts';
import type { WorldSpec } from './world.ts';

/** [time, minutes, type, label, place or null, rupiah for the whole group, more] */
export type Stop = [
  time: string,
  minutes: number,
  type: 'activity' | 'food' | 'transfer' | 'note',
  label: string,
  place: string | null,
  idr: number | null,
  more?: { typed?: true; notes?: string; locked?: true },
];
export interface Stay {
  label: string;
  place: string;
  /** Day numbers. */
  from: number;
  to: number;
  idr: number;
  booked?: true;
}
export interface Flight {
  day: number;
  from: string;
  to: string;
  number: string;
  departs: string;
  arrives: string;
  /** On the first flight only: one price for all of them. */
  idr?: number;
  paid?: true;
}
export interface TripSeed {
  origin: string;
  destinations: string[];
  start: string;
  days: Stop[][];
  adults: number;
  children?: number;
  budget?: number;
  title?: string;
  pace?: 'relaxed' | 'balanced' | 'packed';
  interests?: string[];
  zone: string;
  stays: Stay[];
  flights?: Flight[];
}

export interface Scene {
  kit: Kit;
  tripId: string;
  doc: () => Promise<Doc>;
  apply: (ops: any[]) => Promise<void>;
  turns: Played[];
  /** Things a scenario remembers for its checks, such as the stop that was moved by hand. */
  notes: Record<string, any>;
}
export interface Say {
  say: string;
  /** What the traveler does by hand just before this message. */
  before?: (scene: Scene) => Promise<void>;
  /** Something that happens while Koper works on it. */
  during?: {
    when: (now: { doc: Doc; start: Doc; calls: number }) => boolean;
    say?: string;
    act?: (scene: Scene) => Promise<void>;
  }[];
  /** `card`: the traveler judges it. Default. */
  proposal?: 'card' | 'approve' | 'decline';
  /** A question stays open: the next message of the script is the answer. */
  leavesOpen?: true;
  /** The next message of the script goes on by itself, so no button is pressed after a yes. */
  goesOn?: true;
}

export interface PlayedRun {
  prompt: string;
  /** Sent while another run was working. */
  joined?: true;
  status: string;
  ms: number;
  firstSignMs: number | null;
  firstWordsMs: number | null;
  headline: string;
  text: string;
  commentary: string[];
  suggestions: string[];
  question: { text: string; choices: string[] }[] | null;
  proposal: { reasons: string[]; receipt: any; decision: string } | null;
  tools: { tool: string; label: string; outcome: string; summary: string }[];
  steps: string[];
  thoughts: number;
  error: string | null;
}
export interface Played {
  say: string;
  before: Doc;
  after: Doc;
  runs: PlayedRun[];
  undone?: true;
  calls: number;
  forced: number;
  usd: number;
  ms: number;
}

export interface Check {
  name: string;
  /** Worked out from plans and logs. Null when the case did not come up. */
  code?: (s: { t: Played[]; notes: Record<string, any>; lib: Lib }) => boolean | null;
  /** Or a question that a reader answers from the conversation with yes or no. */
  read?: string;
}
export type Lib = ReturnType<typeof libOf>;

export interface Scenario {
  id: number;
  name: string;
  world: WorldSpec;
  trip: TripSeed | null;
  /** What the traveler knows and has not said. For answers to questions. */
  card: string;
  /** What may not change without good reason. */
  keep: string;
  turns: Say[];
  checks: Check[];
}

/** What checks ask about a plan. */
export function libOf(shared: any) {
  const day = (doc: Doc, item: any) => doc.days.findIndex((d: any) => d.id === item.dayId) + 1;
  const visits = (doc: Doc) =>
    Object.values<any>(doc.items).filter((i) => i.type === 'activity' || i.type === 'food');
  const priceOf = (doc: Doc, item: any) => doc.bookings[item.bookingId ?? '']?.amountIdr ?? null;
  return {
    shared,
    day,
    visits,
    priceOf,
    on: (doc: Doc, n: number) => visits(doc).filter((i) => day(doc, i) === n),
    stays: (doc: Doc) => Object.values<any>(doc.items).filter((i) => i.type === 'stay'),
    filled: (doc: Doc) =>
      doc.days.filter((_: any, i: number) => visits(doc).some((v) => day(doc, v) === i + 1)).length,
    total: (doc: Doc) => shared.computeLedger(doc).projectedIdr as number,
    /** Days on which somebody has no bed after it. The last one needs none. */
    nightsWithoutStay: (doc: Doc) =>
      doc.days
        .slice(0, -1)
        .filter(
          (d: any) =>
            !Object.values<any>(doc.items).some(
              (i) => i.type === 'stay' && i.startDate <= d.date && i.endDate > d.date,
            ),
        ).length,
    /** Whether the traveler would see another plan. */
    changed: (a: Doc, b: Doc) => seen(a) !== seen(b),
    sameDay: (a: Doc, b: Doc, n: number) => dayOf(a, n) === dayOf(b, n),
    has: (doc: Doc, words: RegExp) =>
      Object.values<any>(doc.items).some((i) => words.test(i.label) || words.test(i.placeId ?? '')),
    find: (doc: Doc, words: RegExp) =>
      Object.values<any>(doc.items).filter(
        (i) => words.test(i.label) || words.test(i.placeId ?? ''),
      ),
    said: (turn: Played) =>
      turn.runs.map((r) => [r.headline, r.text, ...r.commentary].join('\n')).join('\n'),
    asked: (turn: Played) => turn.runs.some((r) => r.question),
    errors: (doc: Doc) =>
      shared
        .diagnoseTrip(doc, shared.emptyLiveContext('2027-01-02T03:00:00Z'))
        .filter((f: any) => f.severity === 'error').length,
  };
}
const dayOf = (doc: Doc, n: number) => {
  const { id } = doc.days[n - 1] ?? {};
  return JSON.stringify(
    Object.values<any>(doc.items)
      .filter((i) => i.dayId === id)
      .map((i) => [
        i.type,
        i.label,
        i.startTime,
        i.durationMin,
        i.placeId,
        doc.bookings[i.bookingId ?? '']?.amountIdr,
      ])
      .sort(),
  );
};
const seen = (doc: Doc) =>
  JSON.stringify([
    Object.entries<any>(doc.brief).map(([k, v]) => [k, v.value]),
    doc.days.map((d: any) => [d.date, d.transportMode]),
    Object.values<any>(doc.items)
      .map((i) => [
        i.id,
        i.type,
        i.label,
        i.dayId,
        i.startDate,
        i.startTime,
        i.endDate,
        i.durationMin,
        i.placeId,
        i.notes,
      ])
      .sort(),
    Object.values<any>(doc.bookings)
      .map((b) => [b.id, b.amountIdr, b.paymentStatus])
      .sort(),
    Object.values<any>(doc.legs)
      .map((l) => [l.id, l.mode])
      .sort(),
  ]);

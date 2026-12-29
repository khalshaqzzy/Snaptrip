import {
  addDays,
  airportBuffer,
  airportForCity,
  bookingOf,
  chooseOfferOps,
  airportZone,
  computeLedger,
  countryIn,
  dayIn,
  daysBetween,
  departures,
  deriveLegs,
  diagnoseTrip,
  formatIdr,
  fromInstant,
  isBooked,
  isGroundOnlyPair,
  itemsInDay,
  itemDurationMin,
  itemEnd,
  itemStart,
  LATE_LANDING,
  leaveBy,
  leaveFrom,
  legTiming,
  MINUTE_MS,
  moveOps,
  parseTripPrompt,
  placesIn,
  previewOps,
  retimeOps,
  ridesCost,
  rippleDay,
  slotInDay,
  payersOn,
  roomsFor,
  roomsOf,
  span,
  stayEstimateIdr,
  SnaptripError,
  timedItems,
  titleForDays,
  toInstant,
  type ApplyResult,
  type Blueprint,
  type CostSummary,
  type EphemeralLiveContext,
  type Item,
  type Offer,
  type StayOption,
  type RunEvent,
  type RunEventType,
  type RunScope,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { findBlueprintByDestination } from './blueprints.js';
import { idrRange, nightsOf, zoneName } from '../../format.js';
import { blueprintPlaceId } from './places.js';
import {
  asksAboutPlan,
  asksCost,
  asksForFlight,
  alsoIn,
  asksForLess,
  asksForMore,
  asksForOther,
  asksForStay,
  asksToMove,
  asksToBook,
  asksWeather,
  asksWhen,
  countIn,
  daysToFill,
  isQuestion,
  isThanks,
  namesCost,
  ownWords,
  partOfDay,
  plainRequest,
  plainWords,
  shiftBy,
  unwantedIn,
  swapIn,
  timeIn,
  tells,
  requestsIn,
  mealWish,
  needIn,
  wishIn,
  wantIn,
  withMonth,
  type TripFact,
  type Want,
  type Window,
} from './requests.js';
import type { ScenarioKey } from './state.js';
import { compareMockStays } from './travel.js';

export interface ScenarioApi {
  prompt: string;
  scope: RunScope | null;
  emit<T extends RunEventType>(type: T, data: Extract<RunEvent, { type: T }>['data']): void;
  /** Waits while sending a heartbeat whenever 8 seconds pass without an event. */
  wait(ms: number): Promise<void>;
  /** Reads the trip, which also moves the agent's base version forward. */
  read(): TripDocument;
  live(): EphemeralLiveContext;
  edit(ops: TripOp[]): ApplyResult;
  offers(status?: 'live' | 'down'): {
    status: 'live' | 'cached' | 'unavailable' | 'not_needed';
    offers: Offer[];
  };
  markChecked(itemId: string, reason?: string): void;
  setCheckingDays(dayIds: string[]): void;
  remixOriginalIds(): string[];
  /** The proposal the traveler asked to work around. */
  declined(): TripOp[];
  /** What was asked right before this message, if anything, and what that was an answer to. */
  lastQuestion(): { question: string; prompt: string } | null;
  /** Whether the message right before this one stopped the first draft. */
  unfinished(): boolean;
  /** Cost per person of the copied trip, by kind. */
  remixCosts(): CostSummary['byCategory'] | null;
  newId(): string;
  /** The next message that is written into this run. */
  nextMessage(): Promise<string>;
  keepInMind(text: string): void;
}

type Outcome = { message: string; suggestions: string[] };
type Scenario = (api: ScenarioApi) => Promise<Outcome>;

const dayText = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );
const done = (message: string, suggestions: string[] = []): Outcome => ({ message, suggestions });

async function tool(
  api: ScenarioApi,
  name: string,
  label: string,
  ms: number,
  summary: string,
  outcome: 'ok' | 'degraded' = 'ok',
) {
  const callId = api.newId();
  api.emit('tool.started', { callId, tool: name, label });
  await api.wait(ms);
  api.emit('tool.finished', { callId, tool: name, outcome, summary });
}

function firstItem(api: ScenarioApi): Item {
  const doc = api.read();
  const item = doc.days.flatMap((d) => itemsInDay(doc, d.id))[0] ?? itemsInDay(doc, null)[0];
  if (!item) throw new SnaptripError('VALIDATION', 'Add a stop to the trip first');
  return item;
}

const INDONESIAN_ZONES = new Set(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']);

const CITY_EXTRAS: Record<string, { type: 'activity' | 'food'; label: string; key: string }[]> = {
  bali: [
    { type: 'food', label: 'Slow bar coffee in Nyuh Kuning', key: 'nyuh-kuning-coffee' },
    { type: 'activity', label: 'Monkey Forest shaded walk', key: 'monkey-forest' },
    { type: 'food', label: 'Jimbaran sunset seafood grill', key: 'jimbaran-sunset' },
    { type: 'activity', label: 'Ubud contemporary craft gallery', key: 'ubud-gallery' },
    { type: 'food', label: 'Small-batch coffee roastery in Mas', key: 'mas-roastery' },
    { type: 'activity', label: 'Goa Gajah cave temple', key: 'goa-gajah' },
    { type: 'food', label: 'Duck lunch between the rice fields in Bedulu', key: 'bedulu-duck' },
    { type: 'activity', label: 'Sidemen valley morning walk', key: 'sidemen' },
    { type: 'food', label: 'Grilled fish lunch in Candidasa', key: 'candidasa-fish' },
    { type: 'activity', label: 'Penglipuran village lanes', key: 'penglipuran' },
    { type: 'food', label: 'Lunch with a view of Mount Batur', key: 'batur-lunch' },
    { type: 'activity', label: 'Tibumana waterfall', key: 'tibumana' },
    { type: 'food', label: 'Vegetable market lunch in Denpasar', key: 'denpasar-lunch' },
  ],
  yogyakarta: [
    { type: 'food', label: 'Kotabaru roastery coffee break', key: 'kotabaru-coffee' },
    { type: 'activity', label: 'Kotagede silver workshop lane', key: 'kotagede-silver' },
    { type: 'food', label: 'Alun-Alun evening street snacks', key: 'alun-alun-snacks' },
    { type: 'activity', label: 'Sonobudoyo museum of Javanese art', key: 'sonobudoyo' },
    { type: 'food', label: 'Filter coffee bar in Prawirotaman', key: 'prawirotaman-coffee' },
  ],
  singapore: [
    { type: 'food', label: 'Kaya toast and kopi stop', key: 'kopi-stop' },
    { type: 'activity', label: 'Fort Canning hill walk', key: 'fort-canning' },
    { type: 'food', label: 'Lau Pa Sat evening satay', key: 'lau-pa-sat' },
    { type: 'activity', label: 'Asian Civilisations Museum by the river', key: 'acm' },
    { type: 'food', label: 'Filter coffee roaster in Jalan Besar', key: 'jalan-besar-coffee' },
  ],
  lombok: [
    { type: 'activity', label: 'Mawun beach morning swim', key: 'mawun' },
    { type: 'food', label: 'Grilled fish lunch at Kuta market', key: 'kuta-fish' },
    { type: 'activity', label: 'Pink Beach boat trip', key: 'pink-beach' },
    { type: 'food', label: 'Seafood lunch on Gerupuk bay', key: 'gerupuk-seafood' },
    { type: 'activity', label: 'Senggigi coast viewpoint', key: 'senggigi-coast' },
    { type: 'food', label: 'Taliwang chicken lunch in Mataram', key: 'taliwang' },
    { type: 'activity', label: 'Benang Kelambu waterfall walk', key: 'benang-kelambu' },
  ],
  bandung: [
    { type: 'food', label: 'Coffee roastery on Jalan Riau', key: 'riau-roastery' },
    { type: 'activity', label: 'Dago Pakar forest overlook', key: 'dago-pakar' },
    { type: 'activity', label: 'Asian-African Conference museum', key: 'asia-africa-museum' },
    { type: 'food', label: 'Evening street food on Sudirman', key: 'sudirman-street-food' },
  ],
  tokyo: [
    { type: 'food', label: 'Kiyosumi neighbourhood espresso bar', key: 'kiyosumi-coffee' },
    { type: 'activity', label: 'Nezu museum garden walk', key: 'nezu-garden' },
    { type: 'activity', label: 'Shimokitazawa vintage shops', key: 'shimokitazawa' },
    { type: 'food', label: 'Soup curry lunch in Shimokitazawa', key: 'shimokita-curry' },
    { type: 'activity', label: 'Edo-Tokyo Open Air Architectural Museum', key: 'edo-open-air' },
    { type: 'food', label: 'Soba lunch near Jindaiji temple', key: 'jindaiji-soba' },
    { type: 'activity', label: 'Mori Art Museum in Roppongi', key: 'mori-art' },
    { type: 'food', label: 'Tonkatsu lunch in Aoyama', key: 'aoyama-tonkatsu' },
    { type: 'activity', label: 'Koishikawa Korakuen garden', key: 'korakuen' },
    { type: 'food', label: 'Curry and old bookshops in Jimbocho', key: 'jimbocho-curry' },
    { type: 'activity', label: 'Sumida river walk to Ryogoku', key: 'sumida-walk' },
    { type: 'food', label: 'Monjayaki lunch in Tsukishima', key: 'tsukishima-monja' },
  ],
  seoul: [
    { type: 'food', label: 'Euljiro alley coffee roaster', key: 'euljiro-coffee' },
    { type: 'activity', label: 'National Folk Museum of Korea', key: 'folk-museum' },
    { type: 'activity', label: 'Naksan section of the old city wall', key: 'naksan-wall' },
    { type: 'food', label: 'Kalguksu noodle lunch in Myeongdong', key: 'kalguksu' },
    { type: 'activity', label: 'Leeum Museum of Art in Hannam', key: 'leeum' },
    { type: 'food', label: 'Mung bean pancakes at Gwangjang market', key: 'gwangjang-pancakes' },
    { type: 'activity', label: 'Changdeokgung palace and its garden', key: 'changdeokgung' },
    { type: 'food', label: 'Handmade dumpling lunch in Bukchon', key: 'bukchon-dumplings' },
    { type: 'activity', label: 'Haneul Park hilltop grass trail', key: 'haneul-park' },
    { type: 'food', label: 'Bulgogi lunch in Mapo', key: 'mapo-bulgogi' },
  ],
};

function extraStopsForCity(city: string) {
  return (
    CITY_EXTRAS[city.trim().toLowerCase()] ?? [
      { type: 'food' as const, label: `Local roastery stop in ${city}`, key: 'local-coffee' },
      {
        type: 'activity' as const,
        label: `Evening neighbourhood walk in ${city}`,
        key: 'evening-walk',
      },
      { type: 'food' as const, label: `Local market dinner in ${city}`, key: 'market-dinner' },
    ]
  );
}

const travelersOf = (doc: TripDocument) => {
  const { adults, children, infants } = doc.brief.travelers.value;
  return adults + children + infants;
};

function roundTenK(n: number): number {
  return Math.max(10_000, Math.round(n / 10_000) * 10_000);
}

function emitPlan(
  api: ScenarioApi,
  labels: string[],
  activeIndex: number,
  doneBefore = activeIndex,
) {
  api.emit('plan', {
    steps: labels.map((label, i) => ({
      id: `step-${i}`,
      label,
      status: i < doneBefore ? 'done' : i === activeIndex ? 'active' : 'pending',
    })),
  });
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const total = Math.min(23 * 60 + 45, Math.max(0, h * 60 + m + minutes));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function buildFlightAndStayOps(
  api: ScenarioApi,
  doc: TripDocument,
  input: {
    origin: string;
    destination: string;
    groundOnly: boolean;
    flightAmountIdr: number;
    stayAmountIdr: number;
    checkIn: string;
    offer: Offer | null;
  },
): TripOp[] {
  const ops: TripOp[] = [];
  const firstDay = doc.days[0];
  const lastDay = doc.days.at(-1);
  if (!firstDay || !lastDay) return ops;

  if (!input.groundOnly) {
    const fromIata = input.offer?.outbound[0]?.from ?? airportForCity(input.origin) ?? 'CGK';
    const toIata = input.offer?.outbound.at(-1)?.to ?? airportForCity(input.destination) ?? 'DPS';
    const outDepTime = input.offer?.outbound[0]?.departTime ?? '07:50';
    const outArrTime = input.offer?.outbound.at(-1)?.arriveTime ?? '10:45';
    const outArrDate = input.offer?.outbound.at(-1)?.arriveDate ?? firstDay.date;
    const inDepTime = input.offer?.inbound[0]?.departTime ?? '18:10';
    const inArrTime = input.offer?.inbound.at(-1)?.arriveTime ?? '19:00';
    const inArrDate = input.offer?.inbound.at(-1)?.arriveDate ?? lastDay.date;
    const startZone = airportZone(fromIata) ?? 'Asia/Jakarta';
    const endZone = airportZone(toIata) ?? doc.brief.timeZone.value;
    const international = !(INDONESIAN_ZONES.has(startZone) && INDONESIAN_ZONES.has(endZone));

    const outId = api.newId();
    const inId = api.newId();
    const flightBookingId = api.newId();
    const carrier = input.offer?.outbound[0]?.carrier ?? 'Nusa Air';
    const outNum = input.offer?.outbound[0]?.number ?? 'NA104';
    const inNum = input.offer?.inbound[0]?.number ?? 'NA114';

    ops.push(
      {
        type: 'add_item',
        itemId: outId,
        dayId: firstDay.id,
        item: {
          type: 'flight',
          label: `${carrier} ${fromIata} → ${toIata}`,
          startDate: firstDay.date,
          startTime: outDepTime,
          startZone,
          endDate: outArrDate,
          endTime: outArrTime,
          endZone,
          flight: { from: fromIata, to: toIata, number: outNum, international },
        },
      },
      {
        type: 'add_item',
        itemId: inId,
        dayId: lastDay.id,
        item: {
          type: 'flight',
          label: `${carrier} ${toIata} → ${fromIata}`,
          startDate: lastDay.date,
          startTime: inDepTime,
          startZone: endZone,
          endDate: inArrDate,
          endTime: inArrTime,
          endZone: startZone,
          flight: { from: toIata, to: fromIata, number: inNum, international },
        },
      },
      {
        type: 'upsert_booking',
        bookingId: flightBookingId,
        patch: {
          title: `Round-trip flights (${fromIata}–${toIata})`,
          category: 'flight',
          ...(!input.offer && { amountIdr: input.flightAmountIdr }),
        },
        // The fare itself, so the comparison knows which one is in the plan.
        ...(input.offer && { offerRef: input.offer.offerRef }),
      },
      { type: 'link_booking', target: { kind: 'item', itemId: outId }, bookingId: flightBookingId },
      { type: 'link_booking', target: { kind: 'item', itemId: inId }, bookingId: flightBookingId },
    );
  }

  if (doc.days.length >= 2) {
    // A copied trip already says where it checks in.
    const known = itemsInDay(doc, firstDay.id).find((i) => i.type === 'stay');
    const draft = compareMockStays(input.destination)[0]!;
    const stayId = known?.id ?? api.newId();
    const stayBookingId = known?.bookingId ?? api.newId();
    if (known) {
      ops.push({
        type: 'update_item',
        itemId: stayId,
        patch: { startDate: firstDay.date, endDate: lastDay.date },
      });
    } else {
      ops.push({
        type: 'add_item',
        itemId: stayId,
        dayId: firstDay.id,
        item: {
          type: 'stay',
          // The simplest one of what “Compare stays” offers, so the plan and the list agree.
          label: draft.label,
          placeId: draft.placeId,
          startDate: firstDay.date,
          endDate: lastDay.date,
          startTime: input.checkIn,
          durationMin: 60,
        },
      });
    }
    ops.push(
      {
        type: 'upsert_booking',
        bookingId: stayBookingId,
        patch: {
          title: known?.label ?? draft.label,
          category: 'stay',
          amountIdr: input.stayAmountIdr,
        },
      },
      { type: 'link_booking', target: { kind: 'item', itemId: stayId }, bookingId: stayBookingId },
    );
  }

  return ops;
}

/** When a stop makes sense, going by its own name: nobody has breakfast at four. */
export function sensibleStart(label: string): [from: string, to: string] {
  if (/morning|breakfast|sunrise|toast/i.test(label)) return ['05:00', '11:00'];
  if (/brunch/i.test(label)) return ['09:00', '13:00'];
  if (/lunch/i.test(label)) return ['11:00', '14:30'];
  if (/sunset|afternoon/i.test(label)) return ['15:00', '18:30'];
  if (/dinner|evening|night|satay|barbecue/i.test(label)) return ['17:00', '21:00'];
  if (/coffee|roast|kopi|pour-over|espresso/i.test(label)) return ['07:30', '17:30'];
  return ['06:00', '20:30'];
}

const mockPlace = (city: string, key: string) =>
  `mock-${city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${key}`;

/**
 * The stops of every day. No stop comes back on another day: once the ideas run out, a day stays
 * free for the traveler to fill.
 */
function planStops(
  bp: Blueprint | null,
  destination: string,
  totalDays: number,
  /** When the flights land and leave, or null for a trip over land. */
  flies: { lands: string; leaves: string; abroad: boolean } | null,
  /** The first morning is spent on the way there. */
  byLand = false,
  /** An easy day has two or three stops. */
  mostStops = Infinity,
): {
  type: 'activity' | 'food' | 'transfer';
  label: string;
  startTime: string;
  durationMin: number;
  placeId: string;
}[][] {
  type Stop = ReturnType<typeof planStops>[number][number];
  const extras = extraStopsForCity(destination).map((e): Stop => ({
    type: e.type,
    label: e.label,
    startTime: '09:30',
    durationMin: 90,
    placeId: mockPlace(destination, e.key),
  }));
  const used = new Set<string>();
  const beaches = beachesOf(destination).map((b): Stop => ({
    type: 'activity',
    label: b.label,
    startTime: '09:30',
    durationMin: 90,
    placeId: mockPlace(destination, b.key),
  }));
  /** Something to see and something to eat, so a day is never two lunches. */
  const ideasFor = (used: ReadonlySet<string>) => {
    const left = [...extras, ...beaches].filter((e) => !used.has(nameOf(e.label)));
    const see = left.find((e) => e.type === 'activity');
    const eat = left.find((e) => e.type === 'food');
    return see && eat ? [see, eat] : left.slice(0, 2);
  };
  const days = Array.from({ length: totalDays }, (_, day) => {
    const raw = bp?.days[day]
      ? bp.days[day]!.stops.filter((s) => s.type !== 'stay').map((s): Stop => ({
          type: s.type as Stop['type'],
          label: s.label,
          startTime: s.startTime ?? '10:00',
          durationMin: s.durationMin ?? 90,
          placeId: blueprintPlaceId(bp.slug, s.key),
        }))
      : ideasFor(used);
    // After landing and checking in, and before leaving for the flight home.
    let cursor =
      day === 0 && byLand
        ? '11:00'
        : day === 0 && flies && totalDays === 1
          ? // Nobody checks in for a day, so it starts at the airport.
            addMinutes(flies.lands, flies.abroad ? 120 : 75)
          : day === 0 && flies
            ? ['15:30', addMinutes(flies.lands, flies.abroad ? 210 : 150)].sort().at(-1)!
            : '05:00';
    const last = day === totalDays - 1 && flies ? addMinutes(flies.leaves, -280) : '20:30';
    // Landing this late leaves time for the bed only.
    if (
      day === 0 &&
      flies &&
      flies.lands >= LATE_LANDING[flies.abroad ? 'international' : 'domestic']
    )
      return [];
    // A garden or a museum is closed by the time the bags are in the room.
    const dark = (s: Stop, at: string) =>
      day === 0 && s.type === 'activity' && at >= '18:00' && sensibleStart(s.label)[0] < '15:00';
    return raw
      .map((s) => ({ ...s, window: sensibleStart(s.label) }))
      .sort((a, b) => (a.window[0] < b.window[0] ? -1 : a.window[0] > b.window[0] ? 1 : 0))
      .sort((a, b) => (bp?.days[day] ? a.startTime.localeCompare(b.startTime) : 0))
      .flatMap(({ window, ...s }) => {
        const startTime = [s.startTime, cursor, window[0]].sort().at(-1)!;
        if (used.has(nameOf(s.label)) || startTime > window[1] || startTime > last) return [];
        if (flies && dark(s, startTime)) return [];
        used.add(nameOf(s.label));
        cursor = addMinutes(startTime, s.durationMin + 30);
        return [{ ...s, startTime }];
      })
      .slice(0, mostStops);
  });
  // One stop is not a day. A day that has something gets a second one, after it or before it.
  days.forEach((stops, day) => {
    const travels = flies && (day === 0 || day === totalDays - 1);
    if (stops.length !== 1 || travels) return;
    const only = stops[0]!;
    const end = addMinutes(only.startTime, only.durationMin + 45);
    for (const s of [...extras, ...beaches]) {
      if (used.has(nameOf(s.label))) continue;
      const window = sensibleStart(s.label);
      const later = [end, '12:30', window[0]].sort().at(-1)!;
      const earlier = ['10:00', window[0]].sort().at(-1)!;
      if (later <= window[1] && later <= '18:30') {
        stops.push({ ...s, startTime: later });
      } else if (earlier <= window[1] && addMinutes(earlier, 135) <= only.startTime) {
        stops.unshift({ ...s, startTime: earlier });
      } else continue;
      used.add(nameOf(s.label));
      break;
    }
  });
  return days;
}

/** How much a stop costs next to the others: a walk nothing, a proper meal twice a coffee. */
function priceWeight(type: string, label: string): number {
  if (type === 'food') {
    return /coffee|kopi|pour-over|roast|espresso|toast|snack|breakfast|pastr|filter/i.test(label)
      ? 1
      : /dinner|grill|seafood|barbecue|omakase/i.test(label)
        ? 3
        : 2;
  }
  if (type !== 'activity') return 0;
  if (/boat|snorkel|dive|jeep|cruise|cooking|class|spa/i.test(label)) return 6;
  return /walk|ridge|beach|market|street|stream|lane|shops|neighbo|square|viewpoint|overlook/i.test(
    label,
  )
    ? 0
    : 2;
}

/** Ops that price stops that have no price yet, sharing `poolIdr` by what each one is. */
function estimateOps(
  api: ScenarioApi,
  stops: { itemId: string; type: string; label: string }[],
  unitIdr: number,
): TripOp[] {
  return stops.flatMap(({ itemId, type, label }): TripOp[] => {
    const amountIdr = roundTenK(unitIdr * priceWeight(type, label));
    if (!amountIdr) return [];
    const bookingId = api.newId();
    return [
      {
        type: 'upsert_booking',
        bookingId,
        patch: { title: label, category: type === 'food' ? 'food' : 'activity', amountIdr },
      },
      { type: 'link_booking', target: { kind: 'item', itemId }, bookingId },
    ];
  });
}

const totalWeight = (stops: { type: string; label: string }[]) =>
  Math.max(
    1,
    stops.reduce((sum, s) => sum + priceWeight(s.type, s.label), 0),
  );

const VISITS = new Set<Item['type']>(['activity', 'food', 'transfer']);

/** "Day 5", "Days 5 to 9", "Days 2 and 5" */
function dayList(days: number[]): string {
  if (days.length === 1) return `Day ${days[0]}`;
  const run = days.length > 2 && days.at(-1)! - days[0]! === days.length - 1;
  return `Days ${run ? `${days[0]} to ${days.at(-1)}` : new Intl.ListFormat('en-GB').format(days.map(String))}`;
}

/** What the plan says about money, in the fewest words. */
/** What a request to book is about when the plan has no such thing, or null when it has. */
function notInPlan(doc: TripDocument, words: string): string | null {
  const has = (type: Item['type']) => Object.values(doc.items).some((i) => i.type === type);
  if (asksForFlight(words)) return has('flight') ? null : 'Your plan has no flight';
  return asksForStay(words) && !has('stay') ? 'Your plan has no stay' : null;
}

/** "Rp 16,8 jt", where the last rupiah does not matter. */
const shortAmount = (amount: number) =>
  amount < 999_500
    ? `Rp\u00a0${Math.max(1, Math.round(amount / 1000))}\u00a0rb`
    : `Rp\u00a0${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(amount / 1_000_000)}\u00a0jt`;

function budgetWords(
  doc: TripDocument,
  live?: EphemeralLiveContext,
): { over: number; text: string } {
  const { projectedIdr, remainingIdr } = computeLedger(doc);
  const rides = live && ridesCost(doc, live);
  const over = Math.max(0, -(remainingIdr ?? 0));
  return {
    over,
    text:
      remainingIdr === null
        ? `The estimate is ${formatIdr(projectedIdr)}.`
        : over
          ? `The estimate is ${formatIdr(projectedIdr)}, ${formatIdr(over)} more than you want to spend.`
          : `The estimate is ${formatIdr(projectedIdr)}, which leaves ${formatIdr(remainingIdr)} before rides.${rides && rides.maxIdr > remainingIdr ? ` Rides may cost ${idrRange(rides.minIdr, rides.maxIdr)}, so it is tight.` : ''}`,
  };
}

const KNOWN_FOR: Record<string, string> = {
  Bali: 'Temples, coffee and coast',
  Yogyakarta: 'Heritage and street food',
  Singapore: 'An easy city break by MRT',
  Tokyo: 'Small neighbourhoods and food',
  Kyoto: 'Temples and gardens',
  Osaka: 'Street food and nightlife',
  Seoul: 'Palaces, markets and cafes',
  Busan: 'Beaches and seafood',
  Lombok: 'Quiet beaches and Rinjani',
  Bandung: 'Highlands and coffee',
  Istanbul: 'Mosques, bazaars and ferries',
  Paris: 'Museums and long walks',
  Bangkok: 'Temples, canals and street food',
  London: 'Museums, parks and markets',
  'Kuala Lumpur': 'Food halls and city parks',
};

const JAVA = /jakarta|bogor|bandung|semarang|yogyakarta|solo|surabaya|malang/i;
/** Whether someone asked to go by train, car or bus where that is possible. */
const goesByLand = (prompt: string, origin: string, destination: string) =>
  /\b(by|naik|pakai|with a) (night )?(train|car|bus|kereta|mobil)\b/i.test(prompt) &&
  JAVA.test(origin) &&
  JAVA.test(destination);

const coldStart: Scenario = async (api) => {
  const existing = api.read();
  const answer = parseTripPrompt(api.prompt, Date.now());
  // The answer to "Where?" says only that. Days, people and budget were in the message before it.
  const asked = api.lastQuestion();
  const before = asked && parseTripPrompt(asked.prompt, Date.now());
  // Facts chosen in the form are settled. The message only repeats them and adds wishes, so a city
  // named in a wish is not where the trip goes.
  const chosen =
    existing.version === 0 && existing.brief.destinations.provenance === 'stated'
      ? existing.brief
      : null;
  const parsed = chosen
    ? {
        ...answer,
        destination: chosen.destinations.value[0] ?? null,
        others: [],
        tooLong: null,
        dates: chosen.dates.value ?? null,
        party: null,
        budgetIdr: chosen.targetBudgetIdr.value,
        origin: chosen.origin.value,
        days: chosen.dates.value
          ? daysBetween(chosen.dates.value.startDate, chosen.dates.value.endDate) + 1
          : answer.days,
      }
    : before
      ? {
          destination: answer.destination,
          others: answer.others,
          origin: answer.origin ?? before.origin,
          days: answer.days ?? before.days,
          dates: answer.dates ?? before.dates,
          tooLong: answer.tooLong ?? before.tooLong,
          around: answer.around ?? before.around,
          party: answer.party ?? before.party,
          budgetIdr: answer.budgetIdr ?? before.budgetIdr,
        }
      : answer;
  const settled = existing.brief.destinations.value[0] ?? null;
  // "Add a walk in Sayan" does not move a trip that is about Bali already.
  const heard =
    parsed.destination && settled && !chosen && !placesIn(api.prompt).includes(parsed.destination)
      ? null
      : parsed.destination;
  // A short answer to "Where?" is a place, also one that is not on the list.
  const named =
    !heard && before && !countryIn(api.prompt) && /^[\p{L}\s'’.-]{3,40}$/u.test(api.prompt.trim())
      ? parseTripPrompt(`Trip to ${api.prompt.trim()}`, Date.now()).destination
      : null;
  const destination = heard ?? named ?? settled;

  if (!destination) {
    await api.wait(250);
    const country = countryIn(api.prompt);
    const places = country?.places ?? ['Bali', 'Yogyakarta', 'Singapore', 'Tokyo'];
    api.emit('ask_user', {
      questionId: api.newId(),
      question: country ? `Where in ${country.name}?` : 'Where would you like to go?',
      choices: places.map((place) => ({
        id: place.toLowerCase().replaceAll(' ', '-'),
        label: place,
        detail: KNOWN_FOR[place] ?? null,
      })),
    });
    return done('Tell me a destination and I will draft your trip');
  }

  const bp = findBlueprintByDestination(destination);
  const dayCount =
    parsed.days ?? (existing.days.length > 0 ? existing.days.length : null) ?? bp?.days.length ?? 3;
  const startDefault =
    parsed.around ?? new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10);
  // "Make it 3 days" keeps the first day and moves the last one.
  const from = existing.brief.dates.value?.startDate ?? startDefault;
  const dates = parsed.dates ??
    (parsed.days === null ? existing.brief.dates.value : null) ?? {
      startDate: from,
      endDate: addDays(from, dayCount - 1),
    };
  const datesProvenance = parsed.dates
    ? 'stated'
    : existing.brief.dates.value
      ? existing.brief.dates.provenance
      : 'assumed';
  const origin = parsed.origin ?? existing.brief.origin.value ?? 'Jakarta';
  const originProvenance = parsed.origin
    ? 'stated'
    : existing.brief.origin.value
      ? existing.brief.origin.provenance
      : 'assumed';
  const party =
    parsed.party ??
    (existing.brief.travelers.provenance === 'stated'
      ? existing.brief.travelers.value
      : { adults: 2, children: 0, infants: 0 });
  // Infants sit on a lap and share a bed.
  const travelersCount = party.adults + party.children;
  const travelersProvenance = parsed.party
    ? 'stated'
    : existing.brief.travelers.provenance === 'stated'
      ? 'stated'
      : 'assumed';
  const budgetIdr = parsed.budgetIdr ?? existing.brief.targetBudgetIdr.value;
  const timeZone = bp?.timeZone ?? existing.brief.timeZone.value;

  const planLabels = [
    'Trip brief',
    'Travel and stay',
    ...Array.from({ length: dayCount }, (_, i) => `Day ${i + 1}`),
    'Check timing and budget',
  ];
  emitPlan(api, planLabels, 0);
  api.emit('thought.delta', {
    fresh: true,
    text: `**Setting up the trip brief**\n\nPlanning ${dayCount} days in ${destination} from ${origin} for ${travelersCount} ${travelersCount === 1 ? 'traveler' : 'travelers'}${budgetIdr ? ` within ${formatIdr(budgetIdr)}` : ''}, then checking transport, stay, and daily routes.`,
  });

  await api.wait(700);
  api.edit([
    {
      type: 'set_meta',
      patch: {
        title: {
          value: `${dayCount === 1 ? '1 day' : `${dayCount} days`} in ${destination}`,
          provenance: 'assumed',
        },
        destinations: {
          value: [destination],
          provenance: heard || named ? 'stated' : existing.brief.destinations.provenance,
        },
        origin: { value: origin, provenance: originProvenance },
        dates: { value: dates, provenance: datesProvenance },
        travelers: {
          value: party,
          provenance: travelersProvenance,
        },
        ...(budgetIdr !== null && {
          targetBudgetIdr: {
            value: budgetIdr,
            provenance: parsed.budgetIdr ? 'stated' : existing.brief.targetBudgetIdr.provenance,
          },
        }),
        ...(bp &&
          existing.brief.interests.provenance !== 'stated' && {
            interests: { value: [...bp.tags], provenance: 'assumed' },
          }),
        timeZone: { value: timeZone, provenance: 'assumed' },
      },
    },
  ]);

  const scaffold = api.read();
  const remainingDays = scaffold.days.map((d) => d.id);
  api.setCheckingDays(remainingDays);
  emitPlan(api, planLabels, 1);

  const groundOnly =
    isGroundOnlyPair(origin, destination) || goesByLand(api.prompt, origin, destination);
  const parallelTools: Promise<void>[] = [
    tool(
      api,
      'search_places',
      `Finding top spots in ${destination}`,
      1800,
      'Found places and hours',
    ),
    tool(api, 'web_research', `Checking local timing in ${destination}`, 2100, 'Read local tips'),
  ];
  if (!groundOnly) {
    parallelTools.unshift(
      tool(
        api,
        'search_flights',
        `Checking ${origin} to ${destination} flights for ${travelersCount + party.infants}`,
        2400,
        'Found 5 flight options',
      ),
    );
  }
  await Promise.all(parallelTools);

  const found = api.offers();
  if (!groundOnly && found.status !== 'not_needed') {
    api.emit('flight_offers', { offers: found.offers, source: found.status });
  }

  // Fares are real, so only the stay and the stops can follow the budget, and only so far.
  const nights = Math.max(1, scaffold.days.length - 1);
  const flightAmountIdr = groundOnly
    ? 0
    : (found.offers[0]?.amountIdr ?? 1_680_000 * travelersCount);
  const [out, home] = [found.offers[0]?.outbound.at(-1), found.offers[0]?.inbound[0]];
  const lands = out?.arriveTime ?? '10:45';
  const planned = planStops(
    bp,
    destination,
    scaffold.days.length,
    groundOnly
      ? null
      : {
          lands,
          leaves: home?.departTime ?? '18:10',
          abroad: !INDONESIAN_ZONES.has(timeZone),
        },
    groundOnly && origin.toLowerCase() !== destination.toLowerCase(),
    chosen?.pace.value === 'relaxed' ? 3 : Infinity,
  );
  // What one stop costs comes from the curated trip, however many days this one has.
  const usualUnit =
    ((bp?.byCategory.food ?? 700_000) + (bp?.byCategory.activity ?? 400_000)) /
    (bp ? totalWeight(bp.days.flatMap((d) => d.stops)) : 10);
  const rawExtras = usualUnit * travelersCount * totalWeight(planned.flat());
  const roomNights = nights * Math.max(1, Math.ceil(travelersCount / 2));
  const kind = compareMockStays(destination)[0]!;
  const rawStay = stayEstimateIdr(kind, 1, 1) * roomNights;
  const room = budgetIdr ? budgetIdr * 0.94 - flightAmountIdr : null;
  const scale = room === null ? 1 : Math.min(1.1, Math.max(0.55, room / (rawStay + rawExtras)));
  // The bed costs what the comparison says such a place costs, also when money is short.
  const nightly = Math.max(
    kind.nightlyMinIdr,
    Math.min(kind.nightlyMaxIdr, (rawStay * scale) / roomNights),
  );
  const stayAmountIdr = roundTenK(nightly * roomNights);
  const unitIdr = usualUnit * travelersCount * scale;

  await api.wait(900);
  // A first day on the road ends at the bed. After a flight the bags go there first.
  const evening = planned[0]?.at(-1);
  const checkIn =
    groundOnly && evening
      ? ['14:00', addMinutes(evening.startTime, evening.durationMin + 60)].sort().at(-1)!
      : '14:00';
  const baseOps = buildFlightAndStayOps(api, api.read(), {
    origin,
    destination,
    groundOnly,
    flightAmountIdr,
    stayAmountIdr,
    checkIn,
    offer: found.offers[0] ?? null,
  });
  if (baseOps.length) api.edit(baseOps);

  const days = api.read().days;
  for (const [i, day] of days.entries()) {
    emitPlan(api, planLabels, 2 + i);
    // A draft that was interrupted goes on after the days it already has.
    if (itemsInDay(api.read(), day.id).some((item) => VISITS.has(item.type))) {
      await api.wait(150);
      continue;
    }
    await api.wait(750);
    const there = new Set(Object.values(api.read().items).map((item) => item.label));
    const stops = (planned[i] ?? [])
      .filter((stop) => !there.has(stop.label))
      .map((stop) => ({ ...stop, itemId: api.newId() }));
    const ops: TripOp[] = [
      ...stops.map(({ itemId, ...item }): TripOp => ({
        type: 'add_item',
        itemId,
        dayId: day.id,
        item,
      })),
      ...estimateOps(api, stops, unitIdr),
    ];
    if (ops.length) api.edit(ops);
    api.setCheckingDays(days.slice(i + 1).map((d) => d.id));
  }

  emitPlan(api, planLabels, 2 + days.length);
  await tool(
    api,
    'compute_routes',
    'Checking travel times and opening hours',
    2200,
    'Times checked',
  );
  settle(api, true);
  // "Add a museum on day 2" to a plan that was stopped before it began: the plan, and the museum.
  const wish =
    !chosen &&
    existing.brief.destinations.value.length > 0 &&
    /\b(?:add|tambah(?:kan)?|include)\b/i.test(api.prompt) &&
    (wantIn(api.prompt) ?? ownWords(api.prompt));
  const added = wish
    ? await addStops(
        api,
        typeof wish === 'string' ? null : wish,
        namedDay(api.read(), api.prompt),
        destination,
      )
    : null;
  if (added) api.emit('text.delta', { text: '\n' });
  const finalDoc = api.read();
  const findings = diagnoseTrip(finalDoc, api.live());
  emitPlan(api, planLabels, planLabels.length, planLabels.length);
  await api.wait(600);

  const assumptions: string[] = [];
  if (originProvenance === 'assumed') assumptions.push(`departing from ${origin}`);
  if (datesProvenance === 'assumed') assumptions.push(`starting ${dayText(dates.startDate)}`);
  if (travelersProvenance === 'assumed')
    assumptions.push(`${travelersCount} ${travelersCount === 1 ? 'traveler' : 'travelers'}`);

  const money = budgetWords(finalDoc, api.live());
  api.emit('text.delta', { text: `${money.text} ` });
  if (groundOnly && origin.toLowerCase() !== destination.toLowerCase()) {
    api.emit('text.delta', {
      text: `The way from ${origin} and back is not in it yet. Add it as a stop when you have a ticket. `,
    });
  }
  if (assumptions.length) {
    api.emit('text.delta', {
      text: `I assumed ${new Intl.ListFormat('en-GB').format(assumptions)}. Change that in the trip details. `,
    });
  }
  if (parsed.tooLong) {
    api.emit('text.delta', {
      text: `I plan up to ${MOST_DAYS} days, so this is the first part of your ${parsed.tooLong}. `,
    });
  }
  const single = finalDoc.days.length === 1;
  const landsLate =
    !groundOnly && !visitsOn(finalDoc, finalDoc.days[0]!.id).some((i) => VISITS.has(i.type));
  if (landsLate) {
    api.emit('text.delta', {
      text: single
        ? `You land at ${lands} and fly home the same day, which leaves no time for a stop. `
        : `You land at ${lands}, so Day 1 is only the hotel. `,
    });
  }
  const free = freeDays(finalDoc);
  const elsewhere = parsed.others.length
    ? `I plan one place per trip, so start another one for ${new Intl.ListFormat('en-GB').format(parsed.others)}. `
    : '';
  if (free.length) {
    api.emit('text.delta', {
      text: `${dayList(free)} ${free.length > 1 ? 'are' : 'is'} still free. ${elsewhere}Tell me what you like and I fill ${free.length > 1 ? 'them' : 'it'}.`,
    });
  } else if (elsewhere) {
    api.emit('text.delta', { text: elsewhere });
  } else if (!(single && landsLate) && !findings.some((f) => f.severity !== 'info' && f.dayId)) {
    api.emit('text.delta', {
      text: `${single ? 'The day' : 'Every day'} fits, with time for the rides.`,
    });
  }

  const suggestions = [
    ...(money.over ? ['Bring it under budget'] : []),
    ...(free.length ? [`Fill ${dayList(free)}`] : []),
    ...(groundOnly ? [] : ['Compare flights']),
    ...(single ? [] : ['Compare stays']),
  ];
  const drafted = single ? 'Your day is drafted' : `Your ${days.length} days are drafted`;
  if (added) {
    return done(
      `${added.message}. The other days are planned too`,
      [...(added.suggestions ?? []), ...suggestions].slice(0, 2),
    );
  }
  return done(
    parsed.others.length
      ? `${destination} is planned, ${new Intl.ListFormat('en-GB').format(parsed.others)} ${parsed.others.length > 1 ? 'are' : 'is'} not`
      : money.over
        ? // The answer has the exact amount. This line is also a headline on a phone.
          `${single ? 'Day' : `${days.length} days`} drafted, ${shortAmount(money.over)} over`
        : free.length
          ? `${days.length - free.length} of your ${days.length} days are drafted`
          : drafted,
    suggestions.slice(0, 2),
  );
};

/** Leaves enough time for the flight home, and takes a car where a walk would eat the day. */
function settle(api: ScenarioApi, mayRemove: boolean, start?: TripDocument): void {
  // What does not fit waits in Ideas, once the plan is the traveler's. Never so much of it at once
  // that it would need their word first.
  const park = (item: Item | undefined): boolean => {
    if (!start || !item || !mayMove(api.read(), item)) return false;
    const { items } = api.read();
    const ids = Object.keys(start.items);
    const gone = ids.filter((id) => start.items[id]!.dayId && !items[id]?.dayId).length;
    if (gone + 1 > ids.length * 0.4) return false;
    const ops: TripOp[] = [{ type: 'move_item', itemId: item.id, dayId: null, afterItemId: null }];
    return api.edit(ops).status === 'applied';
  };
  for (let round = 0; round < (start ? 8 : 3); round++) {
    const doc = api.read();
    const missed = diagnoseTrip(doc, api.live()).find(
      (f) => f.code === 'FLIGHT_BUFFER_MISSED' && doc.items[f.itemIds[1]!]?.type === 'flight',
    );
    if (!missed) break;
    const [, hours, min] = /(?:(\d+) h ?)?(?:(\d+) min )?late/.exec(missed.message) ?? [];
    const late = Number(hours ?? 0) * 60 + Number(min ?? 0);
    const by = Math.ceil((late + 10) / 15) * 15;
    const visits = timedItems(doc, missed.dayId!).filter(
      (i) => i.type !== 'flight' && i.type !== 'stay',
    );
    const first = visits[0]?.startTime;
    if (!first) break;
    const earlier = visits.every((i) => !i.locked) && addMinutes(first, -by) >= '08:00';
    if (!earlier && !mayRemove) {
      if (park(visits.at(-1))) continue;
      break;
    }
    api.edit(
      earlier
        ? visits.map((i) => ({
            type: 'update_item' as const,
            itemId: i.id,
            patch: { startTime: addMinutes(i.startTime!, -by) },
          }))
        : [{ type: 'remove_item', itemId: visits.at(-1)!.id }],
    );
  }
  // After a late landing the day starts later, and what no longer fits is left out.
  for (let round = 0; round < 9; round++) {
    const doc = api.read();
    const clash = diagnoseTrip(doc, api.live()).find((f) => f.severity === 'error' && f.dayId);
    if (!clash) break;
    // A stop that would move to an hour its name does not suit is left out instead.
    const odd = clash.quickFix?.ops.find((op) => {
      if (op.type !== 'update_item' || !op.patch.startTime) return false;
      return op.patch.startTime > sensibleStart(doc.items[op.itemId]!.label)[1];
    });
    if (odd?.type === 'update_item' && mayRemove) {
      api.edit([{ type: 'remove_item', itemId: odd.itemId }]);
      continue;
    }
    if (clash.quickFix) {
      api.edit(clash.quickFix.ops);
      continue;
    }
    const loose = clash.itemIds.map((id) => doc.items[id]!).filter((i) => !i.locked);
    const stop = loose.findLast((i) => i.type !== 'flight' && i.type !== 'stay');
    if (!stop || !mayRemove) {
      if (park(stop)) continue;
      break;
    }
    api.edit([{ type: 'remove_item', itemId: stop.id }]);
  }
  // A first plan leaves no day with a ride that only just works.
  for (let round = 0; mayRemove && round < 6; round++) {
    const doc = api.read();
    const before = diagnoseTrip(doc, api.live()).filter((f) => f.severity !== 'info');
    const tight = before.find((f) => f.code === 'TIGHT_CONNECTION' && f.quickFix);
    if (!tight) break;
    api.edit(tight.quickFix!.ops);
    const after = diagnoseTrip(api.read(), api.live()).filter((f) => f.severity !== 'info');
    if (after.length < before.length) continue;
    // Nothing gained, so the times go back.
    api.edit(
      tight.quickFix!.ops.flatMap((op): TripOp[] =>
        op.type === 'update_item'
          ? [{ ...op, patch: { startTime: doc.items[op.itemId]!.startTime! } }]
          : [],
      ),
    );
    break;
  }
  const doc = api.read();
  const live = api.live();
  const walks = doc.days
    .flatMap((day) => deriveLegs(doc, day))
    .filter((l) => live.legs[l.id]?.mode === 'WALK' && (live.legs[l.id]?.durationMin ?? 0) > 30);
  if (walks.length) {
    api.edit(
      walks.map((l) => ({
        type: 'set_mode' as const,
        target: {
          scope: 'leg' as const,
          fromItemId: l.from.id,
          toItemId: l.to.id,
          mode: 'DRIVE' as const,
        },
      })),
    );
  }
}

const mayMove = (doc: TripDocument, item: Item) =>
  !item.locked && item.type !== 'flight' && !isBooked(bookingOf(doc, item));

/**
 * The first free time for a stop that suits it. The first day counts most: a tight ride there is
 * better than another day.
 */
function findRoom(
  api: ScenarioApi,
  item: Item,
  [first, ...rest]: TripDocument['days'],
  window?: Window,
): boolean {
  if (!first) return false;
  return (
    seek(api, item, [first], window, false) ||
    seek(api, item, [first], window, true) ||
    seek(api, item, rest, window, false) ||
    seek(api, item, rest, window, true)
  );
}

/** Tries one time after the other. When none works, the stop is back where it was. */
function seek(
  api: ScenarioApi,
  item: Item,
  days: TripDocument['days'],
  window: Window | undefined,
  tight: boolean,
): boolean {
  const doc = api.read();
  const sensible = sensibleStart(item.label);
  // A stop that suits any hour still does not start at six.
  const [from, to] = window ?? [sensible[0] === '06:00' ? '08:00' : sensible[0], sensible[1]];
  const length = itemDurationMin(item) ?? 60;
  const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  // What is already wrong is not this stop's doing. Anything new is.
  const { [item.id]: _, ...others } = doc.items;
  const known = new Set(
    diagnoseTrip({ ...doc, items: others }, api.live()).map((f) => `${f.code} ${f.dayId}`),
  );
  let tries = 0;
  for (const day of days) {
    const others = timedItems(doc, day.id).filter((i) => i.id !== item.id && i.type !== 'stay');
    const taken = others.map((i) => ({
      item: i,
      from: minute(i.startTime!) - (i.type === 'flight' ? 150 : 30),
      to: minute(i.startTime!) + (itemDurationMin(i) ?? 60) + (i.type === 'flight' ? 120 : 30),
    }));
    // A landing decides when its day starts, whatever else is planned on it.
    const lands = others.find((i) => i.type === 'flight' && day.id === doc.days[0]!.id);
    const first = lands ? minute(fromInstant(itemEnd(lands)!, lands.endZone).time) + 120 : 0;
    for (let at = Math.max(minute(from), Math.ceil(first / 30) * 30); at <= minute(to); at += 30) {
      if (taken.some((t) => t.item !== lands && at < t.to && at + length > t.from)) continue;
      if (++tries > 14) break;
      const startTime = addMinutes('00:00', at);
      const before = others.filter((i) => i.startTime! <= startTime).at(-1);
      api.edit([
        { type: 'move_item', itemId: item.id, dayId: day.id, afterItemId: before?.id ?? null },
        { type: 'update_item', itemId: item.id, patch: { startTime } },
      ]);
      const trouble = diagnoseTrip(api.read(), api.live()).some(
        (f) =>
          f.dayId === day.id &&
          (f.itemIds.includes(item.id)
            ? f.severity === 'error' ||
              f.code === 'CLOSES_SOON' ||
              (!tight && f.code === 'TIGHT_CONNECTION')
            : (f.severity === 'error' || (!tight && f.severity !== 'info')) &&
              !known.has(`${f.code} ${f.dayId}`)),
      );
      if (!trouble) return true;
    }
  }
  if (tries) {
    const home = itemsInDay(doc, item.dayId);
    const before = home[home.findIndex((i) => i.id === item.id) - 1];
    api.edit([
      { type: 'move_item', itemId: item.id, dayId: item.dayId, afterItemId: before?.id ?? null },
      ...(item.startTime
        ? [
            {
              type: 'update_item' as const,
              itemId: item.id,
              patch: { startTime: item.startTime },
            },
          ]
        : []),
    ]);
  }
  return false;
}

/** Gives one stop another time, another day or a place in Ideas. Says which. */
function relocate(api: ScenarioApi, item: Item, day: TripDocument['days'][number]): string {
  const { days } = api.read();
  const later = days.filter((d) => d.id !== day.id);
  const name = (id: string | null) => `Day ${days.findIndex((d) => d.id === id) + 1}`;
  if (findRoom(api, item, [day, ...later])) {
    const now = api.read().items[item.id]!;
    return now.dayId === day.id
      ? `${item.label} starts at ${now.startTime}`
      : `${item.label} is on ${name(now.dayId)} at ${now.startTime}`;
  }
  api.edit([{ type: 'move_item', itemId: item.id, dayId: null }]);
  return `${item.label} waits in Ideas, because no day has room for it`;
}

/** Solves what cannot work on a day by moving the free stops in the way. */
function relocateClashes(api: ScenarioApi, day: TripDocument['days'][number]): string[] {
  const said: string[] = [];
  for (let round = 0; round < 6; round++) {
    const doc = api.read();
    const clash = diagnoseTrip(doc, api.live()).find(
      (f) => f.dayId === day.id && f.severity === 'error',
    );
    const item = clash?.itemIds
      .map((id) => doc.items[id]!)
      .findLast((i) => VISITS.has(i.type) && mayMove(doc, i));
    if (!item) break;
    said.push(relocate(api, item, day));
  }
  return said;
}

/** Moves what overlaps or runs late. With nothing to move, takes out the longest detour. */
function fixTiming(api: ScenarioApi, days: TripDocument['days'], about?: Item): Outcome {
  const doc = api.read();
  const home = about && doc.days.find((d) => d.id === about.dayId);
  if (about && home && VISITS.has(about.type) && mayMove(doc, about)) {
    const said = relocate(api, about, home);
    const rest = relocateClashes(api, home);
    if (rest.length) api.emit('text.delta', { text: `${rest.join('. ')}.` });
    return done(said);
  }
  const ops: TripOp[] = [];
  const moved: string[] = [];
  let stuck: string | null = null;
  for (const day of days) {
    const free = new Set(itemsInDay(doc, day.id).flatMap((i) => (mayMove(doc, i) ? [i.id] : [])));
    const ripple = rippleDay(doc, api.live(), day.id, free);
    for (const op of ripple.ops) {
      if (op.type !== 'update_item') continue;
      ops.push(op);
      moved.push(`${doc.items[op.itemId]!.label} to ${op.patch.startTime}`);
    }
    const block = ripple.blockedBy && doc.items[ripple.blockedBy.itemId];
    if (block && ripple.blockedBy!.reason === 'locked') {
      stuck ??= `${block.label} is ${block.locked ? 'locked' : 'booked'}, so what comes before it has to end earlier or go.`;
    }
  }
  if (ops.length) {
    api.edit(ops);
    api.emit('text.delta', { text: `I moved ${new Intl.ListFormat('en-GB').format(moved)}. ` });
    const more = days.flatMap((day) => relocateClashes(api, day));
    if (more.length) api.emit('text.delta', { text: `${more.join('. ')}.` });
    const left = diagnoseTrip(api.read(), api.live()).some(
      (f) => f.severity === 'error' && days.some((d) => d.id === f.dayId),
    );
    if (left && stuck) api.emit('text.delta', { text: stuck });
    return done(left ? 'Moved what could move' : 'The timing works now');
  }
  const moves = days.flatMap((day) => relocateClashes(api, day));
  if (moves.length) {
    api.emit('text.delta', { text: `${moves.join('. ')}.` });
    return done('The timing works now');
  }
  if (stuck) {
    api.emit('text.delta', { text: stuck });
    return done('I could not solve this without you');
  }
  const open = diagnoseTrip(doc, api.live()).filter(
    (f) => f.severity !== 'info' && days.some((d) => d.id === f.dayId),
  );
  const easy = open.find((f) => f.quickFix);
  if (easy) {
    api.edit(easy.quickFix!.ops);
    api.emit('text.delta', { text: `${easy.message}. That is solved now.` });
    return done('The timing works now');
  }
  const long = open.find((f) => f.code === 'HIGH_COMMUTE_LOAD');
  const day = long && doc.days.find((d) => d.id === long.dayId);
  if (day) {
    const number = doc.days.indexOf(day) + 1;
    const road = () => {
      const now = api.read();
      const legs = deriveLegs(
        now,
        now.days.find((d) => d.id === day.id)!,
      );
      return legs.map((leg) => ({ leg, min: legTiming(leg, api.live()).travelMin ?? 0 }));
    };
    const legs = road();
    const detour = itemsInDay(doc, day.id)
      .filter((i) => VISITS.has(i.type) && mayMove(doc, i))
      .map((item) => ({
        item,
        min: legs
          .filter(({ leg }) => leg.from.id === item.id || leg.to.id === item.id)
          .reduce((sum, l) => sum + l.min, 0),
      }))
      .sort((a, b) => b.min - a.min)[0];
    if (detour) {
      const park = (item: Item): TripOp => ({ type: 'move_item', itemId: item.id, dayId: null });
      const travel = () => span(Math.round(road().reduce((sum, l) => sum + l.min, 0)));
      api.edit([park(detour.item)]);
      const rest = itemsInDay(api.read(), day.id).filter(
        (i) => VISITS.has(i.type) && mayMove(doc, i),
      );
      const still = diagnoseTrip(api.read(), api.live()).some((f) => f.id === long.id);
      // Less time on the road than at the stops, or the trip there is not worth it.
      const spent = rest.reduce((sum, i) => sum + (itemDurationMin(i) ?? 60), 0);
      const worth = road().reduce((sum, l) => sum + l.min, 0) <= spent;
      if ((!still && worth) || !rest.length) {
        api.emit('text.delta', {
          text: `${detour.item.label} was the longest detour. It is in Ideas now, and Day ${number} has about ${travel()} of travel.`,
        });
        return done(`Day ${number} has less travel`);
      }
      // The whole day is far away, so one stop fewer changes little.
      api.edit(rest.map(park));
      addIdeas(api, day, doc.brief.destinations.value[0] ?? '');
      const names = [detour.item, ...rest].map((i) => i.label);
      api.emit('text.delta', {
        text: `${new Intl.ListFormat('en-GB').format(names)} are far from your stay, so they are in Ideas now. I planned stops closer by, with about ${travel()} of travel.`,
      });
      return done(`Day ${number} stays closer to your stay`);
    }
    api.emit('text.delta', { text: 'Every stop that day is locked or booked, so I left them.' });
    return done('I could not solve this without you');
  }
  if (open[0]) {
    api.emit('text.delta', {
      text: `${open[0].message}. I found no time that day that works. Move it to another day, or take it out.`,
    });
    return done('I could not solve this without you');
  }
  api.emit('text.delta', { text: 'Nothing overlaps, and there is time for every ride.' });
  return done('The timing already works');
}

/** The same kind of meal, for less. */
function simplerMeal(doc: TripDocument, item: Item): string {
  const local = INDONESIAN_ZONES.has(doc.brief.timeZone.value);
  const at = item.startTime ?? '12:00';
  if (/coffee|kopi|roast|espresso|pour-over/i.test(item.label) && !/brunch|lunch/i.test(item.label))
    return local ? 'Kopi at a corner warung' : 'Coffee at a neighbourhood cafe';
  if (/breakfast|toast/i.test(item.label) || at < '10:30')
    return local ? 'Breakfast at a local warung' : 'Breakfast at a neighbourhood cafe';
  if (/dinner|evening|night/i.test(item.label) || at >= '17:00')
    return local ? 'Warung dinner nearby' : 'Simple local dinner nearby';
  return local ? 'Nasi campur at a warung' : 'Lunch at a food hall';
}

const SIMPLE_MEALS = new Set([
  ...['Kopi at a corner warung', 'Coffee at a neighbourhood cafe', 'Breakfast at a local warung'],
  ...['Breakfast at a neighbourhood cafe', 'Warung dinner nearby', 'Simple local dinner nearby'],
  ...['Nasi campur at a warung', 'Lunch at a food hall', 'Street food nearby'],
]);

/** Looks only at the stop or the day that was asked about. */
function cheaper(
  api: ScenarioApi,
  item: Item | undefined,
  day: { id: string } | undefined,
): Outcome {
  const doc = api.read();
  const where = item
    ? item.label
    : day
      ? `Day ${doc.days.findIndex((d) => d.id === day.id) + 1}`
      : null;
  const own = item && bookingOf(doc, item);
  if (item && own?.priceSource === 'user_edited') {
    const label = simplerMeal(doc, item);
    if (item.type !== 'food' || own.amountIdr === null) {
      api.emit('text.delta', { text: `You entered the price of ${item.label}, so I left it.` });
      return done('That price is yours');
    }
    api.emit('ask_user', {
      questionId: api.newId(),
      question: `You entered the price of ${item.label}. Look for a cheaper place anyway?`,
      choices: [
        { id: 'simple', label, detail: 'Your price stays until you change it' },
        { id: 'hall', label: 'Street food nearby', detail: 'Your price stays until you change it' },
      ],
    });
    return done('That price is yours');
  }
  const stay = Object.values(doc.items).find((i) => i.type === 'stay');
  const stayOpen = stay !== undefined && !isBooked(bookingOf(doc, stay));
  const taken = new Set(Object.values(doc.items).map((i) => i.label));
  const meals = Object.values(doc.items)
    .filter((i) => (item ? i.id === item.id : !day || i.dayId === day.id))
    .flatMap((i) => {
      const booking = bookingOf(doc, i);
      const open =
        i.type === 'food' &&
        !i.locked &&
        booking?.priceSource === 'ai_estimate' &&
        booking.paymentStatus === 'unbooked';
      return open && booking.amountIdr ? [{ item: i, booking, own: booking.amountIdr }] : [];
    })
    .sort((a, b) => b.own - a.own)
    // A meal that made way before is as simple as it gets.
    .filter((m) => !SIMPLE_MEALS.has(m.item.label))
    .filter((m) => !taken.has(simplerMeal(doc, m.item)))
    .filter(
      (m, i, all) =>
        all.findIndex((o) => simplerMeal(doc, o.item) === simplerMeal(doc, m.item)) === i,
    )
    .slice(0, 2);
  if (!meals.length) {
    api.emit('text.delta', {
      text: where
        ? `I found nothing cheaper for ${where} that is still the same kind of stop.`
        : [...taken].some((label) => SIMPLE_MEALS.has(label))
          ? `Your meals are at the simple end already. ${stayOpen ? 'The stay is where you can still save.' : 'I leave what you booked or priced alone.'}`
          : stayOpen
            ? 'The other prices are yours or paid. The stay is where you can still save.'
            : 'Your stay is booked, and the other prices are yours or paid. I leave those alone.',
    });
    return done('Nothing to make cheaper on my own', stayOpen && !item ? ['Compare stays'] : []);
  }
  const saved = meals.reduce((sum, m) => sum + m.own - roundTenK(m.own * 0.45), 0);
  api.edit(
    meals.flatMap(({ item: meal, booking, own: price }): TripOp[] => {
      const label = simplerMeal(doc, meal);
      return [
        { type: 'update_item', itemId: meal.id, patch: { label, placeId: null } },
        {
          type: 'upsert_booking',
          bookingId: booking.id,
          patch: { title: label, amountIdr: roundTenK(price * 0.45) },
        },
      ];
    }),
  );
  // Another place is another ride.
  settle(api, false);
  api.emit('text.delta', {
    text: `${meals.map((m) => m.item.label).join(' and ')} made way for something simpler. ${budgetWords(api.read()).text}`,
  });
  return done(
    `Saved ${formatIdr(saved)} on ${meals.length > 1 ? 'meals' : 'this meal'}`,
    stayOpen && !item ? ['Compare stays'] : [],
  );
}

const ANYWHERE: { type: 'activity' | 'food'; label: string; key: string }[] = [
  { type: 'activity', label: 'Old town walk', key: 'old-town' },
  { type: 'food', label: 'Lunch at the covered market', key: 'covered-market' },
  { type: 'activity', label: 'City museum', key: 'city-museum' },
  { type: 'activity', label: 'Park and viewpoint walk', key: 'park-view' },
  { type: 'food', label: 'Lunch in a local neighbourhood', key: 'local-lunch' },
  { type: 'activity', label: 'Craft and design shops', key: 'design-shops' },
  { type: 'food', label: 'Lunch near your stay', key: 'stay-lunch' },
  { type: 'activity', label: 'Morning at the local market', key: 'morning-market' },
  { type: 'food', label: 'Lunch at a family-run place', key: 'family-lunch' },
  { type: 'activity', label: 'Garden and heritage houses walk', key: 'garden-walk' },
];

/** Up to two stops the trip does not have yet, after whatever is already on that day. */
function addIdeas(api: ScenarioApi, day: { id: string }, destination: string): string[] {
  const doc = api.read();
  const fixed = timedItems(doc, day.id);
  const landing = fixed.findLast((i) => i.type === 'flight' && day.id === doc.days[0]?.id);
  const legs = deriveLegs(
    doc,
    doc.days.find((d) => d.id === day.id)!,
  );
  const free =
    landing && Math.max(...[...departures(legs, api.live()).values()].map((v) => v ?? 0));
  // A day that ends at the airport has lunch early and nothing after it.
  const leaves = fixed.some((i) => i.type === 'flight' && i !== landing);
  const lunch = leaves ? '12:00' : '12:30';
  const from = free ? addMinutes(fromInstant(free, landing.endZone).time, 30) : '10:00';
  const has = new Set(Object.values(doc.items).map((i) => i.label));
  const pool = [...extraStopsForCity(destination), ...ANYWHERE].filter((s) => !has.has(s.label));
  const stops = [
    {
      stop: pool.find((s) => s.type === 'activity' && sensibleStart(s.label)[0] < '10:00'),
      at: '10:00',
    },
    {
      stop: pool.find((s) => {
        const [opens, closes] = sensibleStart(s.label);
        return s.type === 'food' && closes >= lunch && (!leaves || opens <= lunch);
      }),
      at: lunch,
    },
  ].flatMap(({ stop, at }) => {
    if (!stop) return [];
    const startTime = [at, sensibleStart(stop.label)[0]].sort().at(-1)!;
    return startTime < from ? [] : [{ ...stop, startTime, itemId: api.newId() }];
  });
  if (landing && !stops.length && from <= '19:30') {
    const startTime = [from, '17:00'].sort().at(-1)!;
    const dinner = pool.find((s) => {
      const [opens, closes] = sensibleStart(s.label);
      return s.type === 'food' && opens >= '15:00' && closes >= startTime;
    });
    if (dinner) {
      stops.push({
        ...dinner,
        startTime,
        itemId: api.newId(),
      });
    }
  }
  if (!stops.length) return [];
  api.edit([
    ...stops.map(({ itemId, type, label, startTime, key }): TripOp => ({
      type: 'add_item',
      itemId,
      dayId: day.id,
      item: { type, label, startTime, durationMin: 90, placeId: mockPlace(destination, key) },
    })),
    ...estimateOps(api, stops, 45_000 * travelersOf(doc)),
  ]);
  return stops.map((s) => s.label);
}

async function fillDays(
  api: ScenarioApi,
  days: TripDocument['days'],
  destination: string,
): Promise<Outcome> {
  const number = (id: string) => api.read().days.findIndex((d) => d.id === id) + 1;
  const filled: number[] = [];
  const left: number[] = [];
  const said: string[] = [];
  for (const day of days) {
    const added = addIdeas(api, day, destination);
    if (!added.length) {
      left.push(number(day.id));
      continue;
    }
    filled.push(number(day.id));
    said.push(`${days.length > 1 ? `Day ${number(day.id)}: ` : ''}${added.join(' and ')}`);
  }
  if (!filled.length) {
    const flies = days.some((d) => itemsInDay(api.read(), d.id).some((i) => i.type === 'flight'));
    api.emit('text.delta', {
      text: flies
        ? 'The flight takes most of this day. I would keep the rest of it free.'
        : 'Tell me what you feel like, and I look for it.',
    });
    return done(
      flies
        ? `${dayList(left)} is best left free`
        : `I have no new ideas for ${left.length > 1 ? 'these days' : 'this day'}`,
    );
  }
  await tool(api, 'compute_routes', 'Checking the rides', 500, 'Checked the rides');
  settle(api, false);
  api.emit('text.delta', {
    text:
      days.length > 1
        ? `${said.join('\n')}\n${left.length ? `I have no new ideas for ${dayList(left)}. Tell me what you feel like.` : 'There is time for every ride.'}`
        : `${said[0]}, with time for the rides.`,
  });
  const free = freeDays(api.read()).filter((n) => !left.includes(n));
  return done(
    `${dayList(filled)} ${filled.length > 1 ? 'have' : 'has'} a plan`,
    free.length ? [`Fill ${dayList(free)}`] : [],
  );
}

/** Days with nothing but a bed, by number. */
const freeDays = (doc: TripDocument) =>
  doc.days.flatMap((d, i) =>
    itemsInDay(doc, d.id).every((item) => item.type === 'stay') ? [i + 1] : [],
  );

/** Another place to sleep is a choice between real places, so it ends in the comparison. */
async function otherStay(api: ScenarioApi): Promise<Outcome> {
  const doc = api.read();
  const stay = Object.values(doc.items).find((i) => i.type === 'stay');
  await api.wait(300);
  if (!stay) {
    api.emit('text.delta', { text: 'Add one to a day, and I compare places for it.' });
    return done('Your plan has no stay yet');
  }
  if (!mayMove(doc, stay)) {
    api.emit('text.delta', {
      text: `${stay.label} is ${stay.locked && !isBooked(bookingOf(doc, stay)) ? 'locked. Unlock it' : 'booked. Cancel it on the booking site'} first, then I compare other places.`,
    });
    return done('I left your stay as it is');
  }
  if (!asksForLess(api.prompt)) {
    api.emit('text.delta', { text: `${stay.label} is in your plan now.` });
    return done('Compare the places that fit your days', ['Compare stays']);
  }
  await tool(api, 'search_places', 'Comparing places to stay', 700, 'Compared stays');
  const booking = bookingOf(doc, stay);
  const nights = Math.max(1, nightsOf(stay));
  const price = (o: StayOption) => stayEstimateIdr(o, nights, roomsOf(doc, stay));
  const best = compareMockStays(doc.brief.destinations.value[0] ?? null)
    .filter((o) => o.label !== stay.label)
    .sort((a, b) => price(a) - price(b))[0];
  if (
    !best ||
    !booking ||
    booking.priceSource === 'user_edited' ||
    price(best) >= (booking.amountIdr ?? 0)
  ) {
    api.emit('text.delta', { text: `I found nothing of this kind for less than ${stay.label}.` });
    return done('Your stay is the cheapest I know', ['Compare stays']);
  }
  api.edit([
    { type: 'update_item', itemId: stay.id, patch: { label: best.label, placeId: best.placeId } },
    {
      type: 'upsert_booking',
      bookingId: booking.id,
      patch: { title: best.label, amountIdr: price(best) },
    },
  ]);
  // Other rides start and end the days now.
  settle(api, false);
  api.emit('text.delta', {
    text: `You stay at ${best.label} instead of ${stay.label}. ${budgetWords(api.read()).text}`,
  });
  return done(`Saved ${formatIdr((booking.amountIdr ?? 0) - price(best))} on your stay`, [
    'Compare stays',
  ]);
}

async function otherFlight(api: ScenarioApi): Promise<Outcome> {
  const doc = api.read();
  const flight = Object.values(doc.items).find((i) => i.type === 'flight');
  await api.wait(300);
  if (flight && isBooked(bookingOf(doc, flight))) {
    api.emit('text.delta', {
      text: 'Change it with the airline first, then add the new booking file.',
    });
    return done('Your flight is booked, so I left it');
  }
  if (flight?.locked) {
    api.emit('text.delta', { text: 'Unlock it in the plan, and I compare the others.' });
    return done('You locked your flight, so I left it');
  }
  api.emit('text.delta', { text: 'Every fare shows what it changes in your plan.' });
  return done('Pick the flight that suits you', ['Compare flights']);
}

interface Found {
  type: 'activity' | 'food';
  label: string;
  placeId: string | null;
}
/** Known by name, but only looked for when somebody asks. */
const BEACHES: Record<string, string[]> = {
  bali: ['Sanur beach morning swim', 'Jimbaran beach sunset walk', 'Padang Padang beach'],
  lombok: ['Tanjung Aan beach', 'Selong Belanak beach', 'Mawun beach', 'Seger beach'],
  singapore: ['Palawan beach on Sentosa', 'East Coast Park beach walk'],
  yogyakarta: ['Parangtritis beach', 'Indrayanti beach'],
};

/** "Tanjung Aan bay swim" and "Tanjung Aan beach" are one place. */
const nameOf = (label: string) => label.toLowerCase().split(' ').slice(0, 2).join(' ');

const beachesOf = (city: string) =>
  (BEACHES[city.trim().toLowerCase()] ?? []).map((label) => ({
    type: 'activity' as const,
    label,
    key: label.toLowerCase().replaceAll(' ', '-'),
  }));

/** Places the trip does not have yet: from curated trips, then the ones known for the city. */
function placesFor(doc: TripDocument, destination: string): Found[] {
  const bp = findBlueprintByDestination(destination);
  const has = new Set(Object.values(doc.items).map((i) => nameOf(i.label)));
  return [
    ...(bp?.days.flatMap((d) =>
      d.stops.flatMap((s): Found[] =>
        s.type === 'activity' || s.type === 'food'
          ? [{ type: s.type, label: s.label, placeId: blueprintPlaceId(bp.slug, s.key) }]
          : [],
      ),
    ) ?? []),
    ...[...extraStopsForCity(destination), ...beachesOf(destination), ...ANYWHERE].map(
      ({ type, label, key }) => ({ type, label, placeId: mockPlace(destination, key) }),
    ),
  ].filter((s) => !has.has(nameOf(s.label)));
}

/** Adds what was asked for, as many as fit, and says so when that is less. */
async function addStops(
  api: ScenarioApi,
  want: Want | null,
  askedDay: TripDocument['days'][number] | undefined,
  destination: string,
): Promise<Outcome> {
  const doc = api.read();
  if (!doc.days.length) {
    api.emit('text.delta', { text: 'Set trip dates first so I can place the new stop on a day.' });
    return done('Add dates first');
  }
  if (!want && asksForStay(api.prompt)) {
    const stay = Object.values(doc.items).find((i) => i.type === 'stay');
    if (stay) {
      api.emit('text.delta', { text: `You sleep at ${stay.label}.` });
      return done('Your plan has a stay already', mayMove(doc, stay) ? ['Compare stays'] : []);
    }
  }
  await tool(api, 'search_places', `Looking for a spot in ${destination}`, 500, 'Found an idea');
  // One wish at a time. The other one is said and offered instead of dropped.
  const other = want && alsoIn(api.prompt, want);
  const more = other
    ? [`Add a ${other.one}${askedDay ? ` on Day ${doc.days.indexOf(askedDay) + 1}` : ''}`]
    : [];
  const left = other ? ` The ${other.one} is not in yet.` : '';
  const part = partOfDay(api.prompt);
  const time = timeIn(api.prompt);
  const count = want ? countIn(api.prompt) : 1;
  const known = placesFor(doc, destination);
  // "A ramen dinner" is not any dinner.
  const dish = mealWish(api.prompt);
  const fitting = want
    ? known
        .filter((s) => (!want.type || s.type === want.type) && want.fits.test(s.label))
        // "Grilled fish lunch" is no dinner, whatever is on the grill.
        .filter((s) => !want.window || sensibleStart(s.label)[1] > want.window[0])
        .filter((s) => !dish || s.label.toLowerCase().includes(dish.split(' ')[0]!))
    : known;
  // Without a place left for it, the stop goes in under its plain name and the traveler picks where.
  const own = want
    ? fitting.length
      ? null
      : dish
        ? dish.charAt(0).toUpperCase() + dish.slice(1)
        : want.one.charAt(0).toUpperCase() + want.one.slice(1)
    : ownWords(api.prompt);
  const twice =
    dish &&
    own &&
    Object.values(doc.items).find((i) => i.label === own && (!askedDay || i.dayId === askedDay.id));
  if (twice) {
    const day = doc.days.findIndex((d) => d.id === twice.dayId) + 1;
    api.emit('text.delta', { text: 'Name another dish, or move this one to another day.' });
    return done(`${own} is ${day ? `on Day ${day}` : 'in Ideas'} already`);
  }
  const chosen: Found[] = own
    ? [
        known.find((s) => s.label.toLowerCase() === own.toLowerCase()) ?? {
          type: want?.type ?? 'activity',
          label: own,
          placeId: null,
        },
      ]
    : fitting.slice(0, count);
  if (!chosen.length) {
    api.emit('text.delta', { text: 'Tell me what you feel like, and I look for it.' });
    return done('I have no new ideas');
  }
  // An hour that was named counts most, then the part of the day, then what the stop is.
  const window: Window | undefined = time ? [time, time] : (part?.window ?? want?.window);
  const targetDay =
    askedDay ??
    [...doc.days].sort((a, b) => visitsOn(doc, a.id).length - visitsOn(doc, b.id).length)[0]!;
  const added: Item[] = [];
  let checked = false;
  for (const stop of chosen) {
    const itemId = api.newId();
    const wrong = new Set(diagnoseTrip(api.read(), api.live()).map((f) => f.id));
    const flightHome = (i: Item) => i.type === 'flight' && targetDay.id === doc.days.at(-1)?.id;
    const before = timedItems(api.read(), targetDay.id)
      .filter((i) => !flightHome(i))
      .at(-1);
    const free = before && (leaveFrom(before) ?? itemStart(before));
    const startTime =
      window?.[0] ?? (free ? addMinutes(fromInstant(free, before.endZone).time, 45) : '10:00');
    api.edit([
      {
        type: 'add_item',
        itemId,
        dayId: targetDay.id,
        item: { ...stop, startTime, durationMin: 75 },
      },
      // What the traveler thought of has no price here.
      ...(own ? [] : estimateOps(api, [{ itemId, ...stop }], 45_000 * travelersOf(doc))),
    ]);
    if (!checked)
      await tool(api, 'compute_routes', 'Checking the ride there', 500, 'Checked the ride');
    checked = true;
    const leg = deriveLegs(api.read(), targetDay).find((l) => l.to.id === itemId);
    const ride = leg && legTiming(leg, api.live()).travelMin;
    if (!window && free && ride) {
      // A quarter of an hour to spare, on a round quarter.
      const { time: from } = fromInstant(free + (ride + 15) * 60_000, before.endZone);
      const fits = addMinutes(from, (15 - (Number(from.slice(3)) % 15)) % 15);
      if (fits !== startTime) {
        api.edit([{ type: 'update_item', itemId, patch: { startTime: fits } }]);
      }
    }
    const placed = api.read().items[itemId]!;
    const [earliest, latest] = window ?? sensibleStart(placed.label);
    const trouble = diagnoseTrip(api.read(), api.live()).some(
      (f) =>
        (f.severity !== 'info' && f.itemIds.includes(itemId)) ||
        // Nor may it make the traveler late for what comes after it.
        (f.severity === 'error' && !wrong.has(f.id)),
    );
    if (trouble || placed.startTime! > latest || placed.startTime! < earliest) {
      const rest = doc.days.filter((d) => d.id !== targetDay.id);
      const days = count > 1 && askedDay ? [targetDay] : [targetDay, ...rest];
      if (!findRoom(api, placed, days, window) && !(part && findRoom(api, placed, days))) {
        api.edit([{ type: 'remove_item', itemId }]);
        continue;
      }
    }
    added.push(api.read().items[itemId]!);
  }
  const now = api.read();
  const dayOf = (i: Item) => now.days.findIndex((d) => d.id === i.dayId) + 1;
  if (!added.length) {
    const label = chosen[0]!.label;
    const itemId = api.newId();
    api.edit([{ type: 'add_item', itemId, dayId: null, item: { ...chosen[0]! } }]);
    api.emit('text.delta', {
      text: `${time ? `Nothing can start at ${time} without moving something else` : askedDay ? `Day ${doc.days.indexOf(askedDay) + 1} is full` : 'Every day is full'}, so it waits in Ideas.${left}`,
    });
    return done(`Found ${label}, but no time for it`, more);
  }
  if (added.length === 1 && count === 1) {
    const there = added[0]!;
    const ahead = timedItems(now, there.dayId!)
      .filter((i) => i.startTime! < there.startTime!)
      .at(-1);
    const elsewhere = askedDay && there.dayId !== askedDay.id;
    const late = diagnoseTrip(now, api.live()).some(
      (f) => f.severity !== 'info' && f.itemIds.includes(there.id),
    );
    const missed = part && (there.startTime! < part.window[0] || there.startTime! > part.window[1]);
    api.emit('text.delta', {
      text: `${elsewhere ? `Day ${doc.days.indexOf(askedDay) + 1} has no good time for it. ` : missed ? `Nothing was free ${part.said}. ` : ''}It is on Day ${dayOf(there)} at ${there.startTime}${ahead ? `, after ${ahead.label}` : ''}${there.placeId && !late ? ', with time for the ride' : ''}.${there.placeId ? '' : ' Open it to set the place, so the ride is counted.'}${left}`,
    });
    return done(
      elsewhere
        ? `Added ${there.label} on Day ${dayOf(there)} instead`
        : missed
          ? `Added ${there.label}, but not ${part.said}`
          : `Added ${there.label}`,
      more,
    );
  }
  const where = askedDay ? ` on Day ${doc.days.indexOf(askedDay) + 1}` : '';
  api.emit('text.delta', {
    text:
      added.length < count
        ? chosen.length < count
          ? `I know no more ${want!.many} in ${destination} that are not in your plan.`
          : 'There is no time for more without moving something else.'
        : 'There is time for every ride.',
  });
  return done(
    added.length < count
      ? `Added ${added.length} of ${count} ${want!.many}${where}`
      : `Added ${count} ${want!.many}${where}`,
  );
}

const AREAS = new Set(['Ubud', 'Sanur']);

/** Looks for a stay in another area, unless the one in the plan is booked. */
async function stayIn(api: ScenarioApi, area: string): Promise<Outcome> {
  const doc = api.read();
  const stay = Object.values(doc.items).find((i) => i.type === 'stay');
  await tool(api, 'search_places', `Looking for stays in ${area}`, 700, 'Compared stays');
  if (!stay || !mayMove(doc, stay)) {
    api.emit('text.delta', {
      text: stay
        ? `${stay.label} is booked or locked, so I left it. Cancel or unlock it first, then I look in ${area}.`
        : `Your plan has no stay yet. Add one and I look in ${area}.`,
    });
    return done('Your stay is as it was');
  }
  const nights = Math.max(1, nightsOf(stay));
  const place = compareMockStays(doc.brief.destinations.value[0] ?? null).find((o) =>
    o.area.includes(area),
  );
  if (!place) {
    api.emit('text.delta', { text: `I know no place in ${area} for these nights.` });
    return done('Your stay is as it was', ['Compare stays']);
  }
  const booking = bookingOf(doc, stay);
  const amountIdr = stayEstimateIdr(place, nights, roomsOf(doc, stay));
  api.edit([
    { type: 'update_item', itemId: stay.id, patch: { label: place.label, placeId: place.placeId } },
    ...(booking && booking.priceSource !== 'user_edited'
      ? [
          {
            type: 'upsert_booking' as const,
            bookingId: booking.id,
            patch: { title: place.label, amountIdr },
          },
        ]
      : []),
  ]);
  settle(api, false);
  api.emit('text.delta', { text: `${place.label}. ${budgetWords(api.read()).text}` });
  return done(`You now stay in ${area}`, ['Compare stays']);
}

/** Stops with a roof, going by their names. */
const INDOORS =
  /gallery|museum|coffee|caf[eé]|roast|kopi|espresso|market|class|workshop|tasting|kitchen|library|lunch|dinner|noodle|ramen/i;

const ASKING =
  /^(remove|delete|drop|skip|move|shift|please|hapus|buang|pindah|pindahkan|from|with|that|this|stop|plan|want|find|something|instead)$/;

const isVisit = (item: Item) => item.type !== 'note' && item.type !== 'stay';
const visitsOn = (doc: TripDocument, dayId: string) => itemsInDay(doc, dayId).filter(isVisit);
const busiestDay = (doc: TripDocument) =>
  [...doc.days].sort((a, b) => visitsOn(doc, b.id).length - visitsOn(doc, a.id).length)[0];

/** The stops a message can mean: by the whole name, by the meal, else by the words that set them apart. */
function namedStops(doc: TripDocument, words: string): Item[] {
  const said = words.toLowerCase();
  // "The last stop on day 1"
  const place =
    /\b(first|last|pertama|terakhir)\b(?= (?:stop|thing|place|activity)\b| on\b)|\b(?:tempat|stop|kegiatan) (pertama|terakhir)\b/.exec(
      said,
    );
  const listed = place && namedDay(doc, words);
  if (listed) {
    const visits = visitsOn(doc, listed.id).filter((i) => VISITS.has(i.type));
    const one = /first|pertama/.test(place[0]) ? visits[0] : visits.at(-1);
    return one ? [one] : [];
  }
  const stops = [...doc.days.map((d) => d.id), null]
    .flatMap((day) => itemsInDay(doc, day))
    .filter((i) => i.type !== 'note');
  const whole = stops.find((i) => said.includes(i.label.toLowerCase()));
  if (whole) return [whole];
  const day = namedDay(doc, words);
  const onDay = (found: Item[]) => {
    const there = found.filter((i) => i.dayId === day?.id);
    return there.length ? there : found;
  };
  const kind = wantIn(words);
  const heard = new Set(
    said
      .split(/[^\p{L}\d]+/u)
      // "Kopi" means any coffee, not the one stop that has the word in its name.
      .filter((w) => w.length > 3 && !ASKING.test(w) && !(w === 'kopi' && kind)),
  );
  const hits = (item: Item) =>
    new Set(
      item.label
        .toLowerCase()
        .split(/[^\p{L}\d]+/u)
        .filter((w) => heard.has(w)),
    ).size;
  /** Those with the most words in common. */
  const closest = (found: Item[]) => {
    const most = Math.max(0, ...found.map(hits));
    return found.filter((i) => hits(i) === most);
  };
  // "The flight home" and "the hotel" are written in the plan as an airline and a name.
  const type = /\b(?:flights?|plane|pesawat|penerbangan)\b/i.test(words)
    ? 'flight'
    : /\b(?:hotels?|stay|guesthouse|villa|penginapan)\b/i.test(words)
      ? 'stay'
      : null;
  const ofType = type ? stops.filter((i) => i.type === type) : [];
  if (ofType.length && !ofType.some((i) => hits(i) > 0)) {
    if (type === 'flight' && /\b(?:home|back|return|pulang|kembali)\b/i.test(words)) {
      return ofType.slice(-1);
    }
    return onDay(ofType);
  }
  const alike = kind
    ? stops.filter((i) => (!kind.type || i.type === kind.type) && kind.fits.test(i.label))
    : [];
  // "Breakfast in Sanur" is never the beach walk in Sanur.
  if (kind?.type === 'food' && kind.window) return closest(onDay(alike));
  const best = closest(onDay(stops));
  // "The walk" could be any of three, so it takes more than a shared word.
  if (best.length === 1 && hits(best[0]!) > 0 && hits(best[0]!) * 2 >= heard.size) return best;
  return closest(onDay(alike));
}
const namedStop = (doc: TripDocument, words: string) => {
  const found = namedStops(doc, words);
  return found.length === 1 ? found[0] : undefined;
};

/** Lets the traveler point at one of several stops. "Use …" then carries the request out. */
const WHICH = 'Which one do you mean?';
const WHICH_DAY = 'Which day should be free?';
const FREE_DAY =
  /\b(?:free|rest|empty) day\b|\bday (?:off|free)\b|\bhari (?:bebas|kosong|istirahat)\b/i;
function askWhich(api: ScenarioApi, found: Item[]): Outcome {
  const doc = api.read();
  api.emit('ask_user', {
    questionId: api.newId(),
    question: WHICH,
    choices: found.slice(0, 4).map((i) => ({
      id: i.id,
      label: i.label,
      detail: `${i.dayId ? `Day ${doc.days.findIndex((d) => d.id === i.dayId) + 1}` : 'Ideas'}${i.startTime ? ` at ${i.startTime}` : ''}`,
    })),
  });
  return done(`${found.length} stops fit that name`);
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const HARI = ['minggu', 'senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu'];

/** "Day 3" or "Saturday" in a message. */
function namedDay(doc: TripDocument, words: string) {
  const number = Number(/\b(?:day|hari) (?:ke-?)?(\d+)\b/i.exec(words)?.[1] ?? 0);
  if (number) return doc.days[number - 1];
  const [first] = doc.days;
  const date = first && dayIn(withMonth(words, first.date), Date.parse(first.date) - 1);
  const dated = date && doc.days.find((d) => d.date === date);
  if (dated) return dated;
  const said = words.toLowerCase();
  const is = (name: string) => new RegExp(`\\b${name}\\b`).test(said);
  const weekday = Math.max(WEEKDAYS.findIndex(is), HARI.findIndex(is));
  return doc.days.find((d) => new Date(`${d.date}T00:00:00Z`).getUTCDay() === weekday);
}

/** Two days trade their stops. What is booked, locked or a bed stays on its date. */
async function swapDays(api: ScenarioApi, [a, b]: [number, number]): Promise<Outcome> {
  const doc = api.read();
  const [first, second] = [doc.days[a - 1], doc.days[b - 1]];
  if (!first || !second) {
    return done(`Your trip has ${doc.days.length} days`);
  }
  await tool(api, 'compute_routes', 'Checking both days', 600, 'Checked the rides');
  const free = (dayId: string) =>
    visitsOn(doc, dayId).filter((i) => VISITS.has(i.type) && mayMove(doc, i));
  const stays = [first, second].flatMap((d) =>
    visitsOn(doc, d.id).filter((i) => !free(d.id).includes(i)),
  );
  const ops = (
    [
      [first, second],
      [second, first],
    ] as const
  ).flatMap(([from, to]) => {
    const coming = free(from.id);
    const staying = itemsInDay(doc, to.id).filter(
      (i) => i.type !== 'note' && !free(to.id).includes(i),
    );
    const order = [...staying, ...coming].sort((x, y) =>
      (x.startTime ?? '').localeCompare(y.startTime ?? ''),
    );
    return coming.map((item): TripOp => ({
      type: 'move_item',
      itemId: item.id,
      dayId: to.id,
      afterItemId: order[order.indexOf(item) - 1]?.id ?? null,
    }));
  });
  if (!ops.length) return done(`Day ${a} and Day ${b} have nothing that can move`);
  if (api.edit(ops).status === 'needs_approval') return done('This change needs your approval');
  const said = [
    ...relocateClashes(api, first),
    ...relocateClashes(api, second),
    ...(stays.length
      ? [
          `${new Intl.ListFormat('en-GB').format(stays.map((i) => i.label))} ${stays.length > 1 ? 'keep their' : 'keeps its'} date`,
        ]
      : []),
  ];
  if (said.length) api.emit('text.delta', { text: `${said.join('. ')}.` });
  return done(`Day ${a} and Day ${b} have swapped`);
}

/** Requests that name what should happen to a stop or a day. */
/** Wants less of a day. */
const LIGHTER =
  /\b(relax(?:ed|ing)?|slower|calmer|easier|light(?:er|en)|less (?:packed|busy|travel(?:l?ing)?|driving|walking|time on the road)|fewer stops|too (?:full|busy|much|long|tiring)|santai|ringan|terlalu (?:padat|jauh|lama|capek|banyak|penuh)|kebanyakan|too many (?:stops|things|activities|places)|(?:fewer|less) (?:things|activities|places)|kurangi (?:kegiatan|aktivitas|acara|jadwal|tempat|isi))\b/i;

/** Wants one more, not the one that is there. */
const NEW_ONE =
  /\b(?:add|another|include|extra|book|reserve|find|look for|fill|swap|replace|tambah(?:kan)?|lagi|pesan|cari(?:kan)?|isi|ganti|tukar)\b/i;

async function directRequest(
  api: ScenarioApi,
  askedItem: Item | undefined,
  askedDay: TripDocument['days'][number] | undefined,
  /** The stop the traveler pointed at when the name fitted several. */
  chosen?: Item,
): Promise<Outcome | null> {
  const doc = api.read();
  const prompt = api.prompt.trim();
  /** The stop that is meant, or what to say when that is not clear. */
  const stopIn = (words: string): Item | Outcome => {
    if (chosen) return chosen;
    const found = namedStops(doc, words);
    if (found.length === 1) return found[0]!;
    if (askedItem) return askedItem;
    return found.length ? askWhich(api, found) : unknown();
  };
  const dayName = (id: string | null) =>
    id ? `Day ${doc.days.findIndex((d) => d.id === id) + 1}` : 'Ideas';
  const unknown = () => {
    const kind = wantIn(prompt);
    if (kind) return done(`Your plan has no ${kind.one}`);
    api.emit('text.delta', { text: 'Name it as it is written in the plan, and I do it.' });
    return done('I do not know which stop you mean');
  };
  const isOutcome = (found: Item | Outcome): found is Outcome => 'message' in found;

  // What the traveler does not want any more is never added, however it is said.
  const unwanted = unwantedIn(prompt);
  const goes = unwanted === null ? [] : namedStops(doc, unwanted);

  // The page takes back the last answer itself. This is for when nothing of it is left.
  if (
    !goes.length &&
    !(unwanted && wantIn(unwanted)) &&
    /^(?:(?:eh|oh|no|wait)[\s,]+)*(?:please )?(?:undo|revert|batalkan|balikkan|kembalikan|(?:ga|gak|nggak|enggak|tidak)\s?jadi)\b/i.test(
      prompt,
    )
  ) {
    api.emit('text.delta', { text: 'The undo button at the top goes further back.' });
    return done('My last answer changed nothing that is left to undo');
  }

  const swap = swapIn(prompt);
  if (swap) return swapDays(api, swap);

  const by = shiftBy(prompt);
  // "Dinner at 8" is about the dinner in the plan. Only a day without one gets another.
  const meal = wantIn(prompt);
  const mealAt =
    by === null && meal?.type === 'food' && meal.window && !NEW_ONE.test(prompt)
      ? timeIn(prompt)
      : null;
  const meals = mealAt
    ? namedStops(doc, prompt).filter((i) => !askedDay || i.dayId === askedDay.id)
    : [];
  // "Move the walk on Day 1 to Day 2" goes by the last "to". Without one, "on" says where.
  const move =
    /\b(?:move|shift|put|change|push|delay|bring|pindah(?:kan)?|geser|ubah|ganti|mundurkan|majukan)\b(.*)\b(?:to|until|ke(?!-)|jadi|menjadi)\b(.+)$/i.exec(
      prompt,
    ) ??
    (by === null
      ? /\b(?:move|shift|put|push|delay|bring|pindah(?:kan)?|geser|mundurkan|majukan)\b(.*?)\b(?:on|in|at|di|jam|pukul)\b(.+)$/i.exec(
          prompt,
        )
      : null) ??
    (meals.length ? [prompt, prompt, mealAt!] : null);
  const to = move ? namedDay(doc, move[2]!) : undefined;
  const shifted = by && !move && (chosen ?? namedStops(doc, prompt)[0] ?? askedItem);
  const time = shifted
    ? shifted.startTime && addMinutes(shifted.startTime, by)
    : move && timeIn(`to ${move[2]}`, prompt);
  const ideas = move !== null && /\bideas?\b/i.test(move[2]!);
  const part = move && !time ? partOfDay(move[2]!) : null;
  if (to || time || ideas || part) {
    const item = stopIn(move ? move[1]! : prompt);
    if (isOutcome(item)) return item;
    if (item.type === 'flight' && !isBooked(bookingOf(doc, item))) {
      await api.wait(300);
      api.emit('text.delta', {
        text: 'An airline sets the time. The comparison has flights that leave earlier or later.',
      });
      return done(`${item.label} leaves at ${item.startTime ?? 'its own time'}`, [
        'Compare flights',
      ]);
    }
    await tool(api, 'compute_routes', 'Looking for a time that fits', 600, 'Checked the rides');
    const dayId = ideas ? null : (to?.id ?? item.dayId);
    const there = doc.days.find((d) => d.id === dayId);
    if (part && there && mayMove(doc, item) && findRoom(api, item, [there], part.window)) {
      return done(
        `${item.label} is on ${dayName(dayId)} at ${api.read().items[item.id]!.startTime}`,
      );
    }
    let ops: TripOp[] = [];
    if (dayId !== item.dayId) {
      const after = dayId ? slotInDay(doc, item.id, dayId) : undefined;
      ops = moveOps(doc, api.live(), {
        type: 'move_item',
        itemId: item.id,
        dayId,
        ...(after !== undefined && { afterItemId: after }),
      });
    }
    if (time && dayId) {
      const retime = {
        type: 'update_item' as const,
        itemId: item.id,
        patch: { startTime: time },
      };
      const before = itemsInDay(doc, dayId).filter(
        (i) => i.id !== item.id && i.startTime !== null && i.startTime <= time,
      );
      ops =
        dayId === item.dayId
          ? retimeOps(doc, retime, new Date().toISOString())
          : [
              {
                type: 'move_item',
                itemId: item.id,
                dayId,
                afterItemId: before.at(-1)?.id ?? null,
              },
              retime,
            ];
    }
    if (!ops.length) {
      return done(
        part
          ? `Nothing is free on ${dayName(item.dayId)} ${part.said}`
          : `${item.label} is already on ${dayName(item.dayId)}`,
      );
    }
    if (api.edit(ops).status === 'needs_approval') {
      return done('This change needs your approval');
    }
    const wrong = () =>
      diagnoseTrip(api.read(), api.live()).find(
        (f) => f.severity === 'error' && f.itemIds.includes(item.id),
      );
    // A stop is not left where it cannot work, unless the traveler named the hour. It looks for
    // another time on that day, and otherwise stays where it was.
    if (!time && there && mayMove(doc, item) && wrong()) {
      const home = itemsInDay(doc, item.dayId);
      const before = home[home.findIndex((i) => i.id === item.id) - 1];
      api.edit([
        { type: 'move_item', itemId: item.id, dayId: item.dayId, afterItemId: before?.id ?? null },
        ...Object.values(doc.items)
          .filter((i) => i.startTime !== api.read().items[i.id]?.startTime)
          .map((i): TripOp => ({
            type: 'update_item',
            itemId: i.id,
            patch: { startTime: i.startTime },
          })),
      ]);
      if (!findRoom(api, item, [there])) {
        const calm = doc.days
          .filter((d) => d.id !== dayId && d.id !== item.dayId)
          .sort((a, b) => visitsOn(doc, a.id).length - visitsOn(doc, b.id).length)[0];
        api.emit('text.delta', {
          text: `It stays ${item.dayId ? `on ${dayName(item.dayId)}` : 'in Ideas'}. Take something out of ${dayName(dayId)}, or name another day.`,
        });
        return done(
          `${dayName(dayId)} has no time left for ${item.label}`,
          calm ? [`Move ${item.label} to ${dayName(calm.id)}`] : [],
        );
      }
    }
    const now = api.read();
    const moved = now.items[item.id]!;
    const trouble = wrong();
    if (trouble) api.emit('text.delta', { text: `${trouble.message}. ` });
    const others = Object.values(now.items).filter(
      (i) => i.id !== item.id && i.startTime !== doc.items[i.id]?.startTime,
    );
    const at = moved.dayId && moved.startTime ? ` at ${moved.startTime}` : '';
    if (others.length) {
      const names = others.map((i) => `${i.label} to ${i.startTime}`);
      api.emit('text.delta', {
        text: `To make room, I moved ${new Intl.ListFormat('en-GB').format(names)}.`,
      });
    }
    if (part && moved.startTime) {
      api.emit('text.delta', {
        text: `Nothing was free ${part.said}. It starts at ${moved.startTime}.`,
      });
      return done(`${item.label} is on ${dayName(moved.dayId)}, but not ${part.said}`);
    }
    return done(`${item.label} is ${moved.dayId ? 'on' : 'in'} ${dayName(moved.dayId)}${at}`);
  }

  if (
    asksToMove(prompt) &&
    !asksForLess(prompt) &&
    (chosen || askedItem || namedStops(doc, prompt).length)
  ) {
    const item = stopIn(prompt);
    if (isOutcome(item)) return item;
    api.emit('text.delta', { text: 'Say a day or a time, such as “to Day 2” or “at 19:00”.' });
    return done(`Where should ${item.label} go?`);
  }

  // "Push dinner back an hour" without a dinner is no wish for a later day.
  if (by && !shifted && asksToMove(prompt) && wantIn(prompt)) return unknown();

  // "Add a free day" is a day without plans, never a stop with that name.
  if (askedDay === undefined && FREE_DAY.test(prompt) && doc.days.length > 1) {
    const calm = doc.days
      .map((d, i) => ({ n: i + 1, stops: visitsOn(doc, d.id) }))
      .filter((d) => d.stops.some((i) => mayMove(doc, i) && i.type !== 'flight'));
    // Four answers fit. With every day among them, one more day is left to say in words.
    const choices =
      calm.length === 4
        ? calm
        : calm
            .sort((a, b) => a.stops.length - b.stops.length)
            .slice(0, 3)
            .sort((a, b) => a.n - b.n);
    if (calm.length) {
      const out = (stops: Item[]) =>
        stops.filter((i) => mayMove(doc, i) && i.type !== 'flight').length;
      api.emit('ask_user', {
        questionId: api.newId(),
        question: WHICH_DAY,
        choices: [
          ...choices.map((d) => ({
            id: `day-${d.n}`,
            label: `Day ${d.n}`,
            detail: `${out(d.stops) === 1 ? '1 stop goes' : `${out(d.stops)} stops go`} to Ideas`,
          })),
          ...(calm.length === 4
            ? []
            : [{ id: 'longer', label: 'One more day', detail: 'Your trip gets a day longer' }]),
        ],
        // The day that gives up the fewest stops.
        suggestedId: `day-${[...choices].sort((a, b) => out(a.stops) - out(b.stops))[0]!.n}`,
      });
      if (calm.length > 3) {
        api.emit('text.delta', {
          text: calm.length === 4 ? 'Or say “add one more day”.' : 'Or name another day.',
        });
      }
      return done('Tell me which day to keep free');
    }
  }

  // "Delete everything on day 2" empties the day, and nothing is lost.
  if (
    askedDay &&
    (FREE_DAY.test(prompt) ||
      /^(?:(?:please|tolong|can you|could you) )?(?:(?:remove|delete|drop|skip|hapus|buang)\b.*\b(?:everything|all|semua(?:nya)?)\b|(?:(?:day|hari) (?:ke-?)?\d+ )?(?:di)?(?:clear|empty|kosongkan)\b)/i.test(
        prompt,
      ))
  ) {
    const visits = visitsOn(doc, askedDay.id);
    const out = visits.filter((i) => mayMove(doc, i) && i.type !== 'flight');
    await api.wait(300);
    if (!visits.length) {
      return done(`${dayName(askedDay.id)} is free already`, [`Fill ${dayName(askedDay.id)}`]);
    }
    if (!out.length) {
      api.emit('text.delta', { text: 'What you booked or locked stays. Unlock it to move it.' });
      return done(`Nothing on ${dayName(askedDay.id)} is mine to take out`);
    }
    const ops = out.map((i): TripOp => ({ type: 'move_item', itemId: i.id, dayId: null }));
    if (api.edit(ops).status === 'needs_approval') return done('This change needs your approval');
    settle(api, false);
    const kept = visits.length - out.length;
    api.emit('text.delta', {
      text: `${out.length === 1 ? '1 stop waits' : `${out.length} stops wait`} in Ideas.${kept ? ' What you booked or locked stays.' : ''}`,
    });
    return done(
      kept ? `${dayName(askedDay.id)} has only what is fixed` : `${dayName(askedDay.id)} is free`,
      kept ? [] : [`Fill ${dayName(askedDay.id)}`],
    );
  }

  const told = unwanted !== null && tells(prompt);
  if (unwanted && (told || (goes.length > 0 && !LIGHTER.test(prompt)))) {
    const item = stopIn(unwanted);
    if (isOutcome(item)) return item;
    await api.wait(300);
    if (askedDay && !chosen && !askedItem && item.dayId !== askedDay.id) {
      api.emit('text.delta', { text: `The closest is ${item.label} on ${dayName(item.dayId)}.` });
      return done(`${dayName(askedDay.id)} has no such stop`, [`Remove ${item.label}`]);
    }
    if (api.edit([{ type: 'remove_item', itemId: item.id }]).status === 'needs_approval') {
      return done('This change needs your approval');
    }
    api.emit('text.delta', { text: `It was on ${dayName(item.dayId)}. Undo brings it back.` });
    return done(`Removed ${item.label}`);
  }

  // "Start day 2 at 9" brings the rest of the day along when it can.
  const startsAt =
    askedDay &&
    !move &&
    /^(?:(?:please|tolong|can you|could you) )?(?:start|begin|mulai)\b/i.test(prompt)
      ? timeIn(prompt)
      : null;
  if (askedDay && startsAt) {
    await tool(api, 'compute_routes', `Looking at ${dayName(askedDay.id)}`, 500, 'Checked the day');
    const day = timedItems(doc, askedDay.id).filter((i) => VISITS.has(i.type));
    const [first] = day;
    if (first && first.startTime === startsAt) {
      return done(`${dayName(askedDay.id)} starts at ${startsAt} already`);
    }
    const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    const shift = first ? minutesOf(startsAt) - minutesOf(first.startTime!) : 0;
    const later = (items: Item[]) =>
      items.map((i): TripOp => ({
        type: 'update_item',
        itemId: i.id,
        patch: { startTime: addMinutes(i.startTime!, shift) },
      }));
    const works = (items: Item[]) => {
      if (!items.length || !items.every((i) => mayMove(doc, i))) return false;
      const result = previewOps(
        doc,
        later(items),
        { actor: 'agent', baseVersion: doc.version, now: new Date().toISOString() },
        api.live(),
      );
      return (
        result.status === 'ok' && !result.receipt.live.introduced.some((d) => d.severity !== 'info')
      );
    };
    const along = works(day) ? day : works(day.slice(0, 1)) ? day.slice(0, 1) : null;
    if (!along) {
      api.emit('text.delta', { text: 'A ride, a booking or opening hours stand in the way.' });
      return done(`${dayName(askedDay.id)} cannot start at ${startsAt}`);
    }
    api.edit(later(along));
    if (day.length > 1) {
      api.emit('text.delta', {
        text: along.length > 1 ? 'The other stops move along.' : 'The other stops keep their time.',
      });
    }
    return done(`${dayName(askedDay.id)} starts at ${startsAt}`);
  }

  // "Start day 2 later" is about every stop of the day.
  if (askedDay && !shifted && by && /\b(?:start|begin|mulai|make|day|hari)\b/i.test(prompt)) {
    await tool(api, 'compute_routes', `Looking at ${dayName(askedDay.id)}`, 500, 'Checked the day');
    const moved = by > 0 ? startLater(api, askedDay.id) : null;
    if (!moved) {
      api.emit('text.delta', { text: 'A ride, a booking or opening hours stand in the way.' });
      return done(`${dayName(askedDay.id)} cannot start ${by > 0 ? 'later' : 'earlier'}`);
    }
    return done(`${dayName(askedDay.id)} starts ${span(moved)} later`);
  }

  if (/^(?:(?:please|tolong|can you|could you) )?(?:book|reserve|pesan(?:kan)?)\b/i.test(prompt)) {
    const open = (type: Item['type']) =>
      Object.values(doc.items).some((i) => i.type === type && !isBooked(bookingOf(doc, i)));
    const both = !asksForStay(prompt) && !asksForFlight(prompt);
    const missing = notInPlan(doc, prompt);
    if (missing) {
      await api.wait(300);
      return done(missing);
    }
    const offers = [
      ...(open('flight') && (both || asksForFlight(prompt)) ? ['Book the flights'] : []),
      ...(open('stay') && (both || asksForStay(prompt)) ? ['Book the stay'] : []),
    ];
    await api.wait(300);
    api.emit('text.delta', {
      text: offers.length
        ? 'I open the booking sites with your dates filled in. Add the booking file afterwards, and I put it in your plan.'
        : 'The other stops have their own booking options in the plan.',
    });
    return done(offers.length ? 'Booking is yours to do' : 'That is booked already', offers);
  }

  if (
    !asksForStay(prompt) &&
    !asksForFlight(prompt) &&
    (LIGHTER.test(prompt) ||
      // "Kurangi hari 2" is about stops, as long as no cost is named.
      (askedDay && /\bkurangi\b/i.test(prompt) && !asksCost(prompt)) ||
      (askedDay && /\b(?:shorter|lebih (?:pendek|singkat))\b/i.test(prompt)))
  ) {
    const day = askedDay ?? busiestDay(doc);
    if (!day) return null;
    const visits = visitsOn(doc, day.id);
    // A day that is long because of its rides gets shorter rides, not only fewer stops.
    const long = diagnoseTrip(doc, api.live()).some(
      (f) => f.code === 'HIGH_COMMUTE_LOAD' && f.dayId === day.id,
    );
    if (long) {
      await tool(api, 'compute_routes', `Looking at ${dayName(day.id)}`, 500, 'Checked the day');
      return fixTiming(api, [day], undefined);
    }
    const free = visits.filter((i) => VISITS.has(i.type) && mayMove(doc, i));
    // Meals stay, because a calm day still has lunch.
    const out = free.findLast((i) => i.type !== 'food') ?? free.at(-1);
    await tool(api, 'compute_routes', `Looking at ${dayName(day.id)}`, 500, 'Checked the day');
    if (!out || visits.length < 3) {
      api.emit('text.delta', {
        text: `It has ${visits.length === 1 ? '1 stop' : `${visits.length} stops`}. I would keep it like that.`,
      });
      return done(`${dayName(day.id)} is calm already`);
    }
    api.edit([{ type: 'move_item', itemId: out.id, dayId: null }]);
    settle(api, false);
    api.emit('text.delta', {
      text: `${out.label} waits in Ideas, so ${visits.length - 1} stops are left that day.`,
    });
    return done(`${dayName(day.id)} is more relaxed`);
  }
  return null;
}

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);
const datesText = ({ startDate, endDate }: { startDate: string; endDate: string }) =>
  startDate.slice(0, 7) === endDate.slice(0, 7)
    ? `${Number(startDate.slice(8))} to ${dayText(endDate)}`
    : `${dayText(startDate)} to ${dayText(endDate)}`;
const MOST_DAYS = 14;
/** Prices Koper guessed. One the traveler knows, picked from live fares or paid is not among them. */
const openEstimates = (doc: TripDocument) =>
  Object.values(doc.bookings).filter(
    (b) => b.priceSource === 'ai_estimate' && b.paymentStatus === 'unbooked' && b.amountIdr,
  );

/** Budget, people and dates belong to the trip. They are never the name of a stop. */
/**
 * A fare holds for the people and dates it was searched for. When those change, the same flight is
 * priced again, so the total never mixes two groups.
 */
async function requote(api: ScenarioApi): Promise<string> {
  const doc = api.read();
  const flight = Object.values(doc.items).find((i) => i.type === 'flight');
  const booking = flight && bookingOf(doc, flight);
  const old = booking?.offerRef ? doc.offers[booking.offerRef] : undefined;
  if (!booking || !old || isBooked(booking) || booking.priceSource !== 'kiwi_quote') return '';
  await tool(api, 'search_flights', 'Checking the fares again', 900, 'Checked the fares');
  const found = api.offers();
  const [was] = old.outbound;
  const same = found.offers.find(
    (o) => o.outbound[0]!.number === was!.number && o.outbound[0]!.departTime === was!.departTime,
  );
  if (found.status !== 'live' || !same) {
    return 'The fare in your plan is from before this change. Compare flights for a new one. ';
  }
  api.edit(chooseOfferOps(api.read(), same, api.newId));
  return `The same flights are ${formatIdr(same.amountIdr)} now. `;
}

/** Facts that change together are priced once, at the end. */
interface Together {
  /** Another fact follows, which prices everything again. */
  more?: boolean;
  /** Days are planned after this, so a total would not be the last word. */
  open?: boolean;
}

async function changeDetails(
  api: ScenarioApi,
  fact: TripFact,
  { more = false, open = false }: Together = {},
): Promise<Outcome> {
  const doc = api.read();
  const say = (text: string) => api.emit('text.delta', { text });
  const { travelers, dates } = doc.brief;
  await api.wait(300);

  if (fact.about === 'budget') {
    if (!fact.amountIdr) {
      say('Say an amount for everyone together, such as “Set the budget to 10 juta”.');
      return done('What should your budget be?');
    }
    const value = fact.amountIdr * (fact.each ? travelersOf(doc) : 1);
    api.edit([{ type: 'set_meta', patch: { targetBudgetIdr: { value, provenance: 'stated' } } }]);
    const money = budgetWords(api.read(), api.live());
    if (!more && !open) say(money.text);
    return done(
      `Your budget is ${formatIdr(value)} now`,
      money.over ? ['Bring it under budget'] : [],
    );
  }

  if (fact.about === 'travelers') {
    const was = travelersOf(doc);
    const now = Math.min(9, Math.max(1, fact.count ?? was + fact.by));
    if (now === was) return done(`Your plan is for ${people(was)} already`);
    const { adults, children, infants } = fact.party ?? {
      ...travelers.value,
      adults: Math.max(1, now - travelers.value.children - travelers.value.infants),
    };
    const estimates = openEstimates(doc);
    api.edit([
      {
        type: 'set_meta',
        patch: { travelers: { value: { adults, children, infants }, provenance: 'stated' } },
      },
      ...estimates.map((b): TripOp => ({
        type: 'upsert_booking',
        bookingId: b.id,
        patch: {
          amountIdr: roundTenK(
            b.category === 'stay'
              ? (b.amountIdr! / roomsFor(payersOn(doc, null))) * roomsFor(adults + children)
              : (b.amountIdr! / was) * now,
          ),
        },
      })),
    ]);
    const fare = more ? '' : await requote(api);
    const after = api.read();
    const flights = Object.values(after.items).some(
      (i) => i.type === 'flight' && !isBooked(bookingOf(after, i)),
    );
    const money = budgetWords(after);
    say(
      `${fare}${estimates.length ? 'My estimates count everyone now. Prices you entered or paid stay as they are. ' : ''}${more || open ? '' : money.text}`,
    );
    return done(
      `Your plan is for ${people(now)} now`,
      [
        ...(money.over ? ['Bring it under budget'] : []),
        ...(flights ? ['Compare flights'] : []),
        ...(Object.values(after.items).some((i) => i.type === 'stay' && mayMove(after, i))
          ? ['Compare stays']
          : []),
      ].slice(0, 2),
    );
  }

  if (!dates.value) {
    say('Add the first and last day in the trip details, and I plan around them.');
    return done('Your trip has no dates yet');
  }
  const { startDate, endDate } = dates.value;
  const days = doc.days.length;
  if (fact.about === 'dropDay' && (fact.day !== days || days < 2)) {
    if (fact.day > days) return done(`Your trip has ${days} days, so there is no Day ${fact.day}`);
    say('I can take days off the end. The stops of that day then wait in Ideas.');
    return done(
      days < 2 ? 'This is your only day' : `Day ${fact.day} is in the middle of your trip`,
      days < 2 ? [] : ['Make the trip a day shorter'],
    );
  }
  const length =
    fact.about === 'dropDay'
      ? days - 1
      : fact.about === 'length'
        ? (fact.days ?? days + fact.by)
        : days;
  if (length < 1 || length > MOST_DAYS) {
    say(`I plan trips of 1 to ${MOST_DAYS} days.`);
    return done(`${length < 1 ? 'That leaves no days' : `${length} days is too long for me`}`);
  }
  const start =
    fact.about === 'shift'
      ? addDays(startDate, fact.days)
      : fact.about === 'start'
        ? fact.date
        : fact.about === 'dates'
          ? fact.startDate
          : startDate;
  const value = {
    startDate: start,
    endDate: fact.about === 'dates' ? fact.endDate : addDays(start, length - 1),
  };
  if (value.startDate === startDate && value.endDate === endDate) {
    return done(`Your trip is ${datesText(value)} already`);
  }
  if (value.startDate < api.live().now.slice(0, 10)) {
    say('Name a day that is still to come.');
    return done(`${dayText(value.startDate)} has passed already`);
  }
  const tickets = Object.values(doc.items).filter(
    (i) => i.type === 'flight' && isBooked(bookingOf(doc, i)),
  );
  const moved = value.startDate !== startDate ? tickets : tickets.slice(-1);
  if (moved.length) {
    say(
      `Your ${moved.length > 1 ? 'flights are' : 'flight home is'} booked for the old ${moved.length > 1 ? 'dates' : 'date'}. Change ${moved.length > 1 ? 'them' : 'it'} with the airline first. `,
    );
  }
  const nights = daysBetween(value.startDate, value.endDate);
  const title = titleForDays(doc.brief.title.value, nights + 1);
  const ops: TripOp[] = [
    {
      type: 'set_meta',
      patch: {
        dates: { value, provenance: 'stated' },
        ...(title !== doc.brief.title.value && { title: { value: title } }),
      },
    },
    // More nights in the same bed cost more.
    ...openEstimates(doc)
      .filter((b) => b.category === 'stay' && nights > 0 && days > 1 && nights !== days - 1)
      .map((b): TripOp => ({
        type: 'upsert_booking',
        bookingId: b.id,
        patch: { amountIdr: roundTenK((b.amountIdr! / (days - 1)) * nights) },
      })),
  ];
  if (api.edit(ops).status === 'needs_approval') return done('This change needs your approval');
  if (!more) say(await requote(api));
  settle(api, false, doc);
  const now = api.read();
  const parked = itemsInDay(now, null).filter((i) => doc.items[i.id]?.dayId).length;
  if (parked) say(`${parked === 1 ? '1 stop waits' : `${parked} stops wait`} in Ideas. `);
  // More days in Koper's own draft are days to plan. The old last day has its afternoon back.
  const extra =
    !api.unfinished() && now.days.length > days && days > 1 && !tickets.length
      ? now.days.slice(days - 1)
      : [];
  const said = extra.flatMap((day) => {
    const visits = itemsInDay(now, day.id).filter((i) => VISITS.has(i.type));
    const added = !visits.length ? addIdeas(api, day, doc.brief.destinations.value[0] ?? '') : [];
    const n = now.days.findIndex((d) => d.id === day.id) + 1;
    return added.length ? [`Day ${n}: ${added.join(' and ')}`] : [];
  });
  if (said.length) {
    await tool(api, 'compute_routes', 'Checking the rides', 500, 'Checked the rides');
    settle(api, false);
    say(`I planned the new time too.\n${said.join('\n')}${more ? '\n' : ''}`);
  }
  const free = freeDays(api.read());
  return done(
    now.days.length === days
      ? `Your trip is ${datesText(value)} now`
      : `Your trip is ${now.days.length === 1 ? '1 day' : `${now.days.length} days`} now, ${datesText(value)}`,
    free.length ? [`Fill ${dayList(free)}`] : [],
  );
}

/** "Seafood" for a dinner is a "Seafood dinner". */
function ownName(wish: string, target: Item | undefined): string {
  const meal = target?.type === 'food' ? wantIn(target.label) : null;
  const kind = meal?.window && !wantIn(wish)?.window ? ` ${meal.one}` : '';
  return `${wish.charAt(0).toUpperCase()}${wish.slice(1)}${kind}`;
}

/** One request about a plan that is there. */
const reviseOne: Scenario = async (api) => {
  const doc = api.read();
  const prompt = api.prompt.trim();
  const destination = doc.brief.destinations.value[0] ?? 'Bali';

  // 1. "Use <option label>"
  const useMatch = /^use\s+(.+)$/i.exec(prompt);
  if (useMatch) {
    const nextLabel = useMatch[1]!.trim();
    if (api.lastQuestion()?.question === WHICH_DAY) {
      const day = namedDay(doc, nextLabel);
      return day
        ? ((await directRequest({ ...api, prompt: `Clear ${nextLabel}` }, undefined, day)) ??
            done('Nothing changed'))
        : changeDetails(api, { about: 'length', days: null, by: 1 });
    }
    // An area answers where to stay. It is never the name of a stop.
    if (AREAS.has(nextLabel)) return stayIn(api, nextLabel);
    const asked = api.lastQuestion();
    const meant = Object.values(doc.items).find((i) => i.label === nextLabel);
    if (asked?.question === WHICH && meant) {
      const again = { ...api, prompt: plainRequest(asked.prompt.trim()) };
      const day = namedDay(doc, asked.prompt);
      return (await directRequest(again, undefined, day, meant)) ?? done('Nothing changed');
    }
    const target =
      (api.scope?.itemId ? doc.items[api.scope.itemId] : null) ??
      Object.values(doc.items).find((i) => api.lastQuestion()?.question.includes(`"${i.label}"`)) ??
      Object.values(doc.items).find((i) => !i.locked && i.type !== 'flight' && i.type !== 'stay');
    await api.wait(300);
    if (target) {
      // Another stop is another place, so the rides are checked again.
      const known = placesFor(doc, destination).find((s) => s.label === nextLabel);
      const placeId = known?.placeId ?? null;
      api.edit([{ type: 'update_item', itemId: target.id, patch: { label: nextLabel, placeId } }]);
      if (placeId) settle(api, false);
      const booking = bookingOf(doc, target);
      const price =
        booking?.amountIdr && booking.priceSource === 'user_edited'
          ? ` Your price of ${formatIdr(booking.amountIdr)} stays until you change it.`
          : '';
      api.emit('text.delta', { text: `It takes the place of ${target.label}.${price}` });
      return done(`Updated to ${nextLabel}`);
    }
    api.emit('text.delta', { text: 'No flexible stop was found to update.' });
    return done('Nothing changed');
  }

  if (isThanks(prompt)) return done('Glad it helps. Tell me when something should change.');
  if (/^check times and budget/i.test(prompt)) {
    await tool(
      api,
      'compute_routes',
      'Checking travel times and opening hours',
      1200,
      'Times checked',
    );
    settle(api, true);
    const money = budgetWords(api.read(), api.live());
    api.emit('text.delta', { text: money.text });
    const fits = !diagnoseTrip(api.read(), api.live()).some(
      (f) => f.severity !== 'info' && f.dayId,
    );
    return done(fits ? 'Every day fits, with time for the rides' : 'Not everything fits yet', [
      ...(money.over ? ['Bring it under budget'] : ['Compare flights']),
      'Compare stays',
    ]);
  }

  const beyond = Number(/\b(?:day|hari) (?:ke-?)?(\d+)\b/i.exec(prompt)?.[1] ?? 0);
  if (beyond > doc.days.length && doc.days.length) {
    api.emit('text.delta', { text: 'Change the dates in the trip details to add days.' });
    return done(`Your trip has ${doc.days.length} days, so there is no Day ${beyond}`);
  }
  const askedDay =
    namedDay(doc, prompt) ?? doc.days.find((d) => d.id === api.scope?.dayId) ?? undefined;
  const askedItem = api.scope?.itemId ? doc.items[api.scope.itemId] : undefined;

  const instead =
    /\b(indoors?|rains?|closer|alternatives?|swap|replace|instead|dekat|hujan|ganti)\b|\b(?:change|switch)\b.+\b(?:to|for|into)\b/i.test(
      prompt,
    );
  // A question never changes the plan. Looking for alternatives only offers them.
  if (isQuestion(prompt) && (!instead || asksWeather(prompt))) {
    return answer(api, askedItem, askedDay);
  }

  const elsewhere = placesIn(prompt).find(
    (place) => !doc.brief.destinations.value.includes(place) && place !== doc.brief.origin.value,
  );
  if (elsewhere) {
    await api.wait(300);
    api.emit('text.delta', {
      text: `This trip only goes to ${destination}. Start a new trip for ${elsewhere}, and I plan it with its own flights and stay.`,
    });
    return done(`${elsewhere} needs a trip of its own`);
  }

  // "We do not eat pork" is good to know, but no plan says what is in a dish.
  if (!tells(prompt) && needIn(prompt)?.diet === null) return answer(api, askedItem, askedDay);

  const direct = await directRequest(api, askedItem, askedDay);
  if (direct) return direct;

  if (
    !askedItem &&
    (asksForLess(prompt) || asksForOther(prompt) || /\b(?:swap|replace|tukar)\b/i.test(prompt))
  ) {
    if (asksForStay(prompt)) return otherStay(api);
    if (asksForFlight(prompt)) return otherFlight(api);
  }

  // 2. Fix / rebalance / conflict / around / less travel
  if (
    /\b(fix|time that works|rebalance|conflict|around|cut|shorten|rapikan|bentrok|geser)\b/i.test(
      prompt,
    )
  ) {
    await tool(api, 'compute_routes', 'Checking schedule timing', 600, 'Checked timing');
    return fixTiming(api, askedDay ? [askedDay] : doc.days, askedItem);
  }

  // 3. Cheaper / budget / hemat: a lower price needs another place, never just another number.
  if (asksForLess(prompt)) {
    await tool(api, 'search_places', 'Looking for cheaper places', 700, 'Compared prices');
    return cheaper(api, askedItem, askedDay);
  }

  // 4. Add / coffee / food / sunset
  // "Fill the free afternoon with shopping" names what should go in.
  const filler = /^(?:fill|isi)\b.*?\b(?:with|dengan|pakai|sama)\s+(.+)$/i.exec(prompt)?.[1];
  const wished = filler && wantIn(filler);
  if (wished) return addStops(api, wished, askedDay, destination);
  const toFill = daysToFill(prompt).flatMap((n) => doc.days[n - 1] ?? []);
  if (/^fill\b/i.test(prompt) && (toFill.length || askedDay)) {
    await tool(api, 'search_places', `Looking for ideas in ${destination}`, 700, 'Found ideas');
    return fillDays(api, toFill.length ? toFill : [askedDay!], destination);
  }
  const want = wantIn(prompt);
  if (
    !instead &&
    unwantedIn(prompt) === null &&
    (/\b(?:add|tambah(?:kan)?|include)\b/i.test(prompt) || (want && !asksToMove(prompt)))
  ) {
    return addStops(api, want, askedDay, destination);
  }

  if (asksForMore(prompt) && doc.days.length) {
    const day =
      askedDay ??
      [...doc.days].sort((a, b) => visitsOn(doc, a.id).length - visitsOn(doc, b.id).length)[0]!;
    if (visitsOn(doc, day.id).some((i) => i.type !== 'flight')) {
      return addStops(api, null, day, destination);
    }
    await tool(api, 'search_places', `Looking for ideas in ${destination}`, 700, 'Found ideas');
    return fillDays(api, [day], destination);
  }

  // 5. Indoor / closer / alternatives
  if (instead) {
    await api.wait(300);
    const free = (askedDay ? [askedDay] : doc.days)
      .flatMap((d) => itemsInDay(doc, d.id))
      .filter((i) => mayMove(doc, i) && i.type !== 'stay' && i.type !== 'note');
    const target =
      askedItem ?? namedStop(doc, prompt) ?? free.find((i) => !INDOORS.test(i.label)) ?? free[0];
    const dry = /\b(indoors?|rains?|hujan)\b/i.test(prompt);
    const wish = wishIn(prompt);
    const asked = wish ? wantIn(wish) : null;
    const at = target?.startTime;
    const inTime = (label: string) => {
      const [from, to] = sensibleStart(label);
      return !at || (at >= from && at <= to);
    };
    // "Pura Tirta Empul" is no change from "Tirta Empul spring temple".
    const words = new Set(target?.label.toLowerCase().split(' '));
    const same = (label: string) =>
      label.split(' ').filter((w) => w.length > 3 && words.has(w.toLowerCase())).length > 1;
    const known = placesFor(doc, destination).filter((s) => !same(s.label));
    const alike = known.filter(
      (s) =>
        (dry
          ? INDOORS.test(s.label)
          : !target || s.type === target.type || asked?.fits.test(s.label)) && inTime(s.label),
    );
    const heard = (label: string) =>
      Boolean(wish) &&
      (asked && asked.one !== 'place to eat'
        ? asked.fits.test(label)
        : wish!.split(' ').some((w) => w.length > 3 && label.toLowerCase().includes(w)));
    const found = [
      ...alike.filter((s) => heard(s.label)),
      // What was wished for goes in under its own name when no known place fits it.
      ...(wish && !alike.some((s) => heard(s.label)) ? [{ label: ownName(wish, target) }] : []),
      ...alike.filter((s) => !heard(s.label)),
      ...(target?.type === 'food'
        ? [{ label: simplerMeal(doc, target) }, { label: 'Street food nearby' }]
        : []),
      ...known.filter((s) => !alike.includes(s) && s.type === target?.type && inTime(s.label)),
    ].slice(0, 3);
    if (found.length < 2) {
      api.emit('text.delta', { text: 'Tell me what you would like instead, and I put it in.' });
      return done(`I know nothing else that fits${at ? ` at ${at}` : ''}`);
    }
    api.emit('ask_user', {
      questionId: api.newId(),
      question: target
        ? `What would you like instead of "${target.label}"?`
        : 'What would you like?',
      choices: found.map((s, i) => ({
        id: `alt-${i + 1}`,
        label: s.label,
        detail: 'placeId' in s ? null : 'You pick the place',
      })),
    });
    return done('Pick one of the alternatives');
  }

  if (asksForStay(prompt) && /\b(?:nights?|malam)\b/i.test(prompt)) {
    await api.wait(300);
    api.emit('text.delta', {
      text: 'A change of dates changes it with them. For two places in one trip, add the second one as a stop.',
    });
    return done('Your stay covers every night of the trip', ['Compare stays']);
  }

  // 6. A cost or the schedule, named without asking. Anything else is said to be too much.
  if (namesCost(prompt)) return answer(api, askedItem, askedDay);
  await api.wait(300);
  api.emit('text.delta', {
    text: 'I can move, add, swap or remove a stop, make a day lighter, fix the timing, cut the cost, or change the dates, people or budget. Name the stop or the day, and I do it.',
  });
  const busiest = askedDay ?? busiestDay(doc);
  return done('I cannot do that yet', [
    ...(busiest ? [`Make Day ${doc.days.indexOf(busiest) + 1} more relaxed`] : []),
    'Make it cheaper',
  ]);
};

/** What a fact made of the trip: "4 people", "3 days", "a budget of Rp 9.000.000". */
function factText(fact: TripFact, doc: TripDocument): string {
  if (fact.about === 'budget')
    return `a budget of ${shortAmount(doc.brief.targetBudgetIdr.value!)}`;
  if (fact.about === 'travelers') return people(travelersOf(doc));
  const days = doc.days.length === 1 ? '1 day' : `${doc.days.length} days`;
  return fact.about === 'length' || fact.about === 'dropDay'
    ? days
    : `${days}, ${datesText(doc.brief.dates.value!)}`;
}
/** The people before the days, because both are priced together, and the budget last. */
const factOrder = ({ about }: TripFact) => (about === 'travelers' ? 0 : about === 'budget' ? 2 : 1);

/** Applies every fact of one message and goes on with a first draft that was under way. */
async function changeFacts(api: ScenarioApi, facts: TripFact[]): Promise<Outcome> {
  const destination = api.read().brief.destinations.value[0] ?? 'Bali';
  const ordered = [...facts].sort((a, b) => factOrder(a) - factOrder(b));
  const changed: string[] = [];
  const other: string[] = [];
  let outcome = done('Nothing changed');
  for (const [i, fact] of ordered.entries()) {
    const before = api.read();
    outcome = await changeDetails(api, fact, {
      more: i < ordered.length - 1,
      open: api.unfinished(),
    });
    if (api.read().version !== before.version) changed.push(factText(fact, api.read()));
    else other.push(outcome.message);
  }
  const message =
    ordered.length === 1 || !changed.length
      ? (other[0] ?? outcome.message)
      : [`Your plan is for ${list(changed)} now`, ...other].join('. ');
  // A fact given while the first draft was under way changes that draft. The rest of it goes on.
  const open = api.unfinished() ? api.read().days : [];
  const said = open.flatMap((day, i) => {
    const planned = itemsInDay(api.read(), day.id).some((item) => VISITS.has(item.type));
    const added = planned ? [] : addIdeas(api, day, destination);
    return added.length ? [`Day ${i + 1}: ${added.join(' and ')}`] : [];
  });
  const total = () => budgetWords(api.read(), api.live());
  if (!said.length) {
    const priced = !api.unfinished() && (ordered.length < 2 || ordered.at(-1)!.about === 'budget');
    if (changed.length && !priced) api.emit('text.delta', { text: total().text });
    return done(message, outcome.suggestions);
  }
  await tool(api, 'compute_routes', 'Checking the rides', 500, 'Checked the rides');
  settle(api, false);
  api.emit('text.delta', {
    text: `\nI went on with your plan.\n${said.join('\n')}\n${total().text}`,
  });
  return done(message, ['Compare flights', 'Compare stays']);
}

/** Several requests in one message are carried out one after the other. */
const revise: Scenario = async (api) => {
  const doc = api.read();
  const prompt = plainRequest(api.prompt.trim());
  const said = withMonth(prompt, doc.brief.dates.value?.startDate);
  const { facts, rest } =
    isQuestion(prompt) || /^use\s/i.test(prompt) || isThanks(prompt)
      ? { facts: [], rest: [] }
      : requestsIn(said, Date.parse(api.live().now));
  if (!facts.length && !rest.length) return reviseOne({ ...api, prompt });
  const messages: string[] = [];
  let suggestions: string[] = [];
  let asked = false;
  const each: ScenarioApi = {
    ...api,
    emit: (type: RunEventType, data: unknown) => {
      if (type === 'ask_user') asked = true;
      (api.emit as (type: RunEventType, data: unknown) => void)(type, data);
    },
    edit: (ops) => {
      const result = api.edit(ops);
      if (result.status === 'needs_approval') asked = true;
      return result;
    },
  };
  const steps = [
    ...(facts.length ? [() => changeFacts(each, facts)] : []),
    ...rest.map((words) => () => reviseOne({ ...each, prompt: plainRequest(words) })),
  ];
  const names = [...(facts.length ? [''] : []), ...rest];
  for (const [i, step] of steps.entries()) {
    if (i) api.emit('text.delta', { text: '\n' });
    const outcome = await step();
    messages.push(outcome.message.replace(/\.$/, ''));
    suggestions = [...(outcome.suggestions ?? []), ...suggestions];
    const left = names.slice(i + 1);
    if (asked && left.length) {
      // One question at a time. What waits for it is offered again.
      api.emit('text.delta', {
        text: `\nAnswer this first. Then ask me again to ${list(left.map((w) => w.replace(/^./, (c) => c.toLowerCase())))}.`,
      });
      return done(outcome.message);
    }
  }
  return done(messages.join('. '), [...new Set(suggestions)].slice(0, 2));
};

const list = (names: string[]) => new Intl.ListFormat('en-GB').format(names);
const KINDS: [RegExp, keyof CostSummary['byCategory'], string][] = [
  [/\b(?:food|eat(?:ing)?|meals?|restaurants?|makan(?:an)?|kuliner)\b/i, 'food', 'food'],
  [/\b(?:flights?|fares?|tickets?|pesawat|tiket)\b/i, 'flight', 'flights'],
  [
    /\b(?:hotels?|stays?|rooms?|villas?|accommodation|penginapan|sleep(?:ing)?)\b/i,
    'stay',
    'the stay',
  ],
  [/\b(?:activit(?:y|ies)|sights?|entr(?:y|ance)|aktivitas|wisata)\b/i, 'activity', 'activities'],
];

/** "What time is my flight?" and "when should I leave the hotel on day 2?" are read off the plan. */
function whenAnswer(
  api: ScenarioApi,
  items: Item[],
  askedDay: TripDocument['days'][number] | undefined,
  say: (text: string) => void,
): Outcome | null {
  const doc = api.read();
  const { prompt } = api;
  const dayOf = (i: Item) => `Day ${doc.days.findIndex((d) => d.id === i.dayId) + 1}`;
  if (asksForFlight(prompt) || /\b(?:fly|land|arrive home|terbang|mendarat)\b/i.test(prompt)) {
    const flights = items.filter((i) => i.type === 'flight' && i.startTime);
    if (!flights.length) return done('Your plan has no flight');
    const back = /\b(?:home|back|return|pulang|kembali|last)\b/i.test(prompt);
    const onDay = flights.filter((i) => i.dayId === askedDay?.id);
    const asked = back && flights.length > 1 ? [flights.at(-1)!] : onDay.length ? onDay : flights;
    const [first, ...rest] = asked;
    if (/\b(?:land|arrive|mendarat|tiba)\b/i.test(prompt) && first!.endTime) {
      say(`${first!.label} leaves on ${dayOf(first!)} at ${first!.startTime}. Times are local.`);
      return done(
        `You land at ${first!.endTime}${first!.startZone !== first!.endZone ? ` ${zoneName(first!.endZone, first!.endDate ?? first!.startDate!)}` : ''}${back ? ' on the way home' : ''}${first!.endDate && first!.endDate !== first!.startDate ? ` on ${dayText(first!.endDate)}` : ''}`,
      );
    }
    const lands = (i: Item) => (i.endTime ? ` and lands at ${i.endTime}` : '');
    const go = departures(
      doc.days.flatMap((d) => deriveLegs(doc, d)),
      api.live(),
    );
    const ride = doc.days
      .flatMap((d) => deriveLegs(doc, d))
      .find((l) => l.to.id === first!.id && go.has(l.from.id));
    const leave = ride && leaveBy(ride, api.live());
    say(
      [
        `${first!.label} leaves on ${dayOf(first!)} at ${first!.startTime}${lands(first!)}, local time.`,
        leave
          ? `Leave by ${fromInstant(leave, ride.from.startZone).time}: ${span(Math.round(legTiming(ride, api.live()).travelMin!))} on the way, then ${span(airportBuffer(first!, 'departure'))} at the airport.`
          : '',
        ...rest.map((i) => `${i.label} leaves on ${dayOf(i)} at ${i.startTime}${lands(i)}.`),
      ]
        .filter(Boolean)
        .join(' '),
    );
    if (leave && /\b(?:leave|set off|head out|berangkat)\b/i.test(prompt)) {
      return done(
        `Leave by ${fromInstant(leave, ride.from.startZone).time} for your flight${back ? ' home' : ''}`,
      );
    }
    return done(`Your flight ${back ? 'home ' : ''}is at ${first!.startTime}`);
  }
  if (askedDay && /\b(?:leave|depart|set off|go out|head out|berangkat|keluar)\b/i.test(prompt)) {
    const leg = deriveLegs(doc, askedDay).find(
      (l) => l.to.type !== 'stay' && leaveBy(l, api.live()) !== null,
    );
    const leave = leg && leaveBy(leg, api.live());
    if (!leg || !leave) return null;
    const { travelMin } = legTiming(leg, api.live());
    say(
      `That is ${span(Math.round(travelMin!))} to ${leg.to.label}, which starts at ${leg.to.startTime}.`,
    );
    return done(
      `Leave ${leg.from.label} by ${fromInstant(leave, leg.from.startZone).time} on ${dayOf(leg.to)}`,
    );
  }
  return null;
}
const asksLeft = (words: string) => /\b(?:left|remaining|sisa(?:nya)?)\b/i.test(words);
const asksIncluded = (words: string) =>
  /\b(?:included?|counted|part of|termasuk|sudah masuk)\b/i.test(words);

/** One or two true facts from the trip. It never changes anything, only offers to. */
async function answer(
  api: ScenarioApi,
  askedItem: Item | undefined,
  askedDay: TripDocument['days'][number] | undefined,
): Promise<Outcome> {
  const doc = api.read();
  const prompt = api.prompt.trim();
  const say = (text: string) => api.emit('text.delta', { text });
  const dayOf = (i: Item) => `Day ${doc.days.findIndex((d) => d.id === i.dayId) + 1}`;
  const when = (i: Item) =>
    i.dayId ? `${dayOf(i)}${i.startTime ? ` at ${i.startTime}` : ''}` : 'Ideas';
  await api.wait(300);

  if (!Object.keys(doc.items).length) {
    say(
      asksForFlight(prompt) || /\b(?:land|fly|arrive|mendarat|terbang|tiba)\b/i.test(prompt)
        ? 'There is no flight in it, so there are no times yet.'
        : 'Once it has stops, I can tell you about their times, their costs and the way between them.',
    );
    return done(
      'Your plan is still empty',
      doc.days.length ? [`Fill ${dayList(doc.days.map((_, i) => i + 1))}`] : [],
    );
  }

  if (asksWeather(prompt)) {
    const day = askedDay ?? doc.days.find((d) => visitsOn(doc, d.id).some((i) => mayMove(doc, i)));
    say('I can look for something with a roof in case it rains.');
    return done('I cannot check the weather yet', [
      ...(day ? [`Find something indoors for Day ${doc.days.indexOf(day) + 1}`] : []),
    ]);
  }

  // Nobody should eat somewhere because a plan happened to have a meal in it.
  const want = wantIn(prompt);
  const need = needIn(prompt);
  if (need) {
    say('Your plan does not say, so check with the place before you go.');
    // No dish under that name is offered either. Its label would claim what nobody has checked.
    return done(`I cannot confirm ${need.what} yet`);
  }

  const items = doc.days.flatMap((d) => itemsInDay(doc, d.id));
  if (asksWhen(prompt)) {
    const told = whenAnswer(api, items, askedDay, say);
    if (told) return told;
  }
  if (asksToBook(prompt) && !asksIncluded(prompt)) {
    const open = items.filter((i) => {
      const booking = bookingOf(doc, i);
      return booking && !isBooked(booking) && booking.amountIdr !== 0;
    });
    const big = open.filter((i) => i.type === 'flight' || i.type === 'stay');
    const rest = open.length - big.length;
    const booked = items.filter((i) => isBooked(bookingOf(doc, i)));
    const missing = notInPlan(doc, prompt);
    if (missing) return done(missing);
    if (!big.length) {
      say(
        `${booked.length ? `${list(booked.map((i) => i.label))} ${booked.length > 1 ? 'are' : 'is'} booked. ` : ''}${rest ? `${rest === 1 ? '1 other stop has' : `${rest} other stops have`} an estimate, and few of those need a booking.` : ''}`,
      );
      return done('Your flights and stay need nothing more');
    }
    say(
      `${rest ? `${rest === 1 ? '1 other stop has' : `${rest} other stops have`} an estimate, and few of those need a booking. ` : ''}Add your booking file when you have it, and I fill in the rest.`,
    );
    return done(`Still to book: ${list(big.map((i) => i.label))}`, [
      ...(big.some((i) => i.type === 'flight') ? ['Compare flights'] : []),
      ...(big.some((i) => i.type === 'stay') ? ['Compare stays'] : []),
    ]);
  }

  if (asksForLess(prompt) || asksForOther(prompt)) {
    if (asksForFlight(prompt)) return otherFlight(api);
    if (asksForStay(prompt) && items.some((i) => i.type === 'stay' && mayMove(doc, i))) {
      say('The comparison shows what each place changes in your total.');
      return done('Compare the places that fit your days', ['Compare stays']);
    }
  }

  const ledger = computeLedger(doc);
  const kind = KINDS.find(([is]) => is.test(prompt));
  // "Do I eat too much?" and "what is the plan" name no stop, so a stop has to be clear.
  const named = askedItem ? [askedItem] : namedStops(doc, prompt);
  // "Dinner on Day 1" is about the dinner. "Is Day 1 too full?" names a day only.
  const thatDay = named.filter((i) => i.dayId === askedDay?.id);
  const found = askedDay && !askedItem ? thatDay : named;
  if (asksCost(prompt) || namesCost(prompt) || asksLeft(prompt)) {
    if (kind) {
      const amount = ledger.byCategory[kind[1]] ?? 0;
      const share = ledger.projectedIdr ? Math.round((amount / ledger.projectedIdr) * 100) : 0;
      say(
        amount
          ? `That is ${share}% of the ${formatIdr(ledger.projectedIdr)} in your plan, for ${ledger.travelers === 1 ? 'one person' : `${ledger.travelers} people`}.`
          : 'Nothing in your plan has a price of this kind.',
      );
      if (asksIncluded(prompt)) {
        return done(
          amount
            ? `Yes, ${formatIdr(amount)} for ${kind[2]} is in your total`
            : `No, ${kind[2]} ${kind[2] === 'the stay' ? 'has' : 'have'} no price yet`,
        );
      }
      return done(
        `${formatIdr(amount)} for ${kind[2]}`,
        amount && kind[1] === 'food' ? ['Make it cheaper'] : [],
      );
    }
    const stop = found.length === 1 ? found[0] : undefined;
    const price = stop && bookingOf(doc, stop);
    if (stop && price?.amountIdr != null) {
      say(
        isBooked(price)
          ? 'This is what you booked it for.'
          : price.priceSource === 'user_edited'
            ? 'You entered this price.'
            : 'This is an estimate for everyone together.',
      );
      return done(`${stop.label} costs ${formatIdr(price.amountIdr)}`);
    }
    const money = budgetWords(doc, api.live());
    const budget = doc.brief.targetBudgetIdr.value;
    if (asksLeft(prompt) && budget !== null && ledger.remainingIdr !== null && !money.over) {
      say(
        `Your plan comes to ${formatIdr(ledger.projectedIdr)} of the ${formatIdr(budget)} you set.`,
      );
      return done(`${formatIdr(ledger.remainingIdr)} left before rides`);
    }
    // "Why is it so expensive?" is about what it is spent on.
    if (/^(?:why|kenapa|mengapa|kok)\b/i.test(prompt)) {
      const most = Object.values(doc.bookings)
        .filter((b) => b.amountIdr)
        .sort((a, b) => b.amountIdr! - a.amountIdr!)
        .slice(0, 2);
      if (most.length) {
        const sum = most.reduce((n, b) => n + b.amountIdr!, 0);
        const share = Math.round((sum / ledger.projectedIdr) * 100);
        say(
          `${most.map((b) => `${b.category === 'flight' ? 'The flights are' : `${b.title} is`} ${formatIdr(b.amountIdr!)}`).join(' and ')}. ${money.text}`,
        );
        return done(
          most.length > 1 ? `Two things are ${share}% of it` : `One thing is ${share}% of it`,
          [money.over ? 'Bring it under budget' : 'Make it cheaper'],
        );
      }
    }
    say(money.text);
    return done(
      money.over
        ? `You are ${formatIdr(money.over)} over your budget`
        : `${formatIdr(ledger.projectedIdr)} for the whole trip`,
      [money.over ? 'Bring it under budget' : 'Make it cheaper'],
    );
  }

  if (found.length && (!askedDay || found.length < 3)) {
    const [only] = found;
    const cost = bookingOf(doc, only!);
    say(
      found.length > 1
        ? found
            .slice(0, 3)
            .map((i) => `${i.label} is ${i.dayId ? 'on' : 'in'} ${when(i)}.`)
            .join(' ')
        : [
            itemDurationMin(only!) ? `It takes ${span(itemDurationMin(only!)!)}.` : '',
            cost?.amountIdr
              ? `${isBooked(cost) ? 'You booked it for' : 'The estimate is'} ${formatIdr(cost.amountIdr)}.`
              : '',
          ]
            .filter(Boolean)
            .join(' '),
    );
    return done(
      found.length === 1
        ? `${found[0]!.label} is ${found[0]!.dayId ? 'on' : 'in'} ${when(found[0]!)}`
        : `Your plan has ${found.length} ${want ? want.many : 'stops like that'}`,
    );
  }

  if (askedDay) {
    const visits = visitsOn(doc, askedDay.id);
    // As the day strip counts them, with the check-in.
    const count = itemsInDay(doc, askedDay.id).filter((i) => i.type !== 'note').length;
    const last = timedItems(doc, askedDay.id).at(-1);
    const road = deriveLegs(doc, askedDay).reduce(
      (sum, l) => sum + (legTiming(l, api.live()).travelMin ?? 0),
      0,
    );
    const day = `Day ${doc.days.indexOf(askedDay) + 1}`;
    if (want && want.one !== 'place to eat' && visits.length) {
      say(`It has ${list(visits.map((i) => i.label))}.`);
      return done(`There is no ${want.one} on ${day}`, [`Add a ${want.one} on ${day}`]);
    }
    if (
      /^what(?:'s| is| are| do)\b(?!.*\btime\b)|\b(?:ada apa|apa (?:saja|aja|yang))\b/i.test(
        prompt,
      ) &&
      count
    ) {
      say(
        itemsInDay(doc, askedDay.id)
          .filter((i) => i.type !== 'note')
          .map((i) => (i.startTime ? `${i.startTime} ${i.label}` : i.label))
          .join('\n'),
      );
      return done(`${day} has ${count === 1 ? '1 stop' : `${count} stops`}`);
    }
    const from = visits.find((i) => i.startTime)?.startTime;
    const until = last && fromInstant(itemEnd(last) ?? itemStart(last)!, last.endZone).time;
    say(
      visits.length
        ? `${count === 1 ? '1 stop' : `${count} stops`}${from && until ? ` from ${from} to ${until}` : ''}, with ${span(Math.round(road))} of travel.`
        : 'Nothing is planned on it yet.',
    );
    const check = diagnoseTrip(doc, api.live()).find(
      (f) => f.dayId === askedDay.id && f.severity !== 'info',
    );
    const heavy = check?.code === 'HIGH_COMMUTE_LOAD';
    if (check && !heavy) say(` ${check.message}.`);
    if (heavy && !/^(?:how long|when|what time|jam berapa|kapan)\b/i.test(prompt)) {
      const [far] = deriveLegs(doc, askedDay)
        .map((l) => ({ l, min: legTiming(l, api.live()).travelMin ?? 0 }))
        .sort((a, b) => b.min - a.min);
      if (far) say(` The longest ride is to ${far.l.to.label}, ${span(Math.round(far.min))}.`);
      return done(check.message, [`Cut the travel on ${day}`]);
    }
    const places = visits.filter((i) => i.type !== 'flight').length;
    const long = Boolean(from && until && addMinutes(from, 11 * 60) < until);
    return done(
      !places
        ? `${day} is free`
        : /\bhow long|what time|when|jam berapa|kapan\b/i.test(prompt) && from && until
          ? `${day} runs from ${from} to ${until}`
          : check
            ? `${day} has something to look at`
            : visits.length > 4 || long
              ? `${day} is a long day, but everything fits`
              : `${day} fits, with room to spare`,
      !places
        ? [`Fill ${day}`]
        : visits.length > 2
          ? [`Make ${day} more relaxed`]
          : [`Add something on ${day}`],
    );
  }

  if (want) {
    say('I can look for one that fits between your other stops.');
    return done(`Your plan has no ${want.one} yet`, [`Add a ${want.one}`]);
  }
  if (!asksAboutPlan(prompt) && !namesCost(prompt)) {
    say(
      'I know your plan, its times and its costs. Ask me about those, or tell me what to change.',
    );
    return done('I cannot answer that yet');
  }
  const [first] = diagnoseTrip(doc, api.live());
  const stops = items.filter((i) => i.type !== 'note').length;
  say(
    `${stops} stops over ${doc.days.length} days come to ${formatIdr(ledger.projectedIdr)}. ${
      first
        ? `One thing to check: ${first.message.replace(/\.$/, '')}.`
        : 'Every day fits, with time for the rides.'
    }`,
  );
  return done('Checked your trip');
}

const slowTool: Scenario = async (api) => {
  await tool(api, 'compute_routes', 'Checking travel times', 25_000, 'Travel times checked');
  return done('Travel times are up to date');
};

/** Edits a stop after a pause; a traveler edit in between causes a conflict to adapt to. */
const concurrentEdit: Scenario = async (api) => {
  const item = firstItem(api);
  await tool(api, 'get_place_details', 'Checking opening hours', 3000, 'Opening hours checked');
  const patch = { label: 'Agent suggestion', notes: 'Suggested by the assistant' };
  const result = api.edit([{ type: 'update_item', itemId: item.id, patch }]);
  if (result.status === 'conflict') {
    const current = api.read().items[item.id];
    api.emit('text.delta', { text: `Kept your "${current?.label ?? 'edit'}".` });
  }
  return done('Checked your stops');
};

const approval: Scenario = async (api) => {
  const item = firstItem(api);
  await api.wait(200);
  const { status } = api.edit([
    { type: 'update_item', itemId: item.id, patch: { startTime: '15:00' } },
  ]);
  return done(
    status === 'needs_approval'
      ? 'This change needs your approval'
      : `${item.label} starts at 15:00`,
  );
};

const throttled: Scenario = async (api) => {
  await api.wait(500);
  throw new SnaptripError('RATE_LIMITED', 'Koper is busy. Your trip is still editable.');
};

const retry: Scenario = async (api) => {
  await api.wait(500);
  api.emit('retrying', { state: 'waiting', attempt: 2, of: 3 });
  await api.wait(4000);
  api.emit('retrying', { state: 'over', attempt: 2, of: 3 });
  await api.wait(800);
  return done('Your plan is as it was');
};

const kiwiDown: Scenario = async (api) => {
  const found = api.offers('down');
  await tool(
    api,
    'search_flights',
    'Checking flights',
    1000,
    'Live fares did not answer',
    'degraded',
  );
  if (found.status !== 'not_needed') {
    api.emit('flight_offers', { offers: found.offers, source: found.status });
  }
  return done(
    found.offers.length ? 'Showing fares from an earlier check' : 'I could not check live fares',
  );
};

const askUser: Scenario = async (api) => {
  await api.wait(200);
  api.emit('ask_user', {
    questionId: api.newId(),
    question: 'Which area would you like to stay in?',
    choices: [
      { id: 'ubud', label: 'Ubud', detail: 'Close to the temples in your plan' },
      { id: 'sanur', label: 'Sanur', detail: 'Calm beach' },
    ],
    suggestedId: 'ubud',
  });
  return done('Waiting for your choice');
};

/** Works until something is written into it. */
const listen: Scenario = async (api) => {
  api.emit('tool.started', {
    callId: api.newId(),
    tool: 'check_rides',
    label: 'Checking the rides',
  });
  const said = await api.nextMessage();
  return done(`Heard: ${said}`);
};

/** What longer work looks like: words in between, an answer with links and times, several questions. */
const longWork: Scenario = async (api) => {
  const doc = api.read();
  const day = doc.days.find((d) => deriveLegs(doc, d).length > 0);
  const ride = day && deriveLegs(doc, day)[0]!;
  api.emit('commentary', {
    text: 'I take this as a slower trip with less time in the car. First I look at the rides.',
  });
  await tool(api, 'check_rides', 'Checking every ride', 900, 'Checked the rides');
  api.emit('commentary', { text: '**Day 1** is the hard one, so I try two ways out of it.' });
  await tool(api, 'edit_trip', 'Trying a lighter day', 700, 'Tried: 2 stops, same cost');
  await tool(api, 'edit_trip', 'Trying another stay', 700, 'Tried: 1 stop, Rp 600.000 less');
  api.keepInMind('Less time in the car');
  if (ride) {
    api.emit('references', {
      stops: [
        { id: 's1', itemId: ride.from.id },
        { id: 's2', itemId: ride.to.id },
      ],
      times: [
        {
          id: 'r1',
          rides: { of: 'ride', fromItemId: ride.from.id, toItemId: ride.to.id },
          mode: null,
          beforeRunId: null,
        },
      ],
    });
  }
  api.emit('text.delta', {
    text: ride
      ? `The ride from [[s1|${ride.from.label}]] to [[s2|${ride.to.label}]] takes [[r1|]]. That is not much, but the day has too many of them:\n\n- **A lighter day** keeps the stay and moves two stops.\n- **Another stay** saves the morning ride on every day.`
      : 'There are no rides in this plan yet.',
  });
  api.emit('questions', {
    questionId: api.newId(),
    intro: null,
    questions: [
      {
        id: 'q1',
        question: 'Which way should I go?',
        multiple: false,
        choices: [
          {
            id: 'lighter',
            label: 'A lighter day',
            detail: 'Two stops move to a calmer day',
            effect: { deltaIdr: 0, changes: 2, needsYes: false },
          },
          {
            id: 'stay',
            label: 'Another stay',
            detail: 'Closer to most stops, but without a pool',
            effect: { deltaIdr: -600_000, changes: 1, needsYes: true },
          },
        ],
        suggestedId: 'lighter',
      },
      {
        id: 'q2',
        question: 'What may go if there is no room?',
        multiple: true,
        choices: [
          { id: 'coffee', label: 'Coffee stops', detail: null, effect: null },
          { id: 'markets', label: 'Markets', detail: null, effect: null },
          { id: 'views', label: 'Viewpoints', detail: null, effect: null },
        ],
      },
    ],
  });
  return done('Two ways to a calmer trip');
};

/** An answer that names a stop in almost every line, as after a change of the whole trip. */
const manyStops: Scenario = async (api) => {
  const doc = api.read();
  const stops: { id: string; itemId: string }[] = [];
  const mark = (item: Item) => {
    const id = `s${stops.length + 1}`;
    stops.push({ id, itemId: item.id });
    return `[[${id}|${item.label}]]`;
  };
  const days = doc.days.flatMap((day, i) => {
    const [first, second, third] = itemsInDay(doc, day.id).filter((s) => s.type !== 'note');
    if (!first || !second) return [];
    const last = third ? `, then ${mark(third)} before the evening` : '';
    return [
      `- **Day ${i + 1}**: Start at ${mark(first)} and go on to ${mark(second)} at ${second.startTime ?? 'noon'}${last}.`,
    ];
  });
  const text = `Every day now starts later and ends close to your stay.\n\nTo match your flights:\n${days.join('\n')}\n\nThe plan stays within your budget, before local rides.`;
  api.emit('references', { stops, times: [] });
  api.emit('text.delta', { text });
  return done('The days fit your flights now');
};

const research: Scenario = async (api) => {
  api.emit('thought.delta', {
    fresh: true,
    text: '**Checking local etiquette**\n\nI will look up current visitor advice and opening patterns before answering.',
  });
  await tool(api, 'web_research', 'Reading local advice', 800, 'Found 1 source');
  const { destinations, timeZone } = api.read().brief;
  const temples = INDONESIAN_ZONES.has(timeZone.value);
  api.emit('text.delta', {
    text: temples
      ? 'Temples ask for covered shoulders and knees, and a sarong is usually lent at the gate. Go before nine to walk around in peace.'
      : `Popular places in ${destinations.value[0] ?? 'the city'} are busiest from late morning. Go early, and check the opening hours on the day itself.`,
  });
  api.emit('research_citations', {
    citations: [{ title: 'Example travel advice', url: 'https://example.com/advice' }],
    searchSuggestionsHtml: `<div style="font:13px system-ui,sans-serif;display:inline-block;border:1px solid #d5d8df;border-radius:99px;padding:6px 14px">${temples ? 'what to wear in a temple' : 'quiet hours at popular places'}</div>`,
  });
  return done('Here is what I found');
};

/** Checks forked stops one by one in schedule order; stopping early leaves the rest unchecked. */
const remix: Scenario = async (api) => {
  const initialDoc = api.read();
  api.setCheckingDays(initialDoc.days.map((d) => d.id));
  const origin = initialDoc.brief.origin.value ?? 'Jakarta';
  const destination = initialDoc.brief.destinations.value[0] ?? 'Bali';
  const groundOnly = isGroundOnlyPair(origin, destination);

  const searches: Promise<void>[] = [
    tool(api, 'search_places', `Verifying stops in ${destination}`, 600, 'Checked local places'),
  ];
  if (!groundOnly) {
    searches.unshift(
      tool(
        api,
        'search_flights',
        `Checking ${origin} to ${destination} flights`,
        700,
        'Found 5 offers',
      ),
    );
  }
  await Promise.all(searches);

  const found = api.offers();
  if (found.status !== 'not_needed') {
    api.emit('flight_offers', { offers: found.offers, source: found.status });
  }

  const travelers =
    initialDoc.brief.travelers.value.adults +
    initialDoc.brief.travelers.value.children +
    initialDoc.brief.travelers.value.infants;
  const baseOps = buildFlightAndStayOps(api, api.read(), {
    origin,
    destination,
    groundOnly,
    checkIn: '14:00',
    flightAmountIdr: found.offers[0]?.amountIdr ?? 1_680_000 * travelers,
    // The original's costs are per person, like everything a story publishes.
    stayAmountIdr: roundTenK(
      api.remixCosts()?.stay
        ? api.remixCosts()!.stay! * travelers
        : 850_000 * Math.max(1, Math.ceil(travelers / 2)),
    ),
    offer: found.offers[0] ?? null,
  });
  if (baseOps.length) api.edit(baseOps);

  // The original's prices belong to its owner's dates; these are new estimates for this group.
  const costs = api.remixCosts();
  const priced = Object.values(api.read().items)
    .filter((i) => !i.bookingId)
    .map((i) => ({ itemId: i.id, type: i.type, label: i.label }));
  // Meals and tickets keep their own share, so the comparison names what really changed.
  for (const food of [true, false]) {
    const own = priced.filter((i) => (i.type === 'food') === food);
    const each = food ? (costs?.food ?? 500_000) : (costs?.activity ?? 300_000);
    api.edit(estimateOps(api, own, (each * travelers) / totalWeight(own)));
  }

  const doc = api.read();
  const originalSet = new Set(api.remixOriginalIds());
  const orderedIds = [
    ...doc.days.flatMap((d) => itemsInDay(doc, d.id).map((i) => i.id)),
    ...itemsInDay(doc, null).map((i) => i.id),
  ].filter((id) => originalSet.has(id));

  // One stop changes, for another of its kind and price. Without a real one, everything stays.
  const alike = (stop: { type: string; label: string }) =>
    `${stop.type} ${wantIn(stop.label)?.one} ${priceWeight(stop.type, stop.label)} ${sensibleStart(stop.label).join()}`;
  const [adaptId, replacement] =
    orderedIds
      .map((id) => doc.items[id]!)
      .filter((i) => i.type === 'activity' || i.type === 'food')
      // People copy a trip for its meals; those stay.
      .filter((i) => !/breakfast|brunch|lunch|dinner/i.test(i.label))
      .flatMap((i) => {
        const other = placesFor(doc, destination).find(
          (e) => !ANYWHERE.some((a) => a.label === e.label) && alike(e) === alike(i),
        );
        return other ? [[i.id, other] as const] : [];
      })[0] ?? [];

  for (const [i, itemId] of orderedIds.entries()) {
    await api.wait(450);
    if (replacement && itemId === adaptId) {
      const bookingId = doc.items[itemId]?.bookingId;
      api.edit([
        {
          type: 'update_item',
          itemId,
          patch: { label: replacement.label, placeId: replacement.placeId },
        },
        ...(bookingId
          ? [{ type: 'upsert_booking' as const, bookingId, patch: { title: replacement.label } }]
          : []),
      ]);
      api.markChecked(itemId, 'Closer to your next stop');
    } else {
      api.markChecked(itemId);
    }
    // Release days whose forked stops are all checked.
    const current = api.read();
    const stillChecking = current.days
      .filter((d) =>
        itemsInDay(current, d.id).some(
          (item) => originalSet.has(item.id) && orderedIds.indexOf(item.id) > i,
        ),
      )
      .map((d) => d.id);
    api.setCheckingDays(stillChecking);
  }
  settle(api, false);
  api.setCheckingDays([]);
  const money = budgetWords(api.read());
  api.emit('text.delta', { text: money.text });
  return done(
    money.over
      ? `Your version is ready, ${formatIdr(money.over)} over your budget`
      : 'Your version is ready',
    money.over
      ? ['Bring it under budget', 'Review changes']
      : ['Review changes', 'Compare flights'],
  );
};

/** Starts the free stops of a day later, by as much as the day allows. */
function startLater(api: ScenarioApi, dayId: string): number | null {
  const doc = api.read();
  const live = api.live();
  const free = timedItems(doc, dayId).filter((i) => i.type !== 'stay' && mayMove(doc, i));
  if (!free.length) return null;
  for (const by of [60, 45, 30, 15]) {
    const ops = free.map((i): TripOp => ({
      type: 'update_item',
      itemId: i.id,
      patch: { startTime: addMinutes(i.startTime!, by) },
    }));
    if (free.some((i) => addMinutes(i.startTime!, by) < i.startTime!)) continue;
    const result = previewOps(
      doc,
      ops,
      { actor: 'agent', baseVersion: doc.version, now: new Date().toISOString() },
      live,
    );
    if (result.status !== 'ok') continue;
    if (result.receipt.live.introduced.some((d) => d.severity !== 'info')) continue;
    api.edit(ops);
    return by;
  }
  return null;
}

const adapt: Scenario = async (api) => {
  await api.wait(300);
  const doc = api.read();
  const about = new Set(
    api.declined().flatMap((op) => ('itemId' in op ? (doc.items[op.itemId]?.dayId ?? []) : [])),
  );
  const ops = doc.days.flatMap((day) => {
    if (about.size && !about.has(day.id)) return [];
    const free = itemsInDay(doc, day.id).filter((i) => mayMove(doc, i));
    return rippleDay(doc, api.live(), day.id, new Set(free.map((i) => i.id))).ops;
  });
  if (ops.length) {
    api.edit(ops);
    api.emit('text.delta', { text: 'What you locked or booked stays as it is.' });
    const moved = ops.flatMap((op) => ('itemId' in op ? (doc.items[op.itemId]?.label ?? []) : []));
    return done(
      moved.length === 1
        ? `${moved[0]} moved instead`
        : `${moved.length} other stops moved instead`,
    );
  }
  const kept = api
    .declined()
    .flatMap((op) => ('itemId' in op ? (doc.items[op.itemId] ?? []) : []))
    .find((i) => !mayMove(doc, i));
  if (!kept) {
    api.emit('text.delta', {
      text: api.declined().some((op) => op.type === 'set_meta')
        ? 'I left your dates alone. What you booked depends on them.'
        : 'Nothing else has to move.',
    });
    return done('Your plan stays as it was');
  }
  const later = kept.dayId && startLater(api, kept.dayId);
  if (later) {
    api.emit('text.delta', {
      text: `${kept.label} stays at ${kept.startTime}. The rest of the day moves instead.`,
    });
    return done(
      `Day ${doc.days.findIndex((d) => d.id === kept.dayId) + 1} starts ${later} min later`,
    );
  }
  api.emit('text.delta', {
    text: `I found no way to do this without changing ${kept.label}, which is ${isBooked(bookingOf(doc, kept)) ? 'booked' : 'locked'}. Tell me what matters more and I try again.`,
  });
  return done('Your plan stays as it was');
};

const TAG_MAP: [string, ScenarioKey][] = [
  ['[slow]', 'slow'],
  ['[concurrent]', 'concurrent'],
  ['[approval]', 'approval'],
  ['[throttled]', 'throttled'],
  ['[retry]', 'retry'],
  ['[kiwi-down]', 'kiwi_down'],
  ['[ask]', 'ask'],
  ['[listen]', 'listen'],
  ['[long]', 'long'],
  ['[stops]', 'stops'],
  ['[research]', 'research'],
  ['[remix]', 'remix'],
  ['[adapt]', 'adapt'],
];

const SCENARIOS: Record<ScenarioKey, Scenario> = {
  cold_start: coldStart,
  revise,
  slow: slowTool,
  concurrent: concurrentEdit,
  approval,
  throttled,
  retry,
  kiwi_down: kiwiDown,
  ask: askUser,
  listen,
  long: longWork,
  stops: manyStops,
  research,
  remix,
  adapt,
};

export function pickScenarioKey(prompt: string, doc: TripDocument): ScenarioKey {
  const tag = TAG_MAP.find(([t]) => prompt.includes(t));
  if (tag) return tag[1];
  if (Object.keys(doc.items).length > 0) return 'revise';
  // A question about a trip that is still empty gets an answer. It is no wish to have it planned.
  const asks =
    doc.brief.destinations.value.length > 0 &&
    isQuestion(plainWords(prompt)) &&
    !parseTripPrompt(prompt, Date.now()).destination;
  return asks ? 'revise' : 'cold_start';
}

export function getScenario(key: ScenarioKey): Scenario {
  return SCENARIOS[key];
}

/** Convenience re-export for tests verifying flight time math. */
export { fromInstant, MINUTE_MS, toInstant };

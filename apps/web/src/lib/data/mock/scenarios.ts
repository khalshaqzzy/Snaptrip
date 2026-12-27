import {
  addDays,
  bookingOf,
  airportZone,
  computeLedger,
  departures,
  deriveLegs,
  diagnoseTrip,
  formatIdr,
  fromInstant,
  isBooked,
  itemsInDay,
  itemStart,
  leaveFrom,
  legTiming,
  MINUTE_MS,
  rippleDay,
  SnaptripError,
  timedItems,
  toInstant,
  type ApplyResult,
  type Blueprint,
  type CostSummary,
  type EphemeralLiveContext,
  type Item,
  type Offer,
  type RunEvent,
  type RunEventType,
  type RunScope,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { findBlueprintByDestination } from './blueprints.js';
import { parseTripPrompt } from './parser.js';
import { blueprintPlaceId } from './places.js';
import type { ScenarioKey } from './state.js';
import { airportForCity, isGroundOnlyPair } from './travel.js';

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
  /** What was asked right before this message, if anything. */
  lastQuestion(): string | null;
  /** Cost per person of the copied trip, by kind. */
  remixCosts(): CostSummary['byCategory'] | null;
  newId(): string;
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
    { type: 'food', label: 'Specialty pour-over in Penestanan', key: 'penestanan-coffee' },
    { type: 'activity', label: 'Campuhan ridge afternoon walk', key: 'campuhan-ridge' },
    { type: 'food', label: 'Jimbaran sunset seafood grill', key: 'jimbaran-sunset' },
    { type: 'activity', label: 'Ubud contemporary craft gallery', key: 'ubud-gallery' },
  ],
  yogyakarta: [
    { type: 'food', label: 'Kotabaru roastery coffee break', key: 'kotabaru-coffee' },
    { type: 'activity', label: 'Kotagede silver workshop lane', key: 'kotagede-silver' },
    { type: 'food', label: 'Alun-Alun evening street snacks', key: 'alun-alun-snacks' },
  ],
  singapore: [
    { type: 'food', label: 'Kaya toast and kopi stop', key: 'kopi-stop' },
    { type: 'activity', label: 'Botanic Gardens shaded walk', key: 'botanic-gardens' },
    { type: 'food', label: 'Lau Pa Sat evening satay', key: 'lau-pa-sat' },
  ],
  bandung: [
    { type: 'food', label: 'Cihapit market coffee and pastries', key: 'cihapit-coffee' },
    { type: 'activity', label: 'Dago Pakar forest overlook', key: 'dago-pakar' },
  ],
  tokyo: [
    { type: 'food', label: 'Kiyosumi neighbourhood espresso bar', key: 'kiyosumi-coffee' },
    { type: 'activity', label: 'Nezu museum garden walk', key: 'nezu-garden' },
  ],
  seoul: [
    { type: 'food', label: 'Euljiro alley coffee roaster', key: 'euljiro-coffee' },
    { type: 'activity', label: 'Cheonggyecheon evening stream walk', key: 'cheonggyecheon' },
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
          amountIdr: input.flightAmountIdr,
        },
      },
      { type: 'link_booking', target: { kind: 'item', itemId: outId }, bookingId: flightBookingId },
      { type: 'link_booking', target: { kind: 'item', itemId: inId }, bookingId: flightBookingId },
    );
  }

  if (doc.days.length >= 2) {
    // A copied trip already says where it checks in.
    const known = itemsInDay(doc, firstDay.id).find((i) => i.type === 'stay');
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
          label: `Guesthouse near ${input.destination} centre`,
          startDate: firstDay.date,
          endDate: lastDay.date,
          startTime: '14:00',
          durationMin: 60,
        },
      });
    }
    ops.push(
      {
        type: 'upsert_booking',
        bookingId: stayBookingId,
        patch: {
          title: `${input.destination} stay (${doc.days.length - 1} nights)`,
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
  flies: boolean,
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
  return Array.from({ length: totalDays }, (_, day) => {
    const raw = bp?.days[day]
      ? bp.days[day]!.stops.filter((s) => s.type !== 'stay').map((s): Stop => ({
          type: s.type as Stop['type'],
          label: s.label,
          startTime: s.startTime ?? '10:00',
          durationMin: s.durationMin ?? 90,
          placeId: blueprintPlaceId(bp.slug, s.key),
        }))
      : extras.filter((e) => !used.has(e.label)).slice(0, 2);
    // After landing and checking in, and before leaving for the flight home.
    let cursor = day === 0 && flies ? '15:30' : '05:00';
    const last = day === totalDays - 1 && flies ? '13:30' : '20:30';
    return raw
      .map((s) => ({ ...s, window: sensibleStart(s.label) }))
      .sort((a, b) => (a.window[0] < b.window[0] ? -1 : a.window[0] > b.window[0] ? 1 : 0))
      .sort((a, b) => (bp?.days[day] ? a.startTime.localeCompare(b.startTime) : 0))
      .flatMap(({ window, ...s }) => {
        const startTime = [s.startTime, cursor, window[0]].sort().at(-1)!;
        if (used.has(s.label) || startTime > window[1] || startTime > last) return [];
        used.add(s.label);
        cursor = addMinutes(startTime, s.durationMin + 30);
        return [{ ...s, startTime }];
      });
  });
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
function budgetWords(doc: TripDocument): { over: number; text: string } {
  const { projectedIdr, remainingIdr } = computeLedger(doc);
  const over = Math.max(0, -(remainingIdr ?? 0));
  return {
    over,
    text:
      remainingIdr === null
        ? `The estimate is ${formatIdr(projectedIdr)}.`
        : over
          ? `The estimate is ${formatIdr(projectedIdr)}, ${formatIdr(over)} more than you want to spend.`
          : `The estimate is ${formatIdr(projectedIdr)}, which leaves ${formatIdr(remainingIdr)} before rides.`,
  };
}

const JAVA = /jakarta|bogor|bandung|semarang|yogyakarta|solo|surabaya|malang/i;
/** Whether someone asked to go by train, car or bus where that is possible. */
const goesByLand = (prompt: string, origin: string, destination: string) =>
  /\b(by|naik|pakai|with a) (night )?(train|car|bus|kereta|mobil)\b/i.test(prompt) &&
  JAVA.test(origin) &&
  JAVA.test(destination);

const coldStart: Scenario = async (api) => {
  const existing = api.read();
  const parsed = parseTripPrompt(api.prompt, Date.now());
  const destination = parsed.destination ?? existing.brief.destinations.value[0] ?? null;

  if (!destination) {
    await api.wait(250);
    api.emit('ask_user', {
      questionId: api.newId(),
      question: 'Where would you like to go?',
      choices: [
        { id: 'bali', label: 'Bali', detail: 'Temples, coffee, and coast' },
        { id: 'yogyakarta', label: 'Yogyakarta', detail: 'Heritage and street food' },
        { id: 'singapore', label: 'Singapore', detail: 'Easy MRT city break' },
        { id: 'tokyo', label: 'Tokyo', detail: 'Neighbourhood walks and dining' },
      ],
    });
    return done('Tell me a destination and I will draft your trip');
  }

  const bp = findBlueprintByDestination(destination);
  const dayCount =
    parsed.days ?? (existing.days.length > 0 ? existing.days.length : null) ?? bp?.days.length ?? 3;
  const startDefault = new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10);
  const dates = parsed.dates ??
    existing.brief.dates.value ?? {
      startDate: startDefault,
      endDate: addDays(startDefault, dayCount - 1),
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
  const travelersCount =
    parsed.travelers ??
    (existing.brief.travelers.provenance === 'stated' ? existing.brief.travelers.value.adults : 2);
  const travelersProvenance = parsed.travelers
    ? 'stated'
    : existing.brief.travelers.provenance === 'stated'
      ? 'stated'
      : 'assumed';
  const budgetIdr = parsed.budgetIdr ?? existing.brief.targetBudgetIdr.value;
  const timeZone = bp?.timeZone ?? existing.brief.timeZone.value;

  const planLabels = [
    'Trip brief',
    'Flights and stay',
    ...Array.from({ length: dayCount }, (_, i) => `Day ${i + 1}`),
    'Check timing and budget',
  ];
  emitPlan(api, planLabels, 0);

  await api.wait(700);
  api.edit([
    {
      type: 'set_meta',
      patch: {
        title: { value: `${dayCount} days in ${destination}`, provenance: 'assumed' },
        destinations: {
          value: [destination],
          provenance: parsed.destination ? 'stated' : existing.brief.destinations.provenance,
        },
        origin: { value: origin, provenance: originProvenance },
        dates: { value: dates, provenance: datesProvenance },
        travelers: {
          value: { adults: travelersCount, children: 0, infants: 0 },
          provenance: travelersProvenance,
        },
        ...(budgetIdr !== null && {
          targetBudgetIdr: {
            value: budgetIdr,
            provenance: parsed.budgetIdr ? 'stated' : existing.brief.targetBudgetIdr.provenance,
          },
        }),
        ...(bp && { interests: { value: [...bp.tags], provenance: 'assumed' } }),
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
        `Checking ${origin} to ${destination} flights for ${travelersCount}`,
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
  const rawStay =
    ((bp?.byCategory.stay ?? 1_200_000) / Math.max(1, (bp?.days.length ?? 3) - 1)) *
    nights *
    Math.max(1, Math.ceil(travelersCount / 2));
  const rawExtras =
    ((bp?.byCategory.food ?? 700_000) + (bp?.byCategory.activity ?? 400_000)) * travelersCount;
  const room = budgetIdr ? budgetIdr * 0.94 - flightAmountIdr : null;
  const scale = room === null ? 1 : Math.min(1.1, Math.max(0.55, room / (rawStay + rawExtras)));
  const stayAmountIdr = roundTenK(rawStay * scale);
  const planned = planStops(bp, destination, scaffold.days.length, !groundOnly);
  const unitIdr = (rawExtras * scale) / totalWeight(planned.flat());

  await api.wait(900);
  const baseOps = buildFlightAndStayOps(api, api.read(), {
    origin,
    destination,
    groundOnly,
    flightAmountIdr,
    stayAmountIdr,
    offer: found.offers[0] ?? null,
  });
  if (baseOps.length) api.edit(baseOps);

  const days = api.read().days;
  for (const [i, day] of days.entries()) {
    emitPlan(api, planLabels, 2 + i);
    await api.wait(750);
    const stops = (planned[i] ?? []).map((stop) => ({ ...stop, itemId: api.newId() }));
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
    'Routes and hours checked',
  );
  settle(api, true);
  const finalDoc = api.read();
  const findings = diagnoseTrip(finalDoc, api.live());
  emitPlan(api, planLabels, planLabels.length, planLabels.length);
  await api.wait(600);

  const assumptions: string[] = [];
  if (originProvenance === 'assumed') assumptions.push(`departing from ${origin}`);
  if (datesProvenance === 'assumed') assumptions.push(`starting ${dayText(dates.startDate)}`);
  if (travelersProvenance === 'assumed')
    assumptions.push(`${travelersCount} ${travelersCount === 1 ? 'traveler' : 'travelers'}`);

  const money = budgetWords(finalDoc);
  api.emit('text.delta', { text: `${money.text} ` });
  if (groundOnly && origin.toLowerCase() !== destination.toLowerCase()) {
    api.emit('text.delta', {
      text: `The way from ${origin} and back is not in it yet. Add it as a stop when you have a ticket. `,
    });
  }
  if (assumptions.length) {
    api.emit('text.delta', {
      text: `I assumed ${assumptions.join(' and ')}. Change that in the trip details. `,
    });
  }
  const free = finalDoc.days.flatMap((d, i) =>
    itemsInDay(finalDoc, d.id).every((item) => item.type === 'stay') ? [i + 1] : [],
  );
  const elsewhere = parsed.others.length
    ? `${new Intl.ListFormat('en-GB').format(parsed.others)} ${parsed.others.length > 1 ? 'are' : 'is'} not planned yet. `
    : '';
  if (free.length) {
    api.emit('text.delta', {
      text: `${dayList(free)} ${free.length > 1 ? 'are' : 'is'} still free. ${elsewhere}Tell me what you like and I fill ${free.length > 1 ? 'them' : 'it'}.`,
    });
  } else if (elsewhere) {
    api.emit('text.delta', { text: elsewhere });
  } else if (!findings.some((f) => f.severity !== 'info' && f.dayId)) {
    api.emit('text.delta', { text: 'Every day fits, with time for the rides.' });
  }

  const suggestions = [
    ...(money.over ? ['Bring it under budget'] : []),
    ...(free[0] ? [`Fill Day ${free[0]}`] : []),
    ...(groundOnly ? [] : ['Compare flights']),
    'Compare stays',
  ];
  return done(
    money.over
      ? `Your ${days.length} days are drafted, ${formatIdr(money.over)} over your budget`
      : `Your ${days.length} days in ${destination} are drafted`,
    suggestions.slice(0, 2),
  );
};

/** Leaves enough time for the flight home, and takes a car where a walk would eat the day. */
function settle(api: ScenarioApi, mayRemove: boolean): void {
  for (let round = 0; round < 3; round++) {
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
    if (!earlier && !mayRemove) break;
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
    if (!stop || !mayRemove) break;
    api.edit([{ type: 'remove_item', itemId: stop.id }]);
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

/** Moves what overlaps or runs late. With nothing to move, takes out the longest detour. */
function fixTiming(api: ScenarioApi, days: TripDocument['days']): Outcome {
  const doc = api.read();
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
    if (stuck) api.emit('text.delta', { text: stuck });
    return done(stuck ? 'Moved what could move' : 'The timing works now');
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
      const travel = () => {
        const min = Math.round(road().reduce((sum, l) => sum + l.min, 0));
        return min < 90 ? `${min} min` : `${(min / 60).toFixed(1)} h`;
      };
      api.edit([park(detour.item)]);
      const rest = itemsInDay(api.read(), day.id).filter(
        (i) => VISITS.has(i.type) && mayMove(doc, i),
      );
      const still = diagnoseTrip(api.read(), api.live()).some((f) => f.id === long.id);
      if (!still || !rest.length) {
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
  if (/breakfast|brunch|toast/i.test(item.label) || at < '10:30')
    return local ? 'Breakfast at a local warung' : 'Breakfast at a neighbourhood cafe';
  if (/dinner|evening|night/i.test(item.label) || at >= '17:00')
    return local ? 'Warung dinner nearby' : 'Simple local dinner nearby';
  return local ? 'Nasi campur at a warung' : 'Lunch at a food hall';
}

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
    .filter(
      (m, i, all) =>
        all.findIndex((o) => simplerMeal(doc, o.item) === simplerMeal(doc, m.item)) === i,
    )
    .slice(0, 2);
  if (!meals.length) {
    api.emit('text.delta', {
      text: where
        ? `I found nothing cheaper for ${where} that is still the same kind of stop.`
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
  const from = free ? addMinutes(fromInstant(free, landing.endZone).time, 30) : '10:00';
  const has = new Set(Object.values(doc.items).map((i) => i.label));
  const pool = [...extraStopsForCity(destination), ...ANYWHERE].filter((s) => !has.has(s.label));
  const stops = [
    {
      stop: pool.find((s) => s.type === 'activity' && sensibleStart(s.label)[0] < '10:00'),
      at: '10:00',
    },
    {
      stop: pool.find((s) => s.type === 'food' && sensibleStart(s.label)[1] >= '12:30'),
      at: '12:30',
    },
  ].flatMap(({ stop, at }) => {
    if (!stop) return [];
    const startTime = [at, sensibleStart(stop.label)[0]].sort().at(-1)!;
    return startTime < from ? [] : [{ ...stop, startTime, itemId: api.newId() }];
  });
  if (landing && !stops.length && from <= '19:30') {
    const dinner = pool.find((s) => sensibleStart(s.label)[0] === '17:00');
    if (dinner) {
      stops.push({
        ...dinner,
        startTime: [from, '17:00'].sort().at(-1)!,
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

async function fillDay(
  api: ScenarioApi,
  day: { id: string },
  destination: string,
): Promise<Outcome> {
  const number = api.read().days.findIndex((d) => d.id === day.id) + 1;
  const added = addIdeas(api, day, destination);
  if (!added.length) {
    const flies = itemsInDay(api.read(), day.id).some((i) => i.type === 'flight');
    api.emit('text.delta', {
      text: flies
        ? 'The flight takes most of this day. I would keep the rest of it free.'
        : 'Tell me what you feel like, and I look for it.',
    });
    return done(flies ? `Day ${number} is best left free` : 'I have no new ideas for this day');
  }
  await tool(api, 'compute_routes', 'Checking the rides', 500, 'Checked the rides');
  settle(api, false);
  api.emit('text.delta', { text: `${added.join(' and ')}, with time for the rides.` });
  const next = api
    .read()
    .days.findIndex((d) => itemsInDay(api.read(), d.id).every((i) => i.type === 'stay'));
  return done(`Day ${number} has a plan`, next >= 0 ? [`Fill Day ${next + 1}`] : []);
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
  api.edit([
    {
      type: 'update_item',
      itemId: stay.id,
      patch: { label: `Guesthouse in ${area}`, placeId: null },
    },
  ]);
  api.emit('text.delta', {
    text: 'The price is still the old estimate. Compare stays for a new one.',
  });
  return done(`You now stay in ${area}`, ['Compare stays']);
}

/** Stops with a roof, going by their names. */
const INDOORS =
  /gallery|museum|coffee|caf[eé]|roast|kopi|espresso|market|class|workshop|tasting|kitchen|library|lunch|dinner|noodle|ramen/i;

const revise: Scenario = async (api) => {
  const doc = api.read();
  const prompt = api.prompt.trim();
  const destination = doc.brief.destinations.value[0] ?? 'Bali';

  // 1. "Use <option label>"
  const useMatch = /^use\s+(.+)$/i.exec(prompt);
  if (useMatch) {
    const nextLabel = useMatch[1]!.trim();
    // An area answers where to stay. It is never the name of a stop.
    if (AREAS.has(nextLabel)) return stayIn(api, nextLabel);
    const target =
      (api.scope?.itemId ? doc.items[api.scope.itemId] : null) ??
      Object.values(doc.items).find((i) => api.lastQuestion()?.includes(`"${i.label}"`)) ??
      Object.values(doc.items).find((i) => !i.locked && i.type !== 'flight' && i.type !== 'stay');
    await api.wait(300);
    if (target) {
      api.edit([{ type: 'update_item', itemId: target.id, patch: { label: nextLabel } }]);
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

  const named = Number(/\bday (\d+)\b/i.exec(prompt)?.[1] ?? 0);
  const askedDay =
    doc.days[named - 1] ?? doc.days.find((d) => d.id === api.scope?.dayId) ?? undefined;
  const askedItem = api.scope?.itemId ? doc.items[api.scope.itemId] : undefined;

  // 2. Fix / rebalance / conflict / around / less travel
  if (/\b(fix|rebalance|conflict|around|cut|shorten|rapikan|bentrok|geser)\b/i.test(prompt)) {
    await tool(api, 'compute_routes', 'Checking schedule timing', 600, 'Checked timing');
    return fixTiming(api, askedDay ? [askedDay] : doc.days);
  }

  // 3. Cheaper / budget / hemat: a lower price needs another place, never just another number.
  if (/\b(cheaper|budget|hemat|murah)\b/i.test(prompt)) {
    await tool(api, 'search_places', 'Looking for cheaper places', 700, 'Compared prices');
    return cheaper(api, askedItem, askedDay);
  }

  // 4. Add / coffee / food / sunset
  if (/^fill\b/i.test(prompt) && askedDay) {
    await tool(api, 'search_places', `Looking for ideas in ${destination}`, 700, 'Found ideas');
    return fillDay(api, askedDay, destination);
  }
  if (/\b(add|coffee|food|sunset|tambah|kopi|makan|sore)\b/i.test(prompt)) {
    await tool(api, 'search_places', `Looking for a spot in ${destination}`, 500, 'Found an idea');
    const bp = findBlueprintByDestination(destination);
    const existingLabels = new Set(Object.values(doc.items).map((i) => i.label.toLowerCase()));
    const pool = [
      ...(bp?.days.flatMap((d) =>
        d.stops.map((s) => ({
          type: s.type,
          label: s.label,
          placeId: blueprintPlaceId(bp.slug, s.key),
        })),
      ) ?? []),
      ...extraStopsForCity(destination).map((e) => ({
        type: e.type,
        label: e.label,
        placeId: mockPlace(destination, e.key),
      })),
    ].filter((s) => !existingLabels.has(s.label.toLowerCase()));

    const wantsCoffee = /\b(coffee|kopi)\b/i.test(prompt);
    const wantsFood = /\b(food|makan)\b/i.test(prompt);
    const wantsSunset = /\b(sunset|sore)\b/i.test(prompt);
    const chosen = (wantsCoffee &&
      pool.find((s) => /coffee|roast|kopi|pour-over|espresso/i.test(s.label))) ||
      (wantsSunset && pool.find((s) => /sunset|evening|cliff|ridge/i.test(s.label))) ||
      (wantsFood && pool.find((s) => s.type === 'food')) ||
      pool[0] || {
        type: 'food' as const,
        label: `Local coffee stop in ${destination}`,
        placeId: `mock-extra-coffee`,
      };

    const targetDay =
      askedDay ??
      [...doc.days].sort(
        (a, b) =>
          itemsInDay(doc, a.id).filter((i) => i.type !== 'note').length -
          itemsInDay(doc, b.id).filter((i) => i.type !== 'note').length,
      )[0];
    if (!targetDay) {
      api.emit('text.delta', {
        text: 'Set trip dates first so I can place the new stop on a day.',
      });
      return done('Add dates first');
    }
    const flightHome = (i: Item) => i.type === 'flight' && targetDay.id === doc.days.at(-1)?.id;
    const before = timedItems(doc, targetDay.id)
      .filter((i) => !flightHome(i))
      .at(-1);
    const free = before && (leaveFrom(before) ?? itemStart(before));
    const startTime = free ? addMinutes(fromInstant(free, before.endZone).time, 45) : '10:00';
    const itemId = api.newId();
    api.edit([
      {
        type: 'add_item',
        itemId,
        dayId: targetDay.id,
        item: {
          type: chosen.type,
          label: chosen.label,
          startTime,
          durationMin: 75,
          placeId: chosen.placeId,
        },
      },
      ...estimateOps(api, [{ itemId, ...chosen }], 45_000 * travelersOf(doc)),
    ]);
    await tool(api, 'compute_routes', 'Checking the ride there', 500, 'Checked the ride');
    const leg = deriveLegs(api.read(), targetDay).find((l) => l.to.id === itemId);
    const ride = leg && legTiming(leg, api.live()).travelMin;
    if (free && ride) {
      // A quarter of an hour to spare, on a round quarter.
      const { time } = fromInstant(free + (ride + 15) * 60_000, before.endZone);
      const fits = addMinutes(time, (15 - (Number(time.slice(3)) % 15)) % 15);
      if (fits !== startTime) {
        api.edit([{ type: 'update_item', itemId, patch: { startTime: fits } }]);
      }
    }
    const at = api.read().items[itemId]?.startTime ?? startTime;
    api.emit('text.delta', {
      text: `It is on Day ${doc.days.indexOf(targetDay) + 1} at ${at}${before ? `, after ${before.label}` : ''}, with time for the ride.`,
    });
    return done(`Added ${chosen.label}`);
  }

  // 5. Indoor / closer / alternatives
  if (/\b(indoors?|rains?|closer|alternatives?|dekat|hujan|ganti)\b/i.test(prompt)) {
    await api.wait(300);
    const free = doc.days
      .flatMap((d) => itemsInDay(doc, d.id))
      .filter((i) => mayMove(doc, i) && i.type !== 'stay' && i.type !== 'note');
    const target =
      askedItem ??
      free.find((i) => prompt.toLowerCase().includes(i.label.toLowerCase())) ??
      free.find((i) => !INDOORS.test(i.label)) ??
      free[0];
    const dry = /\b(indoors?|rains?|hujan)\b/i.test(prompt);
    const used = new Set(Object.values(doc.items).map((i) => i.label));
    const extras = extraStopsForCity(destination).filter(
      (e) => !used.has(e.label) && (!dry || INDOORS.test(e.label)),
    );
    api.emit('ask_user', {
      questionId: api.newId(),
      question: target
        ? `Which alternative would you like instead of "${target.label}"?`
        : 'Which option do you prefer?',
      choices: [
        {
          id: 'alt-1',
          label: extras[0]?.label ?? `Indoor gallery in ${destination}`,
          detail: 'Sheltered and central',
        },
        {
          id: 'alt-2',
          label: extras[1]?.label ?? `Neighbourhood cafe in ${destination}`,
          detail: 'Short ride away',
        },
        {
          id: 'alt-3',
          label: extras[2]?.label ?? `Covered market in ${destination}`,
          detail: 'Good in rain or heat',
        },
      ],
    });
    return done('Pick one of the alternatives');
  }

  // 6. Default: diagnose and report 1-2 true facts from the trip
  await api.wait(300);
  const findings = diagnoseTrip(doc, api.live());
  const ledger = computeLedger(doc);
  const stopCount = Object.values(doc.items).filter((i) => i.type !== 'note').length;
  const topFinding = findings[0];
  api.emit('text.delta', {
    text: `${stopCount} stops over ${doc.days.length} days come to ${formatIdr(ledger.projectedIdr)}. `,
  });
  api.emit('text.delta', {
    text: topFinding
      ? `One thing to check: ${topFinding.message.replace(/\.$/, '')}.`
      : 'Timing and budget look healthy right now.',
  });
  return done('Checked your trip');
};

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
  api.edit([{ type: 'update_item', itemId: item.id, patch: { startTime: '15:00' } }]);
  return done('This change needs your approval');
};

const throttled: Scenario = async (api) => {
  await api.wait(500);
  throw new SnaptripError('RATE_LIMITED', 'Koper is busy. Your trip is still editable.');
};

const kiwiDown: Scenario = async (api) => {
  const found = api.offers('down');
  await tool(
    api,
    'search_flights',
    'Checking flights',
    1000,
    'Live fares are unavailable right now',
    'degraded',
  );
  if (found.status !== 'not_needed') {
    api.emit('flight_offers', { offers: found.offers, source: found.status });
  }
  return done('I could not check live fares. Your plan is unchanged');
};

const askUser: Scenario = async (api) => {
  await api.wait(200);
  api.emit('ask_user', {
    questionId: api.newId(),
    question: 'Which area would you like to stay in?',
    choices: [
      { id: 'ubud', label: 'Ubud', detail: 'Quiet, inland' },
      { id: 'sanur', label: 'Sanur', detail: 'Calm beach' },
    ],
  });
  return done('Waiting for your choice');
};

const research: Scenario = async (api) => {
  await tool(api, 'web_research', 'Reading local advice', 800, 'Found 1 source');
  api.emit('text.delta', {
    text: 'Temples ask for covered shoulders and knees, and a sarong is usually lent at the gate. Go before nine to walk around in peace.',
  });
  api.emit('research_citations', {
    citations: [{ title: 'Example travel advice', url: 'https://example.com/advice' }],
    searchSuggestionsHtml:
      '<div style="font:14px system-ui,sans-serif">Example search suggestion</div>',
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
    flightAmountIdr: found.offers[0]?.amountIdr ?? 1_680_000 * travelers,
    stayAmountIdr: roundTenK(
      (api.remixCosts()?.stay ?? 850_000) * Math.max(1, Math.ceil(travelers / 2)),
    ),
    offer: found.offers[0] ?? null,
  });
  if (baseOps.length) api.edit(baseOps);

  // The original's prices belong to its owner's dates; these are new estimates for this group.
  const costs = api.remixCosts();
  const priced = Object.values(api.read().items)
    .filter((i) => !i.bookingId)
    .map((i) => ({ itemId: i.id, type: i.type, label: i.label }));
  const pool = ((costs?.food ?? 500_000) + (costs?.activity ?? 300_000)) * travelers;
  api.edit(estimateOps(api, priced, pool / totalWeight(priced)));

  const doc = api.read();
  const originalSet = new Set(api.remixOriginalIds());
  const orderedIds = [
    ...doc.days.flatMap((d) => itemsInDay(doc, d.id).map((i) => i.id)),
    ...itemsInDay(doc, null).map((i) => i.id),
  ].filter((id) => originalSet.has(id));

  // One meal changes, for another meal.
  const labels = new Set(Object.values(doc.items).map((i) => i.label));
  const swap = extraStopsForCity(destination).find((e) => !labels.has(e.label));
  const adaptId =
    orderedIds.find((id) => doc.items[id]?.type === swap?.type) ?? orderedIds[1] ?? orderedIds[0];
  const replacement = swap?.label ?? `Local roastery in ${destination}`;

  for (const [i, itemId] of orderedIds.entries()) {
    await api.wait(450);
    if (itemId === adaptId) {
      const bookingId = doc.items[itemId]?.bookingId;
      api.edit([
        { type: 'update_item', itemId, patch: { label: replacement } },
        ...(bookingId
          ? [{ type: 'upsert_booking' as const, bookingId, patch: { title: replacement } }]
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

const adapt: Scenario = async (api) => {
  await api.wait(300);
  const doc = api.read();
  const ops = doc.days.flatMap((day) => {
    const free = itemsInDay(doc, day.id).filter((i) => mayMove(doc, i));
    return rippleDay(doc, api.live(), day.id, new Set(free.map((i) => i.id))).ops;
  });
  if (ops.length) {
    api.edit(ops);
    api.emit('text.delta', {
      text: 'I moved other stops instead. What you locked or booked stays as it is.',
    });
    return done('Worked around it');
  }
  const kept = api
    .declined()
    .flatMap((op) => ('itemId' in op ? (doc.items[op.itemId] ?? []) : []))
    .find((i) => !mayMove(doc, i));
  if (!kept) {
    api.emit('text.delta', { text: 'Nothing else has to move.' });
    return done('Your plan stays as it was');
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
  ['[kiwi-down]', 'kiwi_down'],
  ['[ask]', 'ask'],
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
  kiwi_down: kiwiDown,
  ask: askUser,
  research,
  remix,
  adapt,
};

export function pickScenarioKey(prompt: string, doc: TripDocument): ScenarioKey {
  const tag = TAG_MAP.find(([t]) => prompt.includes(t));
  if (tag) return tag[1];
  return Object.keys(doc.items).length > 0 ? 'revise' : 'cold_start';
}

export function getScenario(key: ScenarioKey): Scenario {
  return SCENARIOS[key];
}

/** Convenience re-export for tests verifying flight time math. */
export { fromInstant, MINUTE_MS, toInstant };

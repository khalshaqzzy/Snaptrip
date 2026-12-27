import {
  addDays,
  bookingOf,
  airportZone,
  computeLedger,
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

function dayStopsFromBlueprint(
  bp: Blueprint | null,
  destination: string,
  dayIndex: number,
  totalDays: number,
  hasFlightOnDay1: boolean,
  hasReturnFlightOnLastDay: boolean,
) {
  const extras = extraStopsForCity(destination);
  const rawStops =
    bp && dayIndex < bp.days.length
      ? bp.days[dayIndex]!.stops.filter((s) => s.type !== 'stay').map((s) => ({
          type: s.type,
          label: s.label,
          startTime: s.startTime ?? '10:00',
          durationMin: s.durationMin ?? 90,
          placeId: blueprintPlaceId(bp.slug, s.key),
        }))
      : [0, 1].map((n) => {
          const ex = extras[(dayIndex * 2 + n) % extras.length]!;
          return {
            type: ex.type,
            label: ex.label,
            startTime: n === 0 ? '09:30' : '13:30',
            durationMin: 90,
            placeId: `mock-${destination.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${ex.key}`,
          };
        });

  // Avoid colliding with arrival and check-in on Day 1 or the departure flight on the last day.
  let cursor = dayIndex === 0 && hasFlightOnDay1 ? '15:30' : null;
  const maxStart = dayIndex === totalDays - 1 && hasReturnFlightOnLastDay ? '13:30' : '20:30';

  return rawStops
    .map((s) => {
      let start = s.startTime;
      if (cursor && start < cursor) start = cursor;
      cursor = addMinutes(start, s.durationMin + 30);
      return { ...s, startTime: start };
    })
    .filter((s) => s.startTime <= maxStart);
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
          : `The estimate is ${formatIdr(projectedIdr)}, which leaves ${formatIdr(remainingIdr)}.`,
  };
}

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

  const groundOnly = isGroundOnlyPair(origin, destination);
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
  if (found.status !== 'not_needed') {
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
  const stopsOf = (i: number, total: number) =>
    dayStopsFromBlueprint(bp, destination, i, total, !groundOnly, !groundOnly);
  const allStops = scaffold.days.flatMap((_, i) => stopsOf(i, scaffold.days.length));
  const unitIdr = (rawExtras * scale) / totalWeight(allStops);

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
    const stops = stopsOf(i, days.length).map((stop) => ({ ...stop, itemId: api.newId() }));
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
  if (assumptions.length) {
    api.emit('text.delta', {
      text: `I assumed ${assumptions.join(' and ')}. Change that in the trip details. `,
    });
  }
  if (!findings.some((f) => f.severity !== 'info' && f.dayId)) {
    api.emit('text.delta', { text: 'Every day fits, rides included.' });
  }

  const suggestions = [
    ...(money.over ? ['Bring it under budget'] : []),
    ...(groundOnly ? [] : ['Compare flights']),
    'Compare stays',
  ];
  return done(
    money.over
      ? `Your ${days.length} days are drafted, a little over budget`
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
    const late = Number(/(\d+) min late/.exec(missed.message)?.[1] ?? 0);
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
  for (let round = 0; round < 6; round++) {
    const doc = api.read();
    const clash = diagnoseTrip(doc, api.live()).find((f) => f.severity === 'error' && f.dayId);
    if (!clash) break;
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

const revise: Scenario = async (api) => {
  const doc = api.read();
  const prompt = api.prompt.trim();
  const destination = doc.brief.destinations.value[0] ?? 'Bali';

  // 1. "Use <option label>"
  const useMatch = /^use\s+(.+)$/i.exec(prompt);
  if (useMatch) {
    const nextLabel = useMatch[1]!.trim();
    const target =
      (api.scope?.itemId ? doc.items[api.scope.itemId] : null) ??
      Object.values(doc.items).find((i) => !i.locked && i.type !== 'flight' && i.type !== 'stay');
    await api.wait(300);
    if (target) {
      api.edit([{ type: 'update_item', itemId: target.id, patch: { label: nextLabel } }]);
      api.emit('text.delta', { text: `It takes the place of ${target.label}.` });
      return done(`Updated to ${nextLabel}`);
    }
    api.emit('text.delta', { text: 'No flexible stop was found to update.' });
    return done('Nothing changed');
  }

  // 2. Fix / rebalance / conflict / around
  if (/\b(fix|rebalance|conflict|around|rapikan|bentrok|geser)\b/i.test(prompt)) {
    await tool(api, 'compute_routes', 'Checking schedule timing', 600, 'Checked timing');
    const live = api.live();
    const days = api.scope?.dayId ? doc.days.filter((d) => d.id === api.scope!.dayId) : doc.days;
    const ops: TripOp[] = [];
    const movedLabels: string[] = [];
    for (const day of days) {
      const unlocked = new Set(
        itemsInDay(doc, day.id)
          .filter(
            (i) =>
              !i.locked &&
              i.type !== 'flight' &&
              !isBooked(i.bookingId ? (doc.bookings[i.bookingId] ?? null) : null),
          )
          .map((i) => i.id),
      );
      const { ops: dayOps } = rippleDay(doc, live, day.id, unlocked);
      for (const op of dayOps) {
        ops.push(op);
        if (op.type === 'update_item') {
          const item = doc.items[op.itemId];
          if (item) movedLabels.push(`${item.label} to ${op.patch.startTime ?? ''}`.trim());
        }
      }
    }
    if (ops.length) {
      api.edit(ops);
      api.emit('text.delta', {
        text: `Moved ${movedLabels.join(', ')}, so nothing overlaps.`,
      });
      return done('Schedule rebalanced');
    }
    api.emit('text.delta', {
      text: 'No stop has to move.',
    });
    return done('Schedule looks clear');
  }

  // 3. Cheaper / budget / hemat: a lower price needs another place, never just another number.
  if (/\b(cheaper|budget|hemat|murah)\b/i.test(prompt)) {
    await tool(api, 'search_places', 'Looking for cheaper places', 700, 'Compared prices');
    const stay = Object.values(doc.items).find((i) => i.type === 'stay');
    const stayBooked = stay ? isBooked(bookingOf(doc, stay)) : false;
    const meals = Object.values(doc.items)
      .flatMap((item) => {
        const booking = bookingOf(doc, item);
        const own =
          item.type === 'food' && !item.locked && booking?.priceSource === 'ai_estimate'
            ? booking.amountIdr
            : null;
        return own && booking?.paymentStatus === 'unbooked' ? [{ item, booking, own }] : [];
      })
      .sort((a, b) => b.own - a.own)
      .slice(0, 2);
    if (!meals.length) {
      api.emit('text.delta', {
        text: stayBooked
          ? 'Your stay is booked, and the other prices are yours or paid. I leave those alone.'
          : 'The other prices are yours or paid. The stay is where you can still save.',
      });
      return done('Nothing to make cheaper on my own', stayBooked ? [] : ['Compare stays']);
    }
    const simple = INDONESIAN_ZONES.has(doc.brief.timeZone.value)
      ? ['Warung dinner nearby', 'Nasi campur at a warung']
      : ['Simple local dinner nearby', 'Lunch at a food hall'];
    const saved = meals.reduce((sum, m) => sum + m.own - roundTenK(m.own * 0.45), 0);
    api.edit(
      meals.flatMap(({ item, booking, own }, i): TripOp[] => [
        {
          type: 'update_item',
          itemId: item.id,
          patch: { label: simple[i]!, placeId: null },
        },
        {
          type: 'upsert_booking',
          bookingId: booking!.id,
          patch: { title: simple[i]!, amountIdr: roundTenK(own * 0.45) },
        },
      ]),
    );
    api.emit('text.delta', {
      text: `${meals.map((m) => m.item.label).join(' and ')} made way for something simpler. ${budgetWords(api.read()).text}`,
    });
    return done(`Saved ${formatIdr(saved)} on meals`, stayBooked || !stay ? [] : ['Compare stays']);
  }

  // 4. Add / coffee / food / sunset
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
        placeId: `mock-${destination.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${e.key}`,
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

    const named = Number(/\bday (\d+)\b/i.exec(prompt)?.[1] ?? 0);
    const targetDay =
      doc.days[named - 1] ??
      (api.scope?.dayId ? doc.days.find((d) => d.id === api.scope!.dayId) : null) ??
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
  if (/\b(indoor|closer|alternatives?|dekat|hujan|ganti)\b/i.test(prompt)) {
    await api.wait(300);
    const target = api.scope?.itemId ? doc.items[api.scope.itemId] : firstItem(api);
    const extras = extraStopsForCity(destination);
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
  return done('Live fares are unavailable; the rest of the plan is ready');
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
  api.emit('research_citations', {
    citations: [{ title: 'Example travel advice', url: 'https://example.com/advice' }],
    searchSuggestionsHtml: '<div>Example search suggestion</div>',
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
    money.over ? 'Your version is ready, a little over budget' : 'Your version is ready',
    ['Review changes', money.over ? 'Bring it under budget' : 'Compare flights'],
  );
};

const adapt: Scenario = async (api) => {
  await api.wait(300);
  const doc = api.read();
  const live = api.live();
  const ops = doc.days.flatMap((day) => {
    const free = itemsInDay(doc, day.id).filter(
      (i) => !i.locked && i.type !== 'flight' && !isBooked(bookingOf(doc, i)),
    );
    return rippleDay(doc, live, day.id, new Set(free.map((i) => i.id))).ops;
  });
  if (ops.length) api.edit(ops);
  api.emit('text.delta', {
    text: ops.length
      ? 'I moved other stops instead. What you locked or booked stays as it is.'
      : 'What you locked or booked stays as it is, and nothing else has to move.',
  });
  return done(ops.length ? 'Worked around it' : 'Your plan already works');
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

import {
  addDays,
  airportZone,
  computeLedger,
  diagnoseTrip,
  formatIdr,
  fromInstant,
  isBooked,
  itemsInDay,
  MINUTE_MS,
  rippleDay,
  SnaptripError,
  toInstant,
  type ApplyResult,
  type Blueprint,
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
        afterItemId: null,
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

  // Budget allocation: when a target budget was stated, aim for ~85% of it across all bookings.
  const nights = Math.max(1, scaffold.days.length - 1);
  const rawFlight = found.offers[0]?.amountIdr ?? 1_680_000 * travelersCount;
  const rawStay = Math.round(
    ((bp?.byCategory.stay ?? 1_200_000) / Math.max(1, (bp?.days.length ?? 3) - 1)) *
      nights *
      Math.max(1, Math.ceil(travelersCount / 2)),
  );
  const rawExtras = Math.round(
    ((bp?.byCategory.food ?? 700_000) + (bp?.byCategory.activity ?? 400_000)) * travelersCount,
  );
  const rawTotal = (groundOnly ? 0 : rawFlight) + rawStay + rawExtras;
  const scale = budgetIdr ? (budgetIdr * 0.85) / Math.max(1, rawTotal) : 1;

  const flightAmountIdr = roundTenK(rawFlight * scale);
  const stayAmountIdr = roundTenK(rawStay * scale);
  const perStopBudget = roundTenK((rawExtras * scale) / Math.max(2, scaffold.days.length * 2));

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
    const stops = dayStopsFromBlueprint(bp, destination, i, days.length, !groundOnly, !groundOnly);
    const ops: TripOp[] = [];
    for (const s of stops) {
      const itemId = api.newId();
      ops.push({
        type: 'add_item',
        itemId,
        dayId: day.id,
        item: {
          type: s.type,
          label: s.label,
          startTime: s.startTime,
          durationMin: s.durationMin,
          placeId: s.placeId,
        },
      });
      if (s.type === 'food' || s.type === 'activity') {
        const bookingId = api.newId();
        ops.push(
          {
            type: 'upsert_booking',
            bookingId,
            patch: {
              title: s.label,
              category: s.type === 'food' ? 'food' : 'activity',
              amountIdr: perStopBudget,
            },
          },
          { type: 'link_booking', target: { kind: 'item', itemId }, bookingId },
        );
      }
    }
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
  const finalDoc = api.read();
  const findings = diagnoseTrip(finalDoc, api.live());
  emitPlan(api, planLabels, planLabels.length, planLabels.length);
  await api.wait(600);

  const assumptions: string[] = [];
  if (originProvenance === 'assumed') assumptions.push(`departing from ${origin}`);
  if (datesProvenance === 'assumed') assumptions.push(`starting ${dayText(dates.startDate)}`);
  if (travelersProvenance === 'assumed')
    assumptions.push(`${travelersCount} ${travelersCount === 1 ? 'traveler' : 'travelers'}`);

  const ledger = computeLedger(finalDoc);
  const assumptionSentence = assumptions.length
    ? `I assumed ${assumptions.join(' and ')}. Change that in the trip details.`
    : 'Everything follows the dates and details you gave.';
  const noteSentence =
    findings.length > 0
      ? ` The estimate is ${formatIdr(ledger.projectedIdr)} and ${findings.length === 1 ? 'one thing needs' : `${findings.length} things need`} a look.`
      : ` The estimate is ${formatIdr(ledger.projectedIdr)} and nothing overlaps.`;

  api.emit('text.delta', { text: 'Flights, a place to stay and every day have a first version. ' });
  api.emit('text.delta', { text: assumptionSentence });
  api.emit('text.delta', { text: noteSentence });

  const suggestions = groundOnly
    ? ['Find a cheaper stay', 'Add a coffee stop']
    : ['Compare flights for this trip', 'Find a cheaper stay'];
  return done(`Your ${days.length} days in ${destination} are drafted`, suggestions.slice(0, 2));
};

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

  // 3. Cheaper / budget / hemat
  if (/\b(cheaper|budget|hemat|murah)\b/i.test(prompt)) {
    await api.wait(400);
    const candidates = Object.values(doc.bookings)
      .filter(
        (b) =>
          b.paymentStatus === 'unbooked' &&
          b.amountIdr !== null &&
          (b.priceSource === 'ai_estimate' || b.priceSource === 'user_edited'),
      )
      .sort((a, b) => (b.amountIdr ?? 0) - (a.amountIdr ?? 0));
    const target = candidates[0];
    if (!target || target.amountIdr === null) {
      api.emit('text.delta', { text: 'There are no unbooked estimates left to trim.' });
      return done('No unbooked estimates to lower');
    }
    const lower = roundTenK(target.amountIdr * 0.8);
    const result = api.edit([
      {
        type: 'upsert_booking',
        bookingId: target.id,
        patch: { title: `Value ${target.title}`, amountIdr: lower },
      },
    ]);
    if (result.status === 'needs_approval') {
      api.emit('text.delta', {
        text: `Lowering "${target.title}" to ${formatIdr(lower)} needs your approval because you set that price.`,
      });
      return done('Approval needed to change your price');
    }
    api.emit('text.delta', {
      text: `Trimmed "${target.title}" from ${formatIdr(target.amountIdr)} to ${formatIdr(lower)}.`,
    });
    return done('Lowered the largest estimate');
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

    const targetDay =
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
    const dayStops = itemsInDay(doc, targetDay.id).filter((i) => i.startTime);
    const lastTime = dayStops.at(-1)?.startTime ?? '14:00';
    const nextTime = addMinutes(lastTime, 120);
    api.edit([
      {
        type: 'add_item',
        itemId: api.newId(),
        dayId: targetDay.id,
        item: {
          type: chosen.type,
          label: chosen.label,
          startTime: nextTime,
          durationMin: 75,
          placeId: chosen.placeId,
        },
      },
    ]);
    api.emit('text.delta', {
      text: `It is on Day ${doc.days.indexOf(targetDay) + 1} at ${nextTime}, after your last stop.`,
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
  throw new SnaptripError('RATE_LIMITED', 'The assistant is busy. Your trip is still editable.');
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
    stayAmountIdr: 850_000 * Math.max(1, initialDoc.days.length - 1),
    offer: found.offers[0] ?? null,
  });
  if (baseOps.length) api.edit(baseOps);

  const doc = api.read();
  const originalSet = new Set(api.remixOriginalIds());
  const orderedIds = [
    ...doc.days.flatMap((d) => itemsInDay(doc, d.id).map((i) => i.id)),
    ...itemsInDay(doc, null).map((i) => i.id),
  ].filter((id) => originalSet.has(id));

  const adaptIndex = orderedIds.length > 1 ? 1 : 0;
  const replacement =
    extraStopsForCity(destination)[0]?.label ?? `Local roastery in ${destination}`;

  for (const [i, itemId] of orderedIds.entries()) {
    await api.wait(450);
    if (i === adaptIndex) {
      api.edit([{ type: 'update_item', itemId, patch: { label: replacement } }]);
      api.markChecked(
        itemId,
        `Swapped for a nearby ${destination} stop that fits your schedule better`,
      );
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
  api.setCheckingDays([]);
  return done('Your version is ready', ['Review changes', 'Compare flights']);
};

const adapt: Scenario = async (api) => {
  await api.wait(300);
  api.emit('text.delta', { text: 'Kept all your locked and booked items untouched.' });
  return done('Kept your protected items');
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

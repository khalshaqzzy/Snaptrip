import {
  REGION_MODES,
  regionForCity,
  supportsMode,
  addDays,
  airportForCity,
  airportLocation,
  applyOps,
  bookingOf,
  isBooked,
  BRIEF_DEFAULTS,
  checkInAfter,
  chooseOfferOps,
  daysBetween,
  distanceKm,
  fromInstant,
  itemsInDay,
  itemEnd,
  itemStart,
  legId,
  MAX_SETUP_DAYS,
  moveOps,
  nightsOf,
  retimeOps,
  type CountedPer,
  payersOn,
  roomsOf,
  unitsOf,
  SnaptripError,
  stayEstimateIdr,
  titleForDays,
  zoneForCity,
  type BriefKey,
  type Diagnostic,
  type EphemeralLiveContext,
  type Item,
  type OpOf,
  type TripDocument,
  type TripOp,
  type Offer,
} from '@snaptrip/shared';
import { z } from 'zod';
import { isMeant } from '../maps/meant.js';
import { movesChosen } from './findings.js';
import type { Names } from './names.js';
import { quote } from './plan-view.js';

/** A stop as it is, for the moment when it goes. */
export function stopInWords(doc: TripDocument, item: Item): string {
  const day = doc.days.findIndex((d) => d.id === item.dayId) + 1;
  const time = item.startTime ? ` at ${item.startTime}` : '';
  return `${item.type} ${quote(item.label)} ${day ? `on Day ${day}${time}` : 'in Ideas'}`;
}

/** When nobody said when, a trip starts far enough ahead to find fares and rooms. */
const AHEAD_DAYS = 45;
/** The fastest way over land there is, a train that stops nowhere. */
const FASTEST_KMH = 250;
/** Between two parts of one way, such as a drive to the port and the ferry. */
const LONGEST_WAIT = 4 * 3_600_000;

const Text = z.string().trim().min(1).max(200);
const Time = z
  .string()
  .regex(/^\d{1,2}:\d\d$/)
  .transform((time) => time.padStart(5, '0'))
  .describe('HH:MM, local time');
const Day = z.int().min(0).max(60).describe('number of the day; 0 is Ideas, without a day');
const Stop = z.string().describe('short name such as s3');
const Money = z.int().min(0).max(10_000_000_000);
const Mode = z.enum(['DRIVE', 'TRANSIT', 'TWO_WHEELER', 'WALK', 'BICYCLE']);
const place = Text.optional().describe(
  'the real place to put it on the map: its name and area, with the city when the trip has several, or a short name such as p2. Leave out when no single place is meant',
);
const cost = {
  cost_idr: Money.optional().describe('your estimate in rupiah; the server does all sums'),
  cost_per: z.enum(['person', 'group']).default('person'),
};
const anyway = z
  .boolean()
  .default(false)
  .describe('true only when the traveler insisted after hearing that it does not fit');
const why = z
  .string()
  .max(80)
  .optional()
  .describe('for a copied trip: why this stop changed, in a few words for the traveler');

/** What the model may ask for. Everything becomes operations of the shared engine. */
export const ChangeSchema = z.discriminatedUnion('do', [
  z
    .object({
      do: z.literal('set_trip'),
      title: Text.optional().describe(
        'at most 30 characters, such as “Coffee and temples in Bali”; no dates, people or origin, which stand beside it',
      ),
      origin: Text.optional(),
      destination: Text.optional().describe('one city or island; of several, the first one'),
      and_then: z
        .array(Text)
        .max(3)
        .optional()
        .describe('further cities or islands of the same trip, in the order they are visited'),
      start_date: z.iso.date().optional(),
      days: z.int().min(1).max(60).optional(),
      adults: z.int().min(1).max(9).optional(),
      children: z.int().min(0).max(8).optional(),
      infants: z.int().min(0).max(4).optional(),
      partly: z
        .array(
          z.object({
            people: z.int().min(1).max(8),
            from_day: z.int().min(1).max(60).optional(),
            to_day: z.int().min(1).max(60).optional(),
          }),
        )
        .max(4)
        .optional()
        .describe(
          'people of this group who are not there on every day: somebody who joins on Day 4 counts in adults and is { people: 1, from_day: 4 } here. Rooms, prices and cars then follow the days. [] when everybody is there all the time',
        ),
      budget_idr: Money.nullable().optional().describe('for the whole group; null removes it'),
      interests: z.array(Text).max(20).optional(),
      pace: z.enum(['relaxed', 'balanced', 'packed']).optional(),
      getting_around: z.enum(['AUTO', ...Mode.options]).optional(),
      time_zone: Text.optional().describe('IANA name, only for a place that is not well known'),
      stated: z
        .array(z.string())
        .default([])
        .describe('the names of these fields that the traveler said themselves'),
    })
    .describe('facts about the whole trip'),
  z
    .object({
      do: z.literal('add_stop'),
      day: Day,
      type: z
        .enum(['activity', 'food', 'transfer', 'note'])
        .describe(
          'transfer: only a train, ferry or drive between two towns, with duration_min from door to door. The app adds every other ride itself, also to and from the airport',
        ),
      label: Text.describe('your own words, such as "Coffee and breakfast in Seminyak"'),
      place,
      start_time: Time.optional().describe(
        'HH:MM, needed on a day. Not before the landing or after the flight home. Breakfast 05:00 to 11:00, lunch 10:30 to 15:00, dinner from 16:30',
      ),
      duration_min: z.int().min(5).max(1440).optional(),
      notes: z.string().max(500).optional(),
      ...cost,
      anyway,
    })
    .describe('a new stop; one that is in the plan already is refused, so move or change that one'),
  z
    .object({
      do: z.literal('set_stay'),
      stop: Stop.optional().describe('the stay to change; leave out to add one'),
      label: Text.optional(),
      place,
      check_in_day: z.int().min(1).max(60).optional(),
      check_out_day: z.int().min(1).max(60).optional(),
      check_in_time: Time.optional(),
      nightly_min_idr: Money.optional().describe(
        'usual price of one room for one night, from; a new stay needs both. The same place keeps its price: a cheaper stay is another place with its own label',
      ),
      nightly_max_idr: Money.optional().describe('and up to'),
      rooms: z
        .int()
        .min(1)
        .max(20)
        .optional()
        .describe(
          'only when this stay needs other rooms than one for every two people who are there; its price follows',
        ),
      price_from_traveler: z
        .boolean()
        .default(false)
        .describe('true only when the traveler named this price themselves'),
      why,
    })
    .describe('where the group sleeps; one price for all nights and rooms is worked out from it'),
  z
    .object({
      do: z.literal('change_stop'),
      stop: Stop,
      label: Text.optional().describe('a new label for another place needs its place too'),
      type: z.enum(['activity', 'food', 'transfer', 'note']).optional(),
      place,
      start_time: Time.optional(),
      duration_min: z.int().min(5).max(1440).optional(),
      notes: z.string().max(500).optional(),
      ...cost,
      why,
    })
    .describe(
      'another place needs its cost_idr too. Not for flights (use_fare) or stays (set_stay)',
    ),
  z
    .object({
      do: z.literal('move_stop'),
      stop: Stop,
      day: Day,
      after: Stop.optional().describe('put it right after this stop'),
      start_time: Time.optional().describe('leave out to let the server find one that fits'),
      anyway,
    })
    .describe('to another day or place in the day'),
  z.object({ do: z.literal('remove_stop'), stop: Stop }),
  z
    .object({ do: z.literal('use_fare'), fare: z.string().describe('short name such as o1') })
    .describe('puts the flights of a fare into the plan, or replaces the ones that are there'),
  z.object({
    do: z.literal('set_ride'),
    from: Stop,
    to: Stop.describe('the stop right after it'),
    mode: Mode,
  }),
  z
    .object({ do: z.literal('set_day_mode'), day: Day, mode: Mode.nullable() })
    .describe('how to get around on one day; null follows the trip'),
  z
    .object({ do: z.literal('fix'), finding: z.string().describe('short name such as f1') })
    .describe('applies the fix that a finding says is available'),
]);
export type ChangeRequest = z.infer<typeof ChangeSchema>;
type Request<T extends ChangeRequest['do']> = Extract<ChangeRequest, { do: T }>;

/** The cities of the trip once this change is made, or null when it does not name one. */
export function citiesAfter(doc: TripDocument, change: Request<'set_trip'>): string[] | null {
  const [first, ...further] = doc.brief.destinations.value;
  if (!change.destination && !(change.and_then && first)) return null;
  // What the plan says already stays as the traveler wrote it.
  const again = plain(change.destination ?? first!) === plain(first ?? '');
  // "In Yogyakarta" for a trip that goes on to Solo is no reason to forget Solo.
  const others = change.and_then ?? (again ? further : []);
  return [...new Set([again ? first! : change.destination!, ...others])];
}

const no = (message: string): never => {
  throw new SnaptripError('VALIDATION', message);
};

export interface DraftParts {
  names: Names;
  live: EphemeralLiveContext;
  /** Place names that were looked up before, by the words the model used. */
  places: ReadonlyMap<string, string | null | undefined>;
  findings: Diagnostic[];
  now: string;
  newId: () => string;
}

/**
 * A copy of the trip on which the changes of one call are tried, one after the other, each seeing
 * what the ones before it did. What works is sent to the real trip as one edit.
 */
export class Draft {
  readonly ops: TripOp[] = [];
  /** Stops this draft added or moved, with whether they were asked for in spite of a problem. */
  readonly placed = new Map<string, { anyway: boolean }>();
  readonly reasons: Record<string, string> = {};

  constructor(
    public doc: TripDocument,
    private readonly parts: DraftParts,
  ) {}

  /** Tries one change and says in a few words what it did. Throws when it cannot be done. */
  add(change: ChangeRequest): string {
    const before = { doc: this.doc, count: this.ops.length };
    try {
      return this.translate(change);
    } catch (error) {
      // Half a change is none.
      this.doc = before.doc;
      this.ops.length = before.count;
      throw error;
    }
  }

  use(ops: TripOp[]): void {
    const result = applyOps(this.doc, ops, {
      actor: 'agent',
      // Each step is an edit of its own, or the second one would count as a repeat.
      mutationId: `draft-${this.ops.length}`,
      baseVersion: this.doc.version,
      now: this.parts.now,
      newId: this.parts.newId,
      // Whether a change needs a yes is decided when it is sent. This is only a copy.
      approved: true,
    });
    if (result.status === 'error') throw new SnaptripError(result.error.code, result.error.message);
    if (result.status !== 'applied') return no('This change could not be tried');
    const known = new Set(this.doc.days.map((day) => day.id));
    this.doc = result.doc;
    const made = this.doc.days.filter((day) => !known.has(day.id));
    const dayIds = Object.fromEntries(made.map((day) => [day.date, day.id]));
    // The same days once it is saved, so that stops can be put on them in one edit.
    this.ops.push(
      ...ops.map((op) => (op.type === 'set_meta' && op.patch.dates ? { ...op, dayIds } : op)),
    );
  }

  private translate(change: ChangeRequest): string {
    switch (change.do) {
      case 'set_trip':
        return this.setTrip(change);
      case 'add_stop':
        return this.addStop(change);
      case 'set_stay':
        return this.setStay(change);
      case 'change_stop':
        return this.changeStop(change);
      case 'move_stop':
        return this.moveStop(change);
      case 'remove_stop': {
        const item = this.item(change.stop);
        const was = stopInWords(this.doc, item);
        this.use([{ type: 'remove_item', itemId: item.id }]);
        return `${change.stop} removed, which was ${was}`;
      }
      case 'use_fare':
        return this.useFare(change);
      case 'set_ride': {
        const [from, to] = [this.item(change.from), this.item(change.to)];
        const target = { scope: 'leg', fromItemId: from.id, toItemId: to.id } as const;
        const old = this.doc.legs[legId(from.id, to.id)];
        const bufferMin = old?.bufferMin ?? 0;
        this.use([{ type: 'set_mode', target: { ...target, mode: change.mode, bufferMin } }]);
        return `the ride from ${change.from} to ${change.to} is by ${change.mode}`;
      }
      case 'set_day_mode': {
        const day = this.day(change.day) ?? no('Ideas have no rides');
        this.use([
          { type: 'set_mode', target: { scope: 'day', dayId: day.id, mode: change.mode } },
        ]);
        return `Day ${change.day} goes ${change.mode ?? 'as the trip does'}`;
      }
      case 'fix': {
        const known = this.parts.names.findingOf(change.finding);
        const finding = this.parts.findings.find((f) => f.id === known?.id);
        const ops = finding?.quickFix?.ops ?? no('There is no fix for this one any more');
        const theirs = movesChosen(this.doc, ops);
        if (theirs) {
          no(
            `The fix would move ${this.parts.names.stop(theirs.id)}, whose time the traveler chose. Solve it with other stops, or say what does not fit`,
          );
        }
        this.use(ops);
        const moved = ops.flatMap((op) => ('itemId' in op ? [op.itemId] : []));
        const names = [...new Set(moved)].map((id) => this.parts.names.stop(id));
        return `${change.finding} fixed${names.length ? `, which changed ${names.join(', ')}` : ''}`;
      }
    }
  }

  // --- facts ---------------------------------------------------------------------------------------

  private setTrip(change: Request<'set_trip'>): string {
    const { brief } = this.doc;
    const stated = new Set(change.stated);
    // Koper never makes up a budget, whether or not it says where this one is from.
    if (change.budget_idr) stated.add('budget_idr');
    const patch: OpOf<'set_meta'>['patch'] = {};
    const set = <K extends BriefKey>(
      key: K,
      value: TripDocument['brief'][K]['value'],
      as: string,
    ) =>
      Object.assign(patch, {
        [key]: { value, provenance: stated.has(as) || stated.has(key) ? 'stated' : 'assumed' },
      });
    if (change.origin) set('origin', change.origin, 'origin');
    const cities = citiesAfter(this.doc, change);
    if (cities) {
      const news = JSON.stringify(cities) !== JSON.stringify(brief.destinations.value);
      if (news || brief.destinations.provenance !== 'stated') {
        set('destinations', cities, 'destination');
      }
      const zone = zoneForCity(cities[0]) ?? validZone(change.time_zone);
      if (zone) set('timeZone', zone, 'time_zone');
    }
    if (change.interests) set('interests', change.interests, 'interests');
    if (change.pace) set('pace', change.pace, 'pace');
    if (change.getting_around) {
      set('transportPreference', change.getting_around, 'getting_around');
    }
    const ways = this.waysAround(change);
    if (change.budget_idr !== undefined) set('targetBudgetIdr', change.budget_idr, 'budget_idr');
    const { adults, children, infants, partly } = change;
    if ([adults, children, infants, partly].some((said) => said !== undefined)) {
      const was = brief.travelers.value;
      const some = partly
        ? partly.map((p) => ({
            people: p.people,
            fromDay: p.from_day ?? 1,
            toDay: p.to_day ?? null,
          }))
        : was.partly;
      const party = {
        adults: adults ?? was.adults,
        children: children ?? was.children,
        infants: infants ?? was.infants,
        ...(some?.length && { partly: some }),
      };
      const said = ['adults', 'children', 'infants', 'partly'].some((name) => stated.has(name));
      set('travelers', party, said ? 'adults' : 'travelers');
      if (said) patch.travelers!.provenance = 'stated';
    }
    const cut = this.dates(change, stated, patch);
    const days = patch.dates?.value
      ? daysBetween(patch.dates.value.startDate, patch.dates.value.endDate) + 1
      : this.doc.days.length;
    const destination = new Intl.ListFormat('en-GB').format(
      patch.destinations?.value ?? brief.destinations.value,
    );
    const own = brief.title.value;
    const isOurs = own === BRIEF_DEFAULTS.title || /^\d+ days? in /.test(own);
    if (change.title) set('title', change.title, 'title');
    else if (isOurs && destination && days) {
      const title = titleForDays(`2 days in ${destination}`, days);
      if (title !== own) set('title', title, 'title');
    }
    const before = this.doc;
    this.use([{ type: 'set_meta', patch }]);
    const { recounted, guessed, open } = this.recount(before);
    const joins = this.doc.brief.travelers.value.partly?.length;
    return [
      `trip facts saved${cut}`,
      ...(ways ? [ways] : []),
      ...(recounted.length
        ? [
            `the estimates of ${recounted.join(', ')} were recounted for the people and nights there`,
          ]
        : []),
      ...(guessed.length
        ? [
            `of these, nobody had said what the prices of ${guessed.join(', ')} are for, so they were taken as a price for each person: correct those for the group with change_stop, cost_idr and cost_per`,
          ]
        : []),
      ...(open.length
        ? [
            `the prices of ${open.join(', ')} were NOT recounted, because nobody had said whether they are for a car or a ticket for each person: correct them with change_stop where it is a ticket`,
          ]
        : []),
      ...(this.doc.days.length && payersOn(this.doc, null) !== payersOn(before, null)
        ? [
            'only numbers changed so far. What the days themselves need now is still open: what these people like, where and when they come, who meets them and what waits for them',
          ]
        : []),
      ...(this.fareIsOld(before)
        ? [
            'the fare in the plan is for the old facts: search flights and use the same flight again',
          ]
        : []),
      ...(joins && partly
        ? [
            'fares are for those who are there from the first to the last day. How the others come and go is not in the plan, so say that',
          ]
        : []),
    ].join('; ');
  }

  /** In some countries Google has no routes for a car, or none for trains. */
  private waysAround(change: Request<'set_trip'>): string | null {
    const mode = change.getting_around;
    const region = regionForCity(change.destination ?? this.doc.brief.destinations.value[0]);
    if (!region || !mode || mode === 'AUTO') return null;
    if (supportsMode(region, mode) !== false) return null;
    return `there are no routes for ${mode} in that country, only for ${REGION_MODES[region].join(', ')}: use one of those or AUTO`;
  }

  private dates(
    { start_date: start, days: wanted }: Request<'set_trip'>,
    stated: ReadonlySet<string>,
    patch: OpOf<'set_meta'>['patch'],
  ): string {
    if (start === undefined && wanted === undefined) return '';
    const was = this.doc.brief.dates.value;
    const today = todayOf(this.parts.now);
    if (start && start < today) no('That first day is in the past');
    const startDate = start ?? was?.startDate ?? addDays(today, AHEAD_DAYS);
    const length = Math.min(MAX_SETUP_DAYS, wanted ?? (this.doc.days.length || 3));
    // "Four days" alone does not say when. The first day decides whether the dates are theirs.
    // What they said once stays theirs, also when only the length changes or the day is repeated.
    const known = startDate === was?.startDate && this.doc.brief.dates.provenance === 'stated';
    const theirs = known || (start !== undefined && stated.has('start_date'));
    patch.dates = {
      value: { startDate, endDate: addDays(startDate, length - 1) },
      provenance: theirs ? 'stated' : 'assumed',
    };
    return (wanted ?? 0) > MAX_SETUP_DAYS
      ? ` for the first ${MAX_SETUP_DAYS} days, which is the most`
      : '';
  }

  /**
   * Other people, days or nights change the agent's own estimates. Known prices stay what they are.
   * `guessed` was counted for each person and `open` was left alone, because nobody had said which.
   */
  private recount(before: TripDocument): {
    recounted: string[];
    guessed: string[];
    open: string[];
  } {
    const all = { recounted: [] as string[], guessed: [] as string[], open: [] as string[] };
    for (const booking of Object.values(this.doc.bookings)) {
      if (booking.priceSource !== 'ai_estimate' || !booking.amountIdr) continue;
      const item = Object.values(this.doc.items).find((i) => i.bookingId === booking.id);
      const old = item && before.items[item.id];
      if (!item || !old) continue;
      const unit = booking.per ?? 'person';
      const factor = unitsOf(this.doc, item, unit) / unitsOf(before, old, unit);
      if (factor === 1) continue;
      const name = this.parts.names.stop(item.id);
      const known = item.type === 'stay' || booking.per !== undefined;
      if (!known && booking.category === 'transport') {
        all.open.push(name);
        continue;
      }
      const amountIdr = Math.round((booking.amountIdr * factor) / 1000) * 1000;
      this.use([{ type: 'upsert_booking', bookingId: booking.id, patch: { amountIdr } }]);
      all.recounted.push(name);
      if (!known) all.guessed.push(name);
    }
    return all;
  }

  private fareIsOld(before: TripDocument): boolean {
    return Object.values(this.doc.bookings).some((booking) => {
      const [now, then] = [this.doc, before].map((d) => d.offers[booking.offerRef ?? '']?.outdated);
      return booking.paymentStatus === 'unbooked' && now === true && then === false;
    });
  }

  // --- stops ---------------------------------------------------------------------------------------

  private addStop(change: Request<'add_stop'>): string {
    const day = this.day(change.day);
    const visit = change.type === 'activity' || change.type === 'food';
    // It would stand in the plan twice: as a stop, and as the ride to it.
    if (change.type === 'transfer' && /\b(?:airport|bandara)\b/i.test(change.label)) {
      if (itemsInDay(this.doc, day?.id ?? null).some((i) => i.type === 'flight')) {
        no('The app adds the ride to or from the airport itself. Leave it out');
      }
    }
    if (change.type === 'transfer') this.isLongEnough(change.label, change.duration_min);
    if (visit && day && !change.start_time) no('A stop on a day needs a start_time');
    const usual = change.type === 'food' ? 60 : 90;
    if (visit && day && !change.anyway) {
      this.duringStay(day.id, change.start_time!, change.duration_min ?? usual);
    }
    const late = change.start_time && offHour(change.label, change.start_time);
    if (late && day && !change.anyway) no(`${late}. Find an hour for it there, or leave it out`);
    const placeId = this.placeId(change.place);
    const twin = Object.values(this.doc.items).find(
      (i) =>
        visit &&
        (i.type === 'activity' || i.type === 'food') &&
        (plain(i.label) === plain(change.label) || (placeId && i.placeId === placeId)),
    );
    if (twin) {
      no(`This is already in the plan as ${this.parts.names.stop(twin.id)}. Choose something else`);
    }
    const itemId = this.parts.newId();
    this.use([
      {
        type: 'add_item',
        itemId,
        dayId: day?.id ?? null,
        item: {
          type: change.type,
          label: change.label,
          placeId,
          ...(change.start_time && { startTime: change.start_time }),
          ...(change.type !== 'note' && { durationMin: change.duration_min ?? usual }),
          ...(change.notes && { notes: change.notes }),
        },
      },
    ]);
    this.price(itemId, change);
    if (day) this.placed.set(itemId, { anyway: change.anyway });
    if (day && change.type === 'transfer') this.settleIn(day.date);
    return `${this.parts.names.stop(itemId)} ${JSON.stringify(change.label)} added${this.unplaced(change.place, placeId)}`;
  }

  /** The way there is a stop of its own, and its length says when the first day can begin. */
  private isLongEnough(label: string, durationMin?: number): void {
    const { origin, destinations } = this.doc.brief;
    const [from, to] = [origin.value, destinations.value[0]].map((city) =>
      airportLocation(airportForCity(city ?? undefined) ?? ''),
    );
    // A ferry between two islands says nothing about the way from home.
    const names = (city: string | null | undefined) =>
      Boolean(city) && label.toLowerCase().includes(city!.toLowerCase());
    // The way to the port at home is a short one.
    const whole = names(origin.value) && destinations.value.some(names);
    const least = Math.max(15, whole && from && to ? (distanceKm(from, to) / FASTEST_KMH) * 60 : 0);
    if (durationMin === undefined) {
      no('A transfer needs duration_min: how long the whole way takes, from door to door');
    } else if (durationMin < least) {
      no(`${durationMin} minutes is too short for this way. Give duration_min from door to door`);
    }
  }

  /** Nobody is there before the landing or after the flight home, whether or not a ride is known. */
  private duringStay(dayId: string, startTime: string, durationMin: number): void {
    const index = this.doc.days.findIndex((d) => d.id === dayId);
    const flights = itemsInDay(this.doc, dayId).filter((i) => i.type === 'flight');
    const clock = (at: number | null, zone: string) => (at === null ? null : fromInstant(at, zone));
    if (index === 0 && flights[0]) {
      const lands = clock(itemEnd(flights[0]), flights[0].endZone);
      const { date } = this.doc.days[0]!;
      if (lands && `${date}T${startTime}` < `${lands.date}T${lands.time}`) {
        no(`The flight lands at ${lands.time}, so nothing can be planned before that`);
      }
    }
    const home = flights.at(-1);
    if (index === this.doc.days.length - 1 && home && (index > 0 || flights.length > 1)) {
      const leaves = clock(itemStart(home), home.startZone);
      const [h, m] = startTime.split(':').map(Number) as [number, number];
      const ends = h * 60 + m + durationMin;
      const [lh, lm] = (leaves?.time ?? '24:00').split(':').map(Number) as [number, number];
      if (ends > lh * 60 + lm) {
        no(`The flight home leaves at ${leaves!.time}, so nothing can be planned after that`);
      }
    }
  }

  private setStay(change: Request<'set_stay'>): string {
    const before = this.doc;
    const old = change.stop ? this.item(change.stop) : null;
    if (old && old.type !== 'stay') no(`${change.stop} is not a stay`);
    if (!this.doc.days.length) no('Set the dates of the trip first');
    const last = this.doc.days.length;
    const date = (number: number) => (this.day(number) ?? no('A stay needs a day')).date;
    const from = change.check_in_day ? date(change.check_in_day) : (old?.startDate ?? date(1));
    const to = change.check_out_day ? date(change.check_out_day) : (old?.endDate ?? date(last));
    if (to <= from) no('The check-out day has to be after the check-in day');
    const placeId = this.placeId(change.place);
    const itemId = old?.id ?? this.parts.newId();
    const fields = {
      startDate: from,
      endDate: to,
      ...(change.check_in_time && { startTime: this.checkIn(from, change.check_in_time) }),
    };
    if (old) {
      const renamed = change.label !== undefined && change.label !== old.label;
      const booking = bookingOf(this.doc, old);
      const patch = {
        ...fields,
        ...(change.label && { label: change.label }),
        ...((change.place || renamed) && { placeId: placeId ?? this.kept(old, change) }),
      };
      this.use([{ type: 'update_item', itemId, patch }]);
      if (renamed && booking) {
        const op = { bookingId: booking.id, patch: { title: change.label! } };
        this.use([{ type: 'upsert_booking', ...op }]);
      }
      // The time decides where it stands in the day, so a check-in can go behind the landing.
      if (change.check_in_time) {
        const { startTime } = this.doc.items[itemId]!;
        const op = { type: 'update_item', itemId, patch: { startTime } } as const;
        const [, move] = retimeOps(this.doc, op, this.parts.now);
        if (move) this.use([move]);
      }
    } else {
      const label = change.label ?? no('A new stay needs a label');
      this.use([
        {
          type: 'add_item',
          itemId,
          dayId: this.doc.days.find((d) => d.date === from)?.id ?? null,
          item: {
            type: 'stay',
            label,
            placeId,
            durationMin: 60,
            ...fields,
            startTime: fields.startTime ?? this.checkIn(from, '14:00'),
          },
        },
      ]);
    }
    const item = this.doc.items[itemId]!;
    const { nightly_min_idr: min, nightly_max_idr: max } = change;
    const was = old && bookingOf(this.doc, item);
    const roomsBefore = old ? roomsOf(before, old) : 0;
    const rooms = change.rooms ?? roomsOf(this.doc, item);
    // The same room does not get cheaper because a budget is tight.
    const same =
      was?.priceSource === 'ai_estimate' &&
      Boolean(was.amountIdr) &&
      plain(old!.label) === plain(item.label) &&
      old!.placeId === item.placeId &&
      !change.price_from_traveler;
    const priced = min !== undefined || max !== undefined;
    if (priced && !same) {
      const nightly = {
        nightlyMinIdr: Math.min(min ?? max!, max ?? min!),
        nightlyMaxIdr: Math.max(min ?? max!, max ?? min!),
      };
      this.amount(item, stayEstimateIdr(nightly, nightsOf(item), rooms));
    } else if (!old) no('A new stay needs nightly_min_idr and nightly_max_idr');
    else if (nightsOf(old) !== nightsOf(item) || rooms !== roomsBefore) {
      if (was?.priceSource === 'ai_estimate' && was.amountIdr) {
        const one = was.amountIdr / nightsOf(old) / roomsBefore;
        this.amount(item, Math.round(one * nightsOf(item) * rooms));
      }
    }
    const { bookingId } = this.doc.items[itemId]!;
    if (change.rooms !== undefined && bookingId) {
      this.use([{ type: 'upsert_booking', bookingId, patch: { rooms: change.rooms } }]);
    }
    if (change.why) this.reasons[itemId] = change.why;
    const done = old ? 'changed' : 'added';
    const kept =
      priced && same
        ? '; its price for a night stays what it was, because it is the same place. A cheaper stay is another place with a label of its own'
        : '';
    return `${this.parts.names.stop(itemId)} ${done}${kept}${this.unplaced(change.place, item.placeId)}`;
  }

  /** Rooms are ready from two, but nobody checks in before the landing or before the train is there. */
  private checkIn(date: string, usual: string): string {
    const there = this.arrivalOn(date);
    const end = there && itemEnd(there);
    const arrives = end ? fromInstant(Math.ceil(end / HALF_HOUR) * HALF_HOUR, there.endZone) : null;
    const from = arrives?.date === date && arrives.time > usual ? arrives.time : usual;
    const flight = itemsInDay(this.doc, this.doc.days[0]?.id ?? null).find(
      (i) => i.type === 'flight',
    );
    if (!flight?.endDate || !flight.endTime) return from;
    const { endDate: arriveDate, endTime: arriveTime } = flight;
    const international = flight.flight?.international;
    return checkInAfter({ arriveDate, arriveTime, international }, date, from);
  }

  /** The last ride of the way there: a drive to the port and the ferry are one way, an evening ride back is not. */
  private arrivalOn(date: string): Item | undefined {
    return this.waysOn(date).reduce<Item | undefined>((last, way) => {
      if (!last) return way;
      return itemStart(way)! - (itemEnd(last) ?? itemStart(last)!) <= LONGEST_WAIT ? way : last;
    }, undefined);
  }

  /** The trains, ferries and drives of a day, the first one first. */
  private waysOn(date: string): Item[] {
    const day = this.doc.days.find((d) => d.date === date);
    return itemsInDay(this.doc, day?.id ?? null)
      .filter((i) => i.type === 'transfer' && i.startTime)
      .sort((a, b) => itemStart(a)! - itemStart(b)!);
  }

  /** The stay is often planned before the way to it, so it waits for that now. */
  private settleIn(date: string): void {
    for (const stay of Object.values(this.doc.items)) {
      if (stay.type !== 'stay' || stay.startDate !== date || !stay.startTime) continue;
      if (stay.locked || isBooked(bookingOf(this.doc, stay))) continue;
      const startTime = this.checkIn(date, stay.startTime);
      if (startTime === stay.startTime) continue;
      const op = { type: 'update_item', itemId: stay.id, patch: { startTime } } as const;
      this.use(retimeOps(this.doc, op, this.parts.now));
    }
  }

  private changeStop(change: Request<'change_stop'>): string {
    const item = this.item(change.stop);
    if (item.type === 'stay') no('Use set_stay for a stay');
    if (item.type === 'flight') no('A flight changes only by choosing another fare with use_fare');
    const placeId = this.placeId(change.place);
    const renamed = change.label !== undefined && plain(change.label) !== plain(item.label);
    const patch: OpOf<'update_item'>['patch'] = {
      ...(change.label && { label: change.label }),
      ...(change.type && { type: change.type }),
      ...((change.place || renamed) && { placeId: placeId ?? this.kept(item, change) }),
      ...(change.notes !== undefined && { notes: change.notes }),
      ...(change.duration_min && { durationMin: change.duration_min }),
    };
    if (change.duration_min && item.endTime) {
      // An end that was given would win over the new length.
      Object.assign(patch, { endTime: null, endDate: null });
    }
    if (change.cost_idr === undefined && bookingOf(this.doc, item)?.priceSource === 'ai_estimate') {
      const city = this.doc.brief.destinations.value.join(' ');
      const isSame =
        !(renamed || (change.place && item.placeId)) ||
        (placeId !== null && placeId === item.placeId) ||
        isMeant(change.label ?? change.place!, item.label, city);
      if (!isSame)
        no('This is another place now, so it needs cost_idr: what it usually costs there');
    }
    if (Object.keys(patch).length) this.use([{ type: 'update_item', itemId: item.id, patch }]);
    if (change.start_time) {
      const op = {
        type: 'update_item',
        itemId: item.id,
        patch: { startTime: change.start_time },
      } as const;
      this.use(retimeOps(this.doc, op, this.parts.now));
    }
    const { label, startTime } = this.doc.items[item.id]!;
    const late = change.start_time && startTime && offHour(label, startTime);
    this.price(item.id, change);
    if (renamed && item.bookingId && this.doc.bookings[item.bookingId]) {
      const { bookingId } = item;
      this.use([{ type: 'upsert_booking', bookingId, patch: { title: change.label! } }]);
    }
    if (change.why) this.reasons[item.id] = change.why;
    return `${change.stop} changed${late ? `; ${late}` : ''}${this.unplaced(change.place, this.doc.items[item.id]!.placeId)}`;
  }

  private moveStop(change: Request<'move_stop'>): string {
    const item = this.item(change.stop);
    if (item.type === 'flight') no('A flight changes only by choosing another fare with use_fare');
    if (item.type === 'stay') no('Use set_stay with check_in_day and check_out_day');
    const before = this.doc;
    const day = this.day(change.day);
    const after = change.after ? this.item(change.after).id : undefined;
    const move = {
      type: 'move_item',
      itemId: item.id,
      dayId: day?.id ?? null,
      ...(after && { afterItemId: after }),
    } as const;
    if (change.start_time) {
      this.use([move]);
      const patch = { startTime: change.start_time };
      this.use(
        retimeOps(this.doc, { type: 'update_item', itemId: item.id, patch }, this.parts.now),
      );
    } else this.use(day ? moveOps(this.doc, this.parts.live, move) : [move]);
    const moved = this.doc.items[item.id]!;
    if (day && moved.startTime && !change.anyway) {
      this.duringStay(day.id, moved.startTime, moved.durationMin ?? 0);
    }
    if (day) this.placed.set(item.id, { anyway: change.anyway });
    // On another day there can be more or fewer people.
    if (this.doc.brief.travelers.value.partly) this.recount(before);
    const { label, startTime } = this.doc.items[item.id]!;
    const late = day && startTime && offHour(label, startTime);
    return `${change.stop} moved to ${day ? `Day ${change.day}` : 'Ideas'}${startTime ? ` at ${startTime}` : ''}${late ? `; ${late}` : ''}`;
  }

  private useFare({ fare }: Request<'use_fare'>): string {
    const offer = this.parts.names.offerOf(fare) ?? no(`There is no fare ${fare}. Search first`);
    this.use(chooseOfferOps(this.doc, offer, this.parts.newId));
    const flights = Object.values(this.doc.items).filter((i) => i.type === 'flight');
    const chosen = `flights of ${fare} are in the plan as ${flights.map((i) => this.parts.names.stop(i.id)).join(' and ')}`;
    return [chosen, ...this.mustSay(offer)].join('; ');
  }

  /** What the traveler would find out too late if the answer left it out. */
  private mustSay(offer: Offer): string[] {
    const same = Object.values(this.doc.offers).filter(
      (o) => o.capturedAt === offer.capturedAt && !o.outdated,
    );
    const more = offer.amountIdr - Math.min(...same.map((o) => o.amountIdr));
    const home = offer.inbound.at(-1)?.arriveDate;
    const end = this.doc.brief.dates.value?.endDate;
    const facts = [
      ...(more > offer.amountIdr * 0.05
        ? [`it costs ${more} more than the cheapest fare, so give the reason`]
        : []),
      ...(home && end && home > end ? [`it gets home on ${home}, after the last day`] : []),
    ];
    return facts.length ? [`say in the answer: ${facts.join('; ')}`] : [];
  }

  // --- prices --------------------------------------------------------------------------------------

  private price(
    itemId: string,
    change: { cost_idr?: number | undefined; cost_per: CountedPer },
  ): void {
    if (change.cost_idr === undefined) return;
    const item = this.doc.items[itemId]!;
    const { cost_per: per } = change;
    this.amount(item, change.cost_idr * unitsOf(this.doc, item, per), per);
  }

  private amount(item: Item, amountIdr: number, per?: CountedPer): void {
    const price = { amountIdr, ...(per && { per }) };
    const booking = bookingOf(this.doc, item);
    if (booking?.priceSource === 'kiwi_quote' || booking?.priceSource === 'proof_extracted') {
      no('This price is a real one. An estimate cannot take its place');
    }
    if (booking) {
      return this.use([{ type: 'upsert_booking', bookingId: booking.id, patch: price }]);
    }
    const bookingId = this.parts.newId();
    const category =
      item.type === 'transfer' ? 'transport' : item.type === 'note' ? 'other' : item.type;
    this.use([
      { type: 'upsert_booking', bookingId, patch: { title: item.label, category, ...price } },
      { type: 'link_booking', target: { kind: 'item', itemId: item.id }, bookingId },
    ]);
  }

  // --- names ---------------------------------------------------------------------------------------

  private item(name: string): Item {
    const id = this.parts.names.id(name);
    return (id && this.doc.items[id]) || no(`There is no stop ${name} in the plan`);
  }

  private day(number: number) {
    if (number === 0) return null;
    return (
      this.doc.days[number - 1] ??
      no(
        this.doc.days.length
          ? `The trip has ${this.doc.days.length} days, so there is no Day ${number}`
          : 'The trip has no days yet. Set its dates first',
      )
    );
  }

  private placeId(words: string | undefined): string | null {
    if (!words) return null;
    // "The same place as s3" is a fair thing to ask for.
    const stop = /^s\d+$/i.test(words) ? this.parts.names.id(words) : undefined;
    if (stop) return this.doc.items[stop]?.placeId ?? null;
    return this.parts.names.placeOf(words) ?? this.parts.places.get(words) ?? null;
  }

  /** “Morning at Boom beach” is where “Evening at Boom beach” was, also when the map does not know it. */
  private kept(old: Item, change: { place?: string | undefined; label?: string | undefined }) {
    const city = this.doc.brief.destinations.value[0];
    return isMeant(change.place ?? change.label ?? '', old.label, city) ? old.placeId : null;
  }

  private unplaced(words: string | undefined, placeId: string | null): string {
    if (!words || placeId) return '';
    const isAsked = !this.parts.places.has(words) || this.parts.places.get(words) === null;
    return isAsked
      ? ', but its place was not found on the map'
      : ', but the map cannot be searched right now, so it has no place yet';
  }
}

/** The date for the traveler. In UTC it is still yesterday until seven in the morning. */
export const todayOf = (now: string): string => fromInstant(Date.parse(now), 'Asia/Jakarta').date;

const MEALS: [RegExp, name: string, from: string, to: string][] = [
  [/\b(?:breakfast|sarapan)\b/i, 'Breakfast', '05:00', '11:00'],
  [/\b(?:lunch|makan siang)\b/i, 'Lunch', '10:30', '15:00'],
  [/\b(?:dinner|makan malam)\b/i, 'Dinner', '16:30', '23:30'],
];
/** A meal that ended up at an hour when nobody has it. */
function offHour(label: string, time: string): string | null {
  const meal = MEALS.find(([name]) => name.test(label));
  if (!meal || (time >= meal[2] && time <= meal[3])) return null;
  return `${meal[1]} at ${time} is not a usual hour: ${meal[2]} to ${meal[3]}`;
}

const HALF_HOUR = 30 * 60_000;
const plain = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

function validZone(zone: string | undefined): string | null {
  if (!zone) return null;
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/** Days with nothing but a bed. A day that only has a flight may stay as it is. */
export const freeDays = (doc: TripDocument): number[] =>
  doc.days.flatMap((day, i) =>
    itemsInDay(doc, day.id).every((item) => item.type === 'stay') ? [i + 1] : [],
  );

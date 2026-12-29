import {
  bookingOf,
  isBooked,
  itemsInDay,
  type Approval,
  type Questions,
  type RideTime,
  type StoredReceipt,
  type TripDocument,
} from '@snaptrip/shared';
import { dateSpan, dayMonth, formatIdr, minutes, plural, signedIdr } from '../../lib/format.js';
import { dayNumber, timeText } from './when.js';

type Row = StoredReceipt['changes'][number];

/** "Rp 8.500.000" and "Rp 5.000.000", "2 people" and "4 people": what a row was and is, or null. */
export function valueText({ entity, id, value }: Row): { was: string; is: string } | null {
  if (!value) return null;
  const text = (fact: NonNullable<Row['value']>['was']): string => {
    if (fact !== null && typeof fact === 'object') return dateSpan(fact.startDate, fact.endDate);
    if (entity === 'item') return plural(fact ?? 0, 'night');
    if (id === 'travelers') return fact === 1 ? '1 person' : `${fact} people`;
    return fact === null ? (id === 'dates' ? 'no dates' : 'none') : formatIdr(fact);
  };
  const [was, is] = [text(value.was), text(value.is)];
  // The unit once: "3 → 4 nights", "10 – 13 → 10 – 14 Feb 2027".
  const unit = id === 'dates' ? / [A-Z][a-z]+ \d{4}$/ : / (?:nights?|person|people)$/;
  const same = unit.exec(was)?.[0].replace(/s$/, '') === unit.exec(is)?.[0].replace(/s$/, '');
  return {
    was: same || id === 'travelers' ? was.replace(unit, '') : was.replace(/ \d{4}$/, ''),
    is,
  };
}

/** What new dates do to the stops: which keep their day, and which lose it. */
export function dateEffects(before: TripDocument, after: TripDocument) {
  const lost = before.days
    .flatMap((d) => itemsInDay(before, d.id))
    .filter((i) => after.items[i.id]?.dayId === null);
  const booked = lost.filter((i) => isBooked(bookingOf(before, i)));
  // A ticket home that stays on its date ends the trip there, whatever the new dates say.
  const last = after.days.length - 1;
  const home = after.days.findLastIndex((d) =>
    itemsInDay(after, d.id).some((i) => i.type === 'flight'),
  );
  const flight =
    home > 0 && home < last
      ? itemsInDay(after, after.days[home]!.id).findLast(
          (i) => i.type === 'flight' && isBooked(bookingOf(after, i)),
        )
      : undefined;
  const beyond = after.days.slice(home + 1).map((_, i) => home + 2 + i);
  return {
    /** Why some of the new days are not really there, or null. */
    stranded: flight
      ? `Your flight home stays on ${dayMonth(after.days[home]!.date!)}, so ${beyond.length > 1 ? `Days ${beyond[0]} to ${beyond.at(-1)} are` : `Day ${beyond[0]} is`} after you leave`
      : null,
    /** Still booked for the old dates, so no new day fits them. */
    booked,
    ideas: lost.length - booked.length,
    along: Object.values(before.items).filter((i) => {
      const now = after.items[i.id];
      return i.dayId !== null && now?.dayId && now.startDate !== i.startDate && i.type !== 'note';
    }).length,
  };
}

/**
 * Changes worth reading, stops first. A stop and its new price are one change, days follow from the
 * dates, and everything about the trip itself fits in one line.
 */
export function tellingChanges(receipt: StoredReceipt): Row[] {
  const dated = receipt.changes.some((c) => c.entity === 'brief' && c.id === 'dates');
  const items = receipt.changes.filter(
    (c) =>
      c.entity === 'item' &&
      // A stop that only went along with the dates is still on the same day at the same time.
      !(dated && c.action === 'changed' && !c.from && !c.was && !c.value),
  );
  const named = new Set(items.map((c) => c.label));
  // "Hotel" and its booking "Hotel (3 nights)" go together.
  const gone = items.filter((c) => c.action === 'removed').map((c) => c.label);
  const newStops = items.some((c) => c.action === 'added');
  const others = receipt.changes.filter(
    (c) =>
      (c.entity === 'leg' && c.action !== 'removed') ||
      (c.entity === 'booking' &&
        !named.has(c.label) &&
        !gone.some((label) => c.label.startsWith(label)) &&
        !(newStops && c.action === 'added')),
  );
  const brief = receipt.changes.filter((c) => c.entity === 'brief');
  const about = brief.length > 1 ? brief.filter((c) => c.id !== 'title') : brief;
  const label =
    about.length > 2
      ? 'Trip details'
      : about.map((c, i) => (i ? c.label.toLowerCase() : c.label)).join(' and ');
  // What differs comes first, then what is new. A price alone is the least of it.
  const rank = (r: Row) => (r.action === 'priced' ? 2 : r.action === 'added' ? 1 : 0);
  items.sort((a, b) => rank(a) - rank(b));
  return [...items, ...others, ...(about[0] ? [{ ...about[0], label }] : [])];
}

/** How many stops are new or different. */
export const changedStops = (receipt: StoredReceipt) =>
  receipt.changes.filter((c) => c.entity === 'item').length;

export const ACTION: Record<Row['action'], string> = {
  added: 'Added',
  removed: 'Removed',
  moved: 'Moved',
  parked: 'Moved to Ideas',
  changed: 'Changed',
  priced: 'New price',
};

/** What a proposal would do to a stop, and where that stop is: "Remove from Day 1, 19:00". */
export function plannedText(doc: TripDocument, after: TripDocument | null, row: Row): string {
  if (row.action === 'removed' || row.action === 'added') {
    const verb = row.action === 'removed' ? 'Remove' : 'Add';
    const item = (row.action === 'removed' ? doc : after)?.items[row.id];
    if (row.entity !== 'item' || !item) return verb;
    const where = item.dayId
      ? `Day ${dayNumber(row.action === 'removed' ? doc : after!, item.dayId)}`
      : 'Ideas';
    return `${verb} ${verb === 'Add' ? 'to' : 'from'} ${where}${item.dayId && item.startTime ? `, ${item.startTime}` : ''}`;
  }
  return { moved: 'Move', parked: 'Move to Ideas', changed: 'Change', priced: 'New price' }[
    row.action
  ];
}

/** "8 added, 2 moved" */
export function countText(all: readonly Row[]): string {
  const items = all.filter((r) => r.entity === 'item');
  // A note is no stop. It counts only when there is nothing else to tell.
  const stops = items.filter((r) => r.stop?.type !== 'note');
  if (!stops.length && items.length) return `${plural(items.length, 'note')} ${items[0]!.action}`;
  const rows = stops.length ? stops : all;
  const count = (action: Row['action']) => rows.filter((r) => r.action === action).length;
  const said = (['added', 'moved', 'changed', 'removed', 'parked', 'priced'] as const)
    .filter((a) => count(a) > 0)
    .map((a) => `${count(a)} ${a === 'parked' ? 'moved to Ideas' : a}`);
  // More people change a few stops and the price of nearly every other one.
  const prices = all.filter((r) => r.entity === 'booking').length;
  if (prices > stops.length && stops.length) said.push(`${plural(prices, 'price')} updated`);
  return said.join(', ') || plural(rows.length, 'change');
}

/** What a proposal replaces, value by value. Empty when it only adds or removes. */
export function differences(
  before: TripDocument,
  after: TripDocument,
  row: Row,
): { was: string; is: string }[] {
  const amount = (value: number | null | undefined) =>
    value == null ? 'no price' : formatIdr(value);
  const pair = (was: string, is: string) => (was === is ? [] : [{ was, is }]);
  if (row.entity === 'booking') {
    return pair(
      amount(before.bookings[row.id]?.amountIdr),
      amount(after.bookings[row.id]?.amountIdr),
    );
  }
  if (row.entity === 'brief') {
    const dates = (doc: TripDocument) => {
      const range = doc.brief.dates.value;
      return range ? dateSpan(range.startDate, range.endDate) : 'no dates';
    };
    const to = (doc: TripDocument) => doc.brief.destinations.value.join(', ');
    return row.id === 'dates'
      ? pair(dates(before), dates(after))
      : row.id === 'destinations'
        ? pair(to(before), to(after))
        : [];
  }
  const [a, b] = [before.items[row.id], after.items[row.id]];
  if (row.entity !== 'item' || !a || !b) return [];
  const day = (doc: TripDocument, id: string | null) =>
    id ? `Day ${dayNumber(doc, id)}` : 'Ideas';
  return [
    ...pair(a.label, b.label),
    ...pair(day(before, a.dayId), day(after, b.dayId)),
    ...pair(timeText(a, null, before) ?? 'no time', timeText(b, null, after) ?? 'no time'),
    ...pair(amount(bookingOf(before, a)?.amountIdr), amount(bookingOf(after, b)?.amountIdr)),
  ];
}

type Target = { verb: 'Move' | 'Change' | 'Remove'; id: string; startTime: string | null };
/** The one stop a proposal is about, or null when it is about more. */
function targetOf({ ops }: Approval): Target | null {
  const targets = ops.flatMap((op): Target[] =>
    op.type === 'move_item'
      ? [{ verb: 'Move', id: op.itemId, startTime: null }]
      : op.type === 'remove_item'
        ? [{ verb: 'Remove', id: op.itemId, startTime: null }]
        : op.type === 'update_item'
          ? [
              {
                verb: op.patch.startTime || op.patch.startDate ? 'Move' : 'Change',
                id: op.itemId,
                startTime: op.patch.startTime ?? null,
              },
            ]
          : [],
  );
  const first = targets[0];
  return first && targets.every((t) => t.id === first.id) ? first : null;
}

export const newDates = ({ ops }: Approval) => {
  const op = ops.find((o) => o.type === 'set_meta');
  return op?.type === 'set_meta' ? op.patch.dates?.value : undefined;
};

/** What a proposal asks for: "Move your booked flight?" */
export function approvalTitle(doc: TripDocument, approval: Approval): string {
  const reason = approval.reasons[0]!;
  if (reason === 'MAJOR_REPLACEMENT') return 'Replace a large part of your plan?';
  if (newDates(approval)) return 'Change your dates?';
  if (reason === 'STATED_TRIP_CHANGE') return 'Change your destination?';
  if (reason === 'USER_PRICE') {
    const gone = approval.ops.some((op) => op.type === 'remove_item');
    return gone ? 'Remove a stop you set the price of?' : 'Change a price you entered?';
  }
  const target = targetOf(approval);
  const item = target && doc.items[target.id];
  if (!item) return 'Change stops you locked or booked?';
  const thing = item.type === 'flight' || item.type === 'stay' ? item.type : 'stop';
  return `${target.verb} your ${isBooked(bookingOf(doc, item)) ? 'booked' : 'locked'} ${thing}?`;
}

/** The same as a fact, once it was approved. */
export function approvedTitle(doc: TripDocument, approval: Approval): string {
  if (newDates(approval)) return 'Your trip has new dates';
  const target = targetOf(approval);
  const item = target && doc.items[target.id];
  if (target?.verb === 'Remove') return 'Stop removed from your plan';
  if (!item || target.verb !== 'Move') return 'Changed, as you approved';
  const thing = item.type === 'flight' ? 'Flight' : item.type === 'stay' ? 'Stay' : 'Stop';
  return `${thing} moved in your plan`;
}

/** What an approved proposal did: "Flight home now starts at 15:00" */
export function outcomeText(
  doc: TripDocument,
  approval: Approval,
  /** What it was to change, which still has the name of a stop that is gone. */
  receipt?: StoredReceipt,
): string {
  const dates = newDates(approval);
  if (dates) return `Your trip is ${dateSpan(dates.startDate, dates.endDate)} now`;
  const target = targetOf(approval);
  if (target?.verb === 'Remove') {
    return `${receipt?.changes.find((c) => c.id === target.id)?.label ?? 'Stop'} removed`;
  }
  const item = target && doc.items[target.id];
  if (!item) return 'Changed, as you approved';
  if (target.startTime) {
    return `${item.label} now ${item.type === 'flight' ? 'departs' : 'starts'} at ${target.startTime}`;
  }
  return target.verb === 'Move'
    ? `${item.label} is on Day ${dayNumber(doc, item.dayId)} now`
    : `${item.label} is changed`;
}

/** Koper tried it, so these figures come from the plan and not from its words. */
export function effectText({
  deltaIdr,
  changes,
  needsYes,
}: NonNullable<Questions['questions'][number]['choices'][number]['effect']>): string {
  return [
    deltaIdr ? signedIdr(deltaIdr) : 'Same cost',
    changes > 0 && `${plural(changes, 'stop')} ${changes === 1 ? 'changes' : 'change'}`,
    needsYes && 'needs your yes',
  ]
    .filter(Boolean)
    .join(', ');
}

/** "25 min", or for a comparison "1 h 5 min, 20 min less than before". */
export function rideText({ minutes: now, beforeMinutes: before }: RideTime): string | null {
  if (now === null) return null;
  if (before === null) return minutes(now);
  const less = before - now;
  return `${minutes(now)}, ${less ? `${minutes(Math.abs(less))} ${less > 0 ? 'less' : 'more'} than` : 'the same as'} before`;
}

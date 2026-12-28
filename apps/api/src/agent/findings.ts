import {
  bookingOf,
  computeLedger,
  deriveLegs,
  departures,
  formatIdr,
  fromInstant,
  itemStart,
  legTiming,
  MINUTE_MS,
  TIGHT_MIN,
  type Diagnostic,
  type EphemeralLiveContext,
  type TripDocument,
} from '@snaptrip/shared';
import type { Names } from './names.js';

/** How a time that is worked out from a ride is rounded, so that the ride cannot be read off it. */
const ROUND_MS = 15 * MINUTE_MS;

/**
 * A finding in words for the model. Google's travel times and opening hours do not go to it: only
 * what follows from them for the plan, such as "late" or "closed then" (ADR 0007).
 */
export function findingForModel(
  finding: Diagnostic,
  doc: TripDocument,
  live: EphemeralLiveContext,
  names: Names,
): string {
  const day = dayNumber(doc, finding.dayId);
  const on = day ? `Day ${day}` : 'The trip';
  const count = finding.quickFix?.ops.length;
  const fix = count
    ? ` (a fix is available that moves ${count === 1 ? '1 stop' : `${count} stops`})`
    : '';
  const said = describe(finding, doc, live, names);
  return `${names.finding(finding)} ${finding.severity}: ${on}: ${said}${fix}`;
}

/** What is wrong, without its name and weight. */
export function describe(
  finding: Diagnostic,
  doc: TripDocument,
  live: EphemeralLiveContext,
  names: Names,
): string {
  const [first, second] = finding.itemIds;
  const a = first && names.stop(first);
  const b = second && names.stop(second);
  switch (finding.code) {
    case 'TIME_OVERLAP':
      return `${b} starts before ${a} is over`;
    case 'IMPOSSIBLE_TRANSFER':
    case 'FLIGHT_BUFFER_MISSED': {
      const from = earliest(doc, live, finding);
      return `${b} cannot be reached in time from ${a}${from ? `; it works from ${from}` : ''}`;
    }
    case 'TIGHT_CONNECTION':
      return `there is almost no time to spare before ${a && b ? b : a}`;
    case 'CLOSED_AT_VISIT':
      return `${a} is closed at that time`;
    case 'ARRIVES_AFTER_CLOSE':
      return `${a} has already closed by then`;
    case 'CLOSES_SOON':
      return `${a} closes soon after it starts`;
    case 'HIGH_COMMUTE_LOAD':
      return `a lot of this day is spent on rides${finding.critical ? ', far too much' : ''}`;
    case 'GEOGRAPHIC_OUTLIER':
      return `${a} is far from the other stops of the day`;
    case 'UNVERIFIED_HOURS':
      return `the opening hours of ${a} are not known`;
    case 'OVER_BUDGET': {
      const { remainingIdr } = computeLedger(doc);
      return `the plan costs ${formatIdr(-(remainingIdr ?? 0))} more than the budget`;
    }
    case 'STALE_PRICE':
      return `the fare of ${a} is old and needs a fresh search`;
    case 'BOOKING_MISMATCH':
      return `${a} is booked for another date than the plan has`;
    case 'NO_LODGING_NIGHT':
    case 'DAY_OVERPACKED':
      // Nothing of Google in these, and no text that someone else wrote.
      return finding.message;
  }
}

/** Errors and warnings only, the worst first. */
export function findingsForModel(
  findings: Diagnostic[],
  doc: TripDocument,
  live: EphemeralLiveContext,
  names: Names,
): string[] {
  const rank = { error: 0, warning: 1, info: 2 };
  return findings
    .filter((f) => f.severity !== 'info')
    .sort((a, b) => rank[a.severity] - rank[b.severity])
    .slice(0, 20)
    .map((f) => findingForModel(f, doc, live, names));
}

/** When a stop can start at the earliest after the one before it, rounded up. */
function earliest(
  doc: TripDocument,
  live: EphemeralLiveContext,
  { itemIds, dayId }: Diagnostic,
): string | null {
  const day = doc.days.find((d) => d.id === dayId);
  const legs = day ? deriveLegs(doc, day) : [];
  const leg = legs.find((l) => l.from.id === itemIds[0] && l.to.id === itemIds[1]);
  if (!leg || leg.to.type === 'flight') return null;
  const left = departures(legs, live).get(leg.from.id) ?? null;
  const { travelMin, bufferMin } = legTiming(leg, live);
  if (left === null || travelMin === null) return null;
  const at = left + (travelMin + bufferMin + TIGHT_MIN) * MINUTE_MS;
  const { date, time } = fromInstant(Math.ceil(at / ROUND_MS) * ROUND_MS, leg.to.startZone);
  return date === day!.date ? time : null;
}

export const dayNumber = (doc: TripDocument, dayId: string | null): number =>
  doc.days.findIndex((d) => d.id === dayId) + 1;

/** Whether the plan can still be changed freely around this stop. */
export function stateOf(doc: TripDocument, itemId: string): string[] {
  const item = doc.items[itemId]!;
  const booking = bookingOf(doc, item);
  return [
    ...(booking?.paymentStatus === 'paid' ? ['paid'] : []),
    ...(booking?.paymentStatus === 'booked_pay_later' ? ['booked'] : []),
    ...(item.locked ? ['locked'] : []),
    ...(item.flexibility === 'preferred' && itemStart(item) !== null
      ? ['time chosen by the traveler']
      : []),
  ];
}

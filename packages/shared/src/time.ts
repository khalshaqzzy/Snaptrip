import type { Item } from './trip.js';

export const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(zone, f);
  }
  return f;
}

function wallClockAsUtc(instant: number, zone: string): number {
  const p: Record<string, number> = {};
  for (const part of formatter(zone).formatToParts(instant)) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}

/** UTC instant for a local wall-clock time. A time skipped by a DST jump moves forward by the gap. */
export function toInstant(date: string, time: string, zone: string): number {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const offsetBefore = wallClockAsUtc(wall - DAY_MS, zone) - (wall - DAY_MS);
  const first = wall - offsetBefore;
  if (wallClockAsUtc(first, zone) === wall) return first;
  const offsetAfter = wallClockAsUtc(wall + DAY_MS, zone) - (wall + DAY_MS);
  const second = wall - offsetAfter;
  return wallClockAsUtc(second, zone) === wall ? second : first;
}

export function fromInstant(instant: number, zone: string): { date: string; time: string } {
  const iso = new Date(wallClockAsUtc(instant, zone)).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

/** The nights of a stay. One without dates counts as one night. */
export const nightsOf = ({ startDate, endDate }: Pick<Item, 'startDate' | 'endDate'>): number =>
  startDate && endDate ? Math.max(1, daysBetween(startDate, endDate)) : 1;

export function dateRange(startDate: string, endDate: string): string[] {
  return Array.from({ length: daysBetween(startDate, endDate) + 1 }, (_, i) =>
    addDays(startDate, i),
  );
}

export type ItemTiming = Pick<
  Item,
  'startDate' | 'startTime' | 'startZone' | 'endDate' | 'endTime' | 'endZone' | 'durationMin'
>;

export function itemStart(item: ItemTiming): number | null {
  return item.startDate && item.startTime
    ? toInstant(item.startDate, item.startTime, item.startZone)
    : null;
}

export function itemEnd(item: ItemTiming): number | null {
  if (item.endDate && item.endTime) return toInstant(item.endDate, item.endTime, item.endZone);
  const start = itemStart(item);
  return start !== null && item.durationMin !== null ? start + item.durationMin * MINUTE_MS : null;
}

export function itemDurationMin(item: ItemTiming): number | null {
  const start = itemStart(item);
  const end = itemEnd(item);
  return start !== null && end !== null ? (end - start) / MINUTE_MS : item.durationMin;
}

/** Timing fields for the same item starting at another instant, keeping its real duration. */
export function shiftTiming(item: ItemTiming, newStart: number): Partial<ItemTiming> {
  const start = fromInstant(newStart, item.startZone);
  const patch: Partial<ItemTiming> = { startDate: start.date, startTime: start.time };
  const oldStart = itemStart(item);
  if (item.endDate && item.endTime && oldStart !== null) {
    const end = fromInstant(newStart + (itemEnd(item)! - oldStart), item.endZone);
    patch.endDate = end.date;
    patch.endTime = end.time;
  }
  return patch;
}

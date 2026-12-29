import { addDays, daysBetween, formatIdr, fromInstant, type Item } from '@snaptrip/shared';

const utc = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options });
const WEEKDAY = utc({ weekday: 'short' });
const MONTH = utc({ month: 'short' });
const WEEKDAY_LONG = utc({ weekday: 'long' });
const DAY_MONTH = utc({ day: 'numeric', month: 'short' });
const DAY_MONTH_LONG = utc({ day: 'numeric', month: 'long' });
const DAY_MONTH_YEAR = utc({ day: 'numeric', month: 'short', year: 'numeric' });
const at = (date: string) => new Date(`${date}T00:00:00Z`);

export const weekday = (date: string) => WEEKDAY.format(at(date));
export const weekdayLong = (date: string) => WEEKDAY_LONG.format(at(date));
export const month = (date: string) => MONTH.format(at(date));
export const dayMonth = (date: string) => DAY_MONTH.format(at(date));
export const dayMonthLong = (date: string) => DAY_MONTH_LONG.format(at(date));
export const dayOfMonth = (date: string) => String(at(date).getUTCDate());

/** "12 – 15 Feb 2027", dropping whatever both ends share. */
export function dateSpan(startDate: string, endDate: string): string {
  if (startDate === endDate) return DAY_MONTH_YEAR.format(at(startDate));
  const sameMonth = startDate.slice(0, 7) === endDate.slice(0, 7);
  const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);
  const start = sameMonth
    ? dayOfMonth(startDate)
    : sameYear
      ? dayMonth(startDate)
      : DAY_MONTH_YEAR.format(at(startDate));
  return `${start} – ${DAY_MONTH_YEAR.format(at(endDate))}`;
}

/** Without the year, which a trip within the next twelve months can do without. */
export const shortSpan = (startDate: string, endDate: string): string =>
  dateSpan(startDate, endDate).replace(/ \d{4}$/, '');

/** Messages come without a full stop, as a toast shows them. */
export const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** What a stop costs. Nothing to pay reads better as a word than as “Rp 0”. */
export const priceText = (amountIdr: number) => (amountIdr === 0 ? 'Free' : formatIdr(amountIdr));

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function dayCount(startDate: string, endDate: string): number {
  return daysBetween(startDate, endDate) + 1;
}

export function minutes(total: number): string {
  const rounded = Math.round(total);
  if (rounded < 60) return `${rounded} min`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function distance(meters: number): string {
  if (meters < 950) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

/** "Rp 2,6 jt" or "Rp 325 rb": for comparing trips at a glance, where the last rupiah does not matter. */
export function shortIdr(amount: number): string {
  if (amount < 1000) return formatIdr(amount);
  if (amount < 999_500) return `Rp\u00a0${Math.round(amount / 1000)}\u00a0rb`;
  const short = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
  return `Rp\u00a0${short.format(amount / 1_000_000)}\u00a0jt`;
}

export function idrRange(min: number, max: number): string {
  return min === max ? formatIdr(min) : `${formatIdr(min)} – ${formatIdr(max).slice(3)}`;
}

export function signedIdr(amount: number): string {
  return amount === 0 ? 'No change' : `${amount > 0 ? '+' : '−'}${formatIdr(Math.abs(amount))}`;
}

/** Zones with a name travelers use. Elsewhere the offset is clearer. */
const ZONE_NAMES: Record<string, string> = {
  'Asia/Jakarta': 'WIB',
  'Asia/Pontianak': 'WIB',
  'Asia/Makassar': 'WITA',
  'Asia/Jayapura': 'WIT',
  'Asia/Tokyo': 'JST',
  'Asia/Seoul': 'KST',
  'Asia/Singapore': 'SGT',
  'Asia/Kuala_Lumpur': 'MYT',
  'Asia/Bangkok': 'ICT',
};
export function zoneName(zone: string, date: string): string {
  const known = ZONE_NAMES[zone];
  if (known) return known;
  const part = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'shortOffset' })
    .formatToParts(at(date))
    .find((p) => p.type === 'timeZoneName');
  return part?.value ?? zone;
}

export function clock(instant: number, zone: string): string {
  return fromInstant(instant, zone).time;
}

export function ago(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${plural(h, 'hour')} ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${plural(d, 'day')} ago` : dayMonth(iso.slice(0, 10));
}

export function nightsOf(item: Pick<Item, 'startDate' | 'endDate'>): number {
  return item.startDate && item.endDate ? daysBetween(item.startDate, item.endDate) : 0;
}

export { addDays, formatIdr };

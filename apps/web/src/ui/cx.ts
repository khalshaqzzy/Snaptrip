export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/** Line class for a day number. Day 0 or null is the neutral line. */
export function dayClass(number: number | null | undefined): string {
  return number ? `day-${((number - 1) % 7) + 1}` : 'day-0';
}

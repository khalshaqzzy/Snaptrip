import {
  bookingOf,
  computeLedger,
  daysBetween,
  itemsInDay,
  type TripDocument,
} from '@snaptrip/shared';

/**
 * Checks the rupiah in what Koper writes. The page works out every total itself, and an answer
 * that says something else next to it would be worse than one without a figure.
 */
interface Amount {
  text: string;
  idr: number;
  /** How far the exact amount can be away: “Rp 1,2 jt” stands for a hundred thousand of them. */
  step: number;
}

const UNITS: Record<string, number> = {
  k: 1e3,
  rb: 1e3,
  ribu: 1e3,
  jt: 1e6,
  juta: 1e6,
  mio: 1e6,
  million: 1e6,
  miliar: 1e9,
  billion: 1e9,
};
const WRITTEN =
  /(?:\b(Rp|IDR)[\s.]?\s?)?(\d[\d.,]*)(?:\s?(k|rb|ribu|jt|juta|mio|million|miliar|billion)\b)?/gi;
/** These mean money without “Rp”; “5k” could be a run and “2 million” its visitors. */
const RUPIAH_UNITS = new Set(['rb', 'ribu', 'jt', 'juta']);

function amountsIn(text: string, onlyMoney: boolean): Amount[] {
  return [...text.matchAll(WRITTEN)].flatMap((match) => {
    const [, currency, written, unitName] = match;
    const unit = unitName?.toLowerCase();
    if (onlyMoney && !currency && !(unit && RUPIAH_UNITS.has(unit))) return [];
    const digits = written!.replace(/[.,]+$/, '');
    const short = unit && /^\d+(?:[.,](\d{1,2}))?$/.exec(digits);
    if (short) {
      const step = UNITS[unit]! / 10 ** (short[1]?.length ?? 0);
      return [
        { text: match[0].trim(), idr: Number(digits.replace(',', '.')) * UNITS[unit]!, step },
      ];
    }
    const whole = digits.replace(/[.,]/g, '');
    const idr = Number(whole) * (unit ? UNITS[unit]! : 1);
    const step = 10 ** (/0*$/.exec(whole)?.[0].length ?? 0);
    return idr >= 1000 ? [{ text: match[0].trim().replace(/[.,]+$/, ''), idr, step }] : [];
  });
}

/** Every amount that follows from a plan: its prices, its totals, and what falls to one person or night. */
function amountsOf(doc: TripDocument): number[] {
  const ledger = computeLedger(doc);
  const people = ledger.travelers;
  const totals = [
    ledger.projectedIdr,
    ledger.paidIdr,
    ledger.perPersonIdr,
    Math.abs(ledger.remainingIdr ?? 0),
    ...Object.values(ledger.byCategory),
  ];
  const prices = Object.values(doc.items).flatMap((item) => {
    const idr = bookingOf(doc, item)?.amountIdr ?? 0;
    const nights =
      item.startDate && item.endDate ? daysBetween(item.startDate, item.endDate) || 1 : 1;
    return [idr, idr / nights, idr / nights / people];
  });
  const days = doc.days.map((day) =>
    itemsInDay(doc, day.id).reduce((sum, i) => sum + (bookingOf(doc, i)?.amountIdr ?? 0), 0),
  );
  const all = [...totals, ...prices, ...days, doc.brief.targetBudgetIdr.value ?? 0];
  return all.flatMap((idr) => [idr, idr / people]);
}

/** Lines about the whole plan. They were true when they were written, and maybe not any more. */
const TOTALS = /^\s*money: .*$|^The plan now: .*$|^.*the plan costs .*$/gm;

/**
 * The amounts of an answer that neither the plan, nor the plan before the turn, nor anything Koper
 * has read says.
 */
export function unfounded(
  answer: string,
  { before, now, read }: { before: TripDocument; now: TripDocument; read: string[] },
): string[] {
  const written = amountsIn(answer, true);
  if (!written.length) return [];
  const [then, today] = [computeLedger(before), computeLedger(now)];
  const known = [
    ...amountsOf(now),
    ...amountsOf(before),
    Math.abs(today.projectedIdr - then.projectedIdr),
    Math.abs(today.perPersonIdr - then.perPersonIdr),
    ...read.flatMap((text) => amountsIn(text.replace(TOTALS, ''), false).map((a) => a.idr)),
  ];
  const means =
    ({ idr, step }: Amount) =>
    (k: number) =>
      Math.abs(k - idr) < Math.max(step, 2);
  const names = (...all: number[]) => written.some((a) => all.some(means(a)));
  // What was left before the change is only right next to what is left now.
  const left = [then, today].map((l) => Math.abs(l.remainingIdr ?? 0)) as [number, number];
  const over = left[0] !== left[1] && !names(left[1]) ? [left[0]] : [];
  const wrong = written.filter((amount) => {
    if (amountsOf(now).some(means(amount))) return false;
    return over.some(means(amount)) || !known.some(means(amount));
  });
  return [...new Set(wrong.map((a) => a.text))];
}

/** The last resort: the answer without the clauses and sentences that hold these amounts. */
export function without(answer: string, amounts: string[], { headline = true } = {}): string {
  if (!amounts.length) return answer;
  const clean = (text: string) => !amounts.some((amount) => text.includes(amount));
  const lines = answer.split('\n');
  const first = headline ? lines.findIndex((line) => line.trim()) : -1;
  return lines
    .map((line, i) => {
      if (clean(line)) return line;
      if (i === first)
        return line
          .split(/(?<=[^\d]),\s|;\s/)
          .filter(clean)
          .join(', ');
      return line
        .split(/(?<=[.!?])\s+(?=\p{Lu})/u)
        .filter(clean)
        .join(' ');
    })
    .join('\n');
}

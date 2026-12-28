import { applyOps, createTrip, type TripDocument, type TripOp } from '@snaptrip/shared';
import { describe, expect, it } from 'vitest';
import { unfounded, without } from '../../src/agent/amounts.js';

let count = 0;
const newId = () => `id-${++count}`;

/** A day in Bandung for two with one price per entry and a budget of a million. */
function planOf(...prices: number[]): TripDocument {
  const empty = createTrip({
    id: 'trip',
    mutationId: 'new',
    newId,
    brief: {
      dates: { startDate: '2027-02-12', endDate: '2027-02-12' },
      travelers: { adults: 2, children: 0, infants: 0 },
      targetBudgetIdr: 1_000_000,
    },
  });
  const ops = prices.flatMap((amountIdr, i): TripOp[] => [
    {
      type: 'add_item',
      itemId: `s${i}`,
      dayId: empty.days[0]!.id,
      item: { type: 'food', label: `Meal ${i}`, startTime: `${10 + i}:00`, durationMin: 30 },
    },
    {
      type: 'upsert_booking',
      bookingId: `b${i}`,
      patch: { title: `Meal ${i}`, category: 'food', amountIdr },
    },
    { type: 'link_booking', target: { kind: 'item', itemId: `s${i}` }, bookingId: `b${i}` },
  ]);
  const result = applyOps(empty, ops, {
    actor: 'user',
    mutationId: newId(),
    baseVersion: empty.version,
    now: '2026-12-28T00:00:00Z',
    newId,
  });
  if (result.status !== 'applied') throw new Error(JSON.stringify(result));
  return result.doc;
}

const before = planOf(300_000);
const now = planOf(300_000, 151_182);
const check = (answer: string, ...read: string[]) => unfounded(answer, { before, now, read });

describe('the amounts in an answer', () => {
  it.each([
    ['what is left', 'Drafted, Rp\u00a0548.818 to spare'],
    ['short amounts', 'Drafted, Rp 549 rb to spare, about Rp 0,5 jt'],
    ['the total and one share of it', 'It costs Rp 451.182, or Rp 225.591 each'],
    ['the difference to before', 'That adds Rp 151.182, up from Rp 300.000'],
    ['a rounded amount', 'It costs about Rp 450.000'],
    ['no money at all', 'Leave at 17:15 on 12 Feb 2027, 1.500 steps up'],
  ])('may be %s', (_, answer) => {
    expect(check(answer)).toEqual([]);
  });

  it('may come from the message, a page or a tool', () => {
    const read = ['Keep it under 2,5 juta', '[1] The ticket is IDR 75,000 now', 'food 120000'];
    expect(check('Under Rp 2.500.000 with a ticket of Rp 75.000', ...read)).toEqual([]);
    expect(check('Eating was Rp 120.000 there', ...read)).toEqual([]);
  });

  it('may not be a total that is out of date', () => {
    const read = ['money: planned Rp 361.182, Rp 638.818 left\nDay 1', 'Meal 1 costs Rp 151.182'];
    expect(check('Drafted, Rp 638.818 to spare', ...read)).toEqual(['Rp 638.818']);
  });

  it('may not be what was left before the change, unless it says both', () => {
    const read = ['Koper: Drafted, Rp 700.000 to spare'];
    expect(check('Added. You still have Rp 700.000', ...read)).toEqual(['Rp 700.000']);
    expect(check('Added. From Rp 700.000 to Rp 548.818 left', ...read)).toEqual([]);
  });

  it('may not be made up', () => {
    expect(check('Rp 451.182 in all. A driver costs Rp 680 rb')).toEqual(['Rp 680 rb']);
    expect(check('Sisa 680 ribu untuk oleh-oleh')).toEqual(['680 ribu']);
  });

  it('leave the answer when they cannot be put right', () => {
    const answer =
      '4 days in Bali drafted, Rp 638.818 to spare\n\nAll days are full. You keep Rp 638.818 for rides. The stay is an estimate.';
    expect(without(answer, ['Rp 638.818'])).toBe(
      '4 days in Bali drafted\n\nAll days are full. The stay is an estimate.',
    );
    expect(without('Rp 638.818 to spare', ['Rp 638.818'])).toBe('');
  });
});

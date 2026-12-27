import { describe, expect, it } from 'vitest';
import {
  computeLedger,
  countedBookings,
  formatIdr,
  maskConfirmationCode,
  MaskedCodeSchema,
  parseIdr,
} from '../src/index.js';
import { applied, booking, stop, trip } from './helpers.js';

const ctx = { travelers: 2, nights: 3 };
const value = (text: string, over = {}) => {
  const r = parseIdr(text, { ...ctx, ...over });
  return r.ok ? r.amountIdr : r.reason;
};

describe('parseIdr', () => {
  it.each([
    ['850rb', 850_000],
    ['850 ribu', 850_000],
    ['850k', 850_000],
    ['1,25jt', 1_250_000],
    ['1.2 jt', 1_200_000],
    ['2 juta', 2_000_000],
    ['1,25jt/org', 2_500_000],
    ['1,25jt / orang', 2_500_000],
    ['500rb per person', 1_000_000],
    ['850rb/malam', 2_550_000],
    ['100rb/org/malam', 600_000],
    ['850rb x2', 1_700_000],
    ['500rb/org x3', 1_500_000],
    ['Rp 1.250.000', 1_250_000],
    ['1.250.000,00', 1_250_000],
    ['1,250,000', 1_250_000],
    ['IDR 1250000', 1_250_000],
    ['0', 0],
  ])('reads %s', (text, expected) => expect(value(text)).toBe(expected));

  it.each([
    ['', 'EMPTY'],
    ['abc', 'UNREADABLE'],
    ['-500rb', 'UNREADABLE'],
    ['1.25.0', 'UNREADABLE'],
    ['5m', 'UNREADABLE'],
    ['850rb x0', 'UNREADABLE'],
    ['999999 miliar', 'TOO_LARGE'],
  ])('rejects %j', (text, reason) => expect(value(text)).toBe(reason));

  it('asks for nights when it has none', () => {
    expect(parseIdr('850rb/malam', { travelers: 2 })).toEqual({
      ok: false,
      reason: 'NIGHTS_REQUIRED',
    });
  });

  it('never accepts a suspiciously low number silently', () => {
    expect(parseIdr('850', ctx)).toMatchObject({
      amountIdr: 850,
      needsConfirmation: true,
      suggestionIdr: 850_000,
    });
    expect(parseIdr('1.250', ctx)).toMatchObject({ needsConfirmation: true });
    expect(parseIdr('1.250jt', ctx)).toMatchObject({
      amountIdr: 1_250_000,
      needsConfirmation: true,
    });
    expect(parseIdr('850rb', ctx)).toMatchObject({ needsConfirmation: false });
  });

  it('applies the unit toggle only when the text names no unit', () => {
    expect(value('500rb', { defaultUnit: 'per_person' })).toBe(1_000_000);
    expect(value('500rb/malam', { defaultUnit: 'per_person' })).toBe(1_500_000);
  });

  it('echoes the whole-party meaning', () => {
    const text = (s: string) => {
      const r = parseIdr(s, ctx);
      return r.ok && r.interpretation;
    };
    expect(text('1,25jt/org')).toBe('Rp\u00a02.500.000 total for 2 people (2 × Rp\u00a01.250.000)');
    expect(text('850rb')).toBe('Rp\u00a0850.000 total for 2 people');
  });
});

describe('ledger', () => {
  it('counts a round trip once', () => {
    let doc = trip({ targetBudgetIdr: 8_500_000 });
    doc = applied(doc, [
      stop('out', null),
      stop('back', null),
      ...booking('flight', 3_450_000, ['out', 'back'], {
        category: 'flight',
        paymentStatus: 'paid',
      }),
      ...booking('hotel', 2_550_001, [], { category: 'stay' }),
      ...booking('unknown', null, []),
    ]).doc;
    expect(computeLedger(doc)).toEqual({
      projectedIdr: 6_000_001,
      paidIdr: 3_450_000,
      remainingIdr: 2_499_999,
      perPersonIdr: 3_000_001,
      travelers: 2,
      unpricedBookingIds: ['unknown'],
      foreignBookingIds: [],
      byCategory: { flight: 3_450_000, stay: 2_550_001 },
    });
  });

  it('formats rupiah', () => {
    expect([0, 950, 1_250_000, -2_000].map(formatIdr)).toEqual([
      'Rp\u00a00',
      'Rp\u00a0950',
      'Rp\u00a01.250.000',
      '-Rp\u00a02.000',
    ]);
  });
});

describe('confirmation codes', () => {
  it('shows at most two characters', () => {
    expect(maskConfirmationCode('k7-abc9')).toBe('K7••••');
    expect(maskConfirmationCode('AB1')).toBe('••••');
    expect(MaskedCodeSchema.safeParse('K7ABC9').success).toBe(false);
  });
});

describe('stops without a day', () => {
  it('cost nothing until they have a day, unless they are booked', () => {
    const doc = trip();
    const ops = [
      stop('a', doc.days[0]!.id, '10:00'),
      stop('idea', null),
      stop('ticket', null),
      ...booking('b-a', 100_000, ['a']),
      ...booking('b-idea', 250_000, ['idea']),
      ...booking('b-ticket', 400_000, ['ticket'], { paymentStatus: 'paid' }),
    ];
    const parked = applied(doc, ops).doc;
    expect(countedBookings(parked).map((b) => b.id)).toEqual(['b-a', 'b-ticket']);
    expect(computeLedger(parked).projectedIdr).toBe(500_000);
  });
});

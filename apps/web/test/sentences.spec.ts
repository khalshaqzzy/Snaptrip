import { parseTripPrompt, wishesIn } from '@snaptrip/shared';
import { describe, expect, it } from 'vitest';
import { draftFromPrompt } from '../src/features/new/draft.js';

const NOW = Date.parse('2026-12-29T03:00:00Z');
const read = (words: string) => parseTripPrompt(words, NOW);

describe('how people write in Indonesian', () => {
  it.each([
    ['3 hari ke Jogja budget 3 jutaan', 3_000_000],
    ['3 hari ke Bandung budget 800 ribu', 800_000],
    ['2 hari ke Bandung 500rb', 500_000],
    ['3 hari ke Bandung, hotel 300rb semalam', null],
    ['3 hari ke Bandung, hotel 300 ribu per malam', null],
    ['3 hari ke Bandung, makan siang 50rb', null],
  ])('reads the amount in “%s”', (words, budgetIdr) => {
    expect(read(words).budgetIdr).toBe(budgetIdr);
  });

  it.each([
    ['ke Bali bertiga', 3, 0],
    ['4 hari di Lombok berempat', 4, 0],
    ['ke Solo 3 hari sama istri', 2, 0],
    ['5 days in Bali with my husband', 2, 0],
    ['ke Bali sama istri dan 2 anak', 2, 2],
    ['Bali solo 4 hari', 1, 0],
    ['a solo trip to Bali', 1, 0],
  ])('counts who goes in “%s”', (words, adults, children) => {
    expect(read(words).party).toMatchObject({ adults, children });
  });

  it.each([
    ['4 hari ke Jogja dan Solo', 'Yogyakarta', ['Solo']],
    ['4 days in Yogyakarta and Solo', 'Yogyakarta', ['Solo']],
    ['3 hari di solo', 'Solo', []],
    ['5 days in Bali, relaxed and solo', 'Bali', []],
    ['Bali solo 4 hari', 'Bali', []],
  ])('tells the city of Solo from going alone in “%s”', (words, destination, others) => {
    expect(read(words)).toMatchObject({ destination, others });
  });

  it('starts from Solo', () => {
    expect(read('3 hari ke Bali dari Solo')).toMatchObject({ destination: 'Bali', origin: 'Solo' });
  });

  it('ends the name of a place before the date', () => {
    expect(read('ke Dieng tanggal 9 sampai 11 Januari')).toMatchObject({
      destination: 'Dieng',
      dates: { startDate: '2027-01-09', endDate: '2027-01-11' },
    });
    expect(wishesIn('ke Dieng tanggal 9 sampai 11 Januari, bertiga, 3 jutaan')).toBe('');
  });

  it('leaves no company that is counted already in the note', () => {
    expect(wishesIn('ke Bali 3 hari sama istri, suka kopi')).toBe('suka kopi');
    expect(wishesIn('ke Bali 3 hari sama istri')).toBe('');
    expect(wishesIn('4 days in Bali, my wife loves museums')).toBe('my wife loves museums');
  });

  it('adds up the days of two places and keeps how they are shared', () => {
    const words = 'Jogja 2 hari terus Solo 2 hari, 3 jutaan, bertiga';
    expect(read(words)).toMatchObject({ destination: 'Yogyakarta', others: ['Solo'], days: 4 });
    expect(draftFromPrompt(words)).toMatchObject({
      where: 'Yogyakarta',
      days: 4,
      adults: 3,
      note: 'Jogja 2 hari terus Solo 2 hari',
    });
  });
});

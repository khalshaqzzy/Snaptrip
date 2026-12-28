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
    ['Bali 4 days, 2 adults and our toddler', 2, 1],
    ['4 days in Bali with my husband and son', 2, 1],
    ['4 hari di Bali sama istri dan anak', 2, 1],
    ['Bali 4 hari kami berdua dan anak balita kami', 2, 1],
    ['5 days in Tokyo with my wife, our son and daughter', 2, 2],
    ['Bali for 2 adults, 2 kids and a toddler', 2, 3],
    ['Bali 3 days, me and my son', 1, 1],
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

  it('keeps children without a number in words, and counts none for a birthday', () => {
    expect(read('5 days in Bali with the kids').party).toBeNull();
    expect(wishesIn('5 days in Bali with the kids')).toBe('with the kids');
    expect(read("Bali for my daughter's birthday, 3 days").party).toBeNull();
    expect(read('a kid friendly week in Bali').party).toBeNull();
  });

  it.each([
    ['Jakarta to Bali 4 days for 2', 'Jakarta', 'Bali', []],
    ['Jakarta ke Semarang 3 hari', 'Jakarta', 'Semarang', []],
    ['Surabaya - Bali 4 hari', 'Surabaya', 'Bali', []],
    ['Bandung to Singapore 3 days', 'Bandung', 'Singapore', []],
    ['jkt ke bali 3 hari berdua', 'Jakarta', 'Bali', []],
    ['Jakarta to Hanoi 5 days', 'Jakarta', 'Hanoi', []],
    ['Jakarta - Tokyo - Osaka 7 days', 'Jakarta', 'Tokyo', ['Osaka']],
    ['Bali - Lombok 6 days', null, 'Bali', ['Lombok']],
    ['Tokyo to Kyoto 7 days', null, 'Tokyo', ['Kyoto']],
    ['Jakarta to see friends 3 days', null, 'Jakarta', []],
    ['5 days in Jakarta to relax', null, 'Jakarta', []],
    ['Bali to Ubud 3 days', null, 'Bali', []],
    ['solo to Bali 3 days', null, 'Bali', []],
  ])('knows where “%s” starts and where it goes', (words, origin, destination, others) => {
    expect(read(words)).toMatchObject({ origin, destination, others });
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

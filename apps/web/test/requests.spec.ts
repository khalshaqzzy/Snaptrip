import { describe, expect, it } from 'vitest';
import {
  asksAboutPlan,
  asksForFlight,
  asksForStay,
  asksWeather,
  countIn,
  daysToFill,
  ownWords,
  partOfDay,
  swapIn,
  wantIn,
} from '../src/lib/data/mock/requests.js';

describe('what a message asks for', () => {
  it.each([
    ['add 3 beaches on day 3', 'beach', 3],
    ['Tambahkan dua pantai', 'beach', 2],
    ['Add a museum', 'museum or gallery', 1],
    ['Tambahkan makan siang di hari ke-2', 'lunch', 1],
    ['add 9 temples', 'temple', 3],
  ])('%s', (words, want, count) => {
    expect(wantIn(words)?.one).toBe(want);
    expect(countIn(words)).toBe(count);
  });

  it.each([
    ['in the morning', 'in the morning'],
    ['di hari ke-3 pagi', 'in the morning'],
    ['a museum this afternoon', 'in the afternoon'],
    ['pindahkan makan malam ke hari ke-2', undefined],
    ['makan siang', undefined],
  ])('reads the part of the day in "%s"', (words, said) =>
    expect(partOfDay(words)?.said).toBe(said),
  );

  it.each([
    ['Add a scuba lesson on day 2 at 14:00', 'Scuba lesson'],
    ['add another batik class for the afternoon.', 'Batik class'],
    ['Add a stop', null],
    ['add something on day 2', null],
    ['Lighten Day 3', null],
  ])('takes the own words of "%s"', (words, name) => expect(ownWords(words)).toBe(name));

  it('tells which days to swap or fill', () => {
    expect(swapIn('swap day 2 and day 3')).toEqual([2, 3]);
    expect(swapIn('tukar hari ke-1 dan hari ke-4')).toEqual([1, 4]);
    expect(swapIn('swap day 2 and 2')).toBeNull();
    expect(daysToFill('Fill Day 6')).toEqual([6]);
    expect(daysToFill('Fill Days 6 to 8')).toEqual([6, 7, 8]);
    expect(daysToFill('Fill Days 2 and 5')).toEqual([2, 5]);
    expect(daysToFill('Add lunch')).toEqual([]);
  });

  it('keeps stays, flights, weather and the plan apart', () => {
    expect(asksForStay('Find a cheaper hotel')).toBe(true);
    expect(asksForStay('Add dinner')).toBe(false);
    expect(asksForFlight('cheaper flights')).toBe(true);
    expect(asksWeather('Will it rain in Ubud?')).toBe(true);
    expect(asksAboutPlan('Who is the president?')).toBe(false);
  });
});

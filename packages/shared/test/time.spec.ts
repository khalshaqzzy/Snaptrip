import { describe, expect, it } from 'vitest';
import {
  fromInstant,
  itemDurationMin,
  shiftTiming,
  toInstant,
  type ItemTiming,
} from '../src/index.js';

const timing = (over: Partial<ItemTiming>): ItemTiming => ({
  startDate: '2027-02-12',
  startTime: '23:30',
  startZone: 'Asia/Jakarta',
  endDate: '2027-02-13',
  endTime: '02:20',
  endZone: 'Asia/Makassar',
  durationMin: null,
  ...over,
});

describe('time zones', () => {
  it('converts WIB, WITA and WIT', () => {
    const at = (zone: string) => new Date(toInstant('2027-02-12', '12:00', zone)).toISOString();
    expect(at('Asia/Jakarta')).toBe('2027-02-12T05:00:00.000Z');
    expect(at('Asia/Makassar')).toBe('2027-02-12T04:00:00.000Z');
    expect(at('Asia/Jayapura')).toBe('2027-02-12T03:00:00.000Z');
  });

  it('measures an overnight flight across zones', () => {
    expect(itemDurationMin(timing({}))).toBe(110);
  });

  it('measures a flight that lands at an earlier local time', () => {
    const t = timing({
      startTime: '10:00',
      startZone: 'Asia/Tokyo',
      endDate: '2027-02-12',
      endTime: '03:00',
      endZone: 'America/New_York',
    });
    expect(itemDurationMin(t)).toBe(420);
  });

  it('keeps duration when shifted across midnight', () => {
    const t = timing({});
    const shifted = { ...t, ...shiftTiming(t, toInstant('2027-02-13', '01:00', 'Asia/Jakarta')) };
    expect(shifted).toMatchObject({
      startDate: '2027-02-13',
      startTime: '01:00',
      endDate: '2027-02-13',
      endTime: '03:50',
    });
  });

  it('handles daylight-saving changes', () => {
    const night = timing({
      startDate: '2027-03-27',
      startTime: '22:00',
      startZone: 'Europe/Paris',
      endDate: '2027-03-28',
      endTime: '08:00',
      endZone: 'Europe/Paris',
    });
    expect(itemDurationMin(night)).toBe(9 * 60);
    expect(fromInstant(toInstant('2027-03-28', '02:30', 'Europe/Paris'), 'Europe/Paris')).toEqual({
      date: '2027-03-28',
      time: '03:30',
    });
    expect(fromInstant(toInstant('2027-10-31', '12:00', 'Europe/Paris'), 'Europe/Paris').time).toBe(
      '12:00',
    );
  });
});

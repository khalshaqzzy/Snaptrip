import { ridesCost, emptyLiveContext, type LiveLeg } from '@snaptrip/shared';
import { describe, expect, it } from 'vitest';
import { roadTime, rideCost, ridesOfDay } from '../src/features/trip/rides.js';
import { applied, NOW, trip } from '../../../packages/shared/test/helpers.js';

const base = trip({ destinations: ['Bali'], timeZone: 'Asia/Makassar' });
const dayId = base.days[0]!.id;
const stop = (itemId: string, startTime: string) => ({
  type: 'add_item' as const,
  itemId,
  dayId,
  item: { type: 'activity' as const, label: itemId, startTime, durationMin: 60 },
});
const { doc } = applied(base, [stop('a', '09:00'), stop('b', '11:00'), stop('c', '14:00')]);
const route = (over: Partial<LiveLeg> = {}): LiveLeg => ({
  mode: 'DRIVE',
  status: 'ok',
  durationMin: 25,
  distanceM: 9000,
  polyline: null,
  steps: [],
  fare: null,
  betaNotice: false,
  message: null,
  ...over,
});
const empty = emptyLiveContext(NOW);
const live = { ...empty, legs: { 'a--b': route() } };

describe('rides of a day', () => {
  it('says which times are missing instead of guessing them', () => {
    const rides = ridesOfDay(doc, live, dayId, false);
    expect(rides.map((r) => r.minutes)).toEqual([25, null]);
    expect(rides.map((r) => r.problem)).toEqual([null, 'Not checked yet']);
    expect(roadTime(rides)).toEqual({ minutes: 25, complete: false });
  });

  it('drops the old time once another way to travel is chosen', () => {
    const walked = applied(doc, [
      { type: 'set_mode', target: { scope: 'day', dayId, mode: 'WALK' } },
    ]).doc;
    const [settled] = ridesOfDay(walked, live, dayId, false);
    expect(settled).toMatchObject({ mode: 'WALK', chosen: true, minutes: null, updating: false });
    const [checking] = ridesOfDay(walked, live, dayId, true);
    expect(checking).toMatchObject({ updating: true, problem: null });
  });

  it('estimates fares only where the fare table applies', () => {
    expect(rideCost(doc, 'DRIVE', route(), 2)).toMatch(/^Rp\u00a0/);
    expect(rideCost(doc, 'WALK', route({ mode: 'WALK' }), 2)).toBeNull();
    const tokyo = trip({ destinations: ['Tokyo'], timeZone: 'Asia/Tokyo' });
    expect(rideCost(tokyo, 'DRIVE', route(), 2)).toBeNull();
  });

  it('counts the cars of a day for those who are there', () => {
    const party = (partly?: { people: number; fromDay: number; toDay: null }[]) =>
      applied(doc, [
        {
          type: 'set_meta',
          patch: {
            travelers: { value: { adults: 5, children: 0, infants: 0, ...(partly && { partly }) } },
          },
        },
      ]).doc;
    const cost = (d: typeof doc) => ridesCost(d, live)!.minIdr;
    const late = [{ people: 1, fromDay: 60, toDay: null }];
    expect(cost(party())).toBeGreaterThan(cost(party(late)));
  });

  it('knows that rides cost something, even where the fares are not known', () => {
    const tokyo = trip({ destinations: ['Tokyo'], timeZone: 'Asia/Tokyo' });
    const there = applied(tokyo, [
      { ...stop('a', '09:00'), dayId: tokyo.days[0]!.id },
      { ...stop('b', '11:00'), dayId: tokyo.days[0]!.id },
    ]).doc;
    expect(ridesCost(there, live)).toEqual({ minIdr: 0, maxIdr: 0, unknown: 1 });
    expect(ridesCost(tokyo, live)).toBeNull();
    expect(ridesCost(doc, live)!.minIdr).toBeGreaterThan(0);
  });
});

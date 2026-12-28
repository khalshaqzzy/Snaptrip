import { describe, expect, it } from 'vitest';
import {
  emptyLiveContext,
  itemsInDay,
  legId,
  moveOps,
  retimeOps,
  slotInDay,
  type TripDocument,
} from '../src/index.js';
import { applied, NOW, trip } from './helpers.js';

const live = emptyLiveContext(NOW);

function day(): { doc: TripDocument; dayId: string; other: string } {
  const doc = trip({ destinations: ['Bali'] });
  const dayId = doc.days[0]!.id;
  const stop = (itemId: string, startTime: string) => ({
    type: 'add_item' as const,
    itemId,
    dayId,
    item: {
      type: 'activity' as const,
      label: itemId,
      startTime,
      durationMin: 60,
      flexibility: 'flexible' as const,
    },
  });
  return {
    doc: applied(doc, [stop('a', '09:00'), stop('b', '11:00'), stop('c', '14:00')]).doc,
    dayId,
    other: doc.days[1]!.id,
  };
}
const schedule = (doc: TripDocument, dayId: string) =>
  itemsInDay(doc, dayId).map((i) => `${i.id} ${i.startTime}`);

describe('moving a stop', () => {
  it('gives it a time after its new neighbour', () => {
    const { doc, dayId } = day();
    const ops = moveOps(doc, live, { type: 'move_item', itemId: 'a', dayId, afterItemId: 'b' });
    expect(schedule(applied(doc, ops).doc, dayId)).toEqual(['b 11:00', 'a 12:30', 'c 14:00']);
  });

  it('leaves time for a ride that is not known yet, also after the stop', () => {
    const { doc, dayId } = day();
    const long = applied(doc, [
      { type: 'update_item', itemId: 'c', patch: { startTime: '12:25', flexibility: 'flexible' } },
    ]).doc;
    const ops = moveOps(long, live, { type: 'move_item', itemId: 'a', dayId, afterItemId: 'b' });
    expect(schedule(applied(long, ops).doc, dayId)).toEqual(['b 11:00', 'a 12:30', 'c 14:00']);
  });

  it('uses the known ride and shifts flexible stops that no longer fit', () => {
    const { doc, dayId } = day();
    const slow = {
      ...live,
      legs: {
        [legId('b', 'a')]: {
          mode: 'DRIVE' as const,
          status: 'ok' as const,
          durationMin: 100,
          distanceM: 40_000,
          polyline: null,
          steps: [],
          fare: null,
          betaNotice: false,
          message: null,
        },
      },
    };
    const ops = moveOps(doc, slow, { type: 'move_item', itemId: 'a', dayId, afterItemId: 'b' });
    expect(schedule(applied(doc, ops).doc, dayId)).toEqual(['b 11:00', 'a 13:50', 'c 15:20']);
  });

  it('counts the road past a stay between two stops', () => {
    const { doc, dayId } = day();
    const stay = applied(doc, [
      {
        type: 'add_item',
        itemId: 'hotel',
        dayId,
        afterItemId: 'b',
        item: { type: 'stay', label: 'hotel', startTime: null },
      },
    ]).doc;
    const ops = moveOps(stay, live, {
      type: 'move_item',
      itemId: 'a',
      dayId,
      afterItemId: 'hotel',
    });
    expect(schedule(applied(stay, ops).doc, dayId)).toEqual([
      'b 11:00',
      'hotel null',
      'a 12:50',
      'c 14:20',
    ]);
  });

  it('places a stop before the first one', () => {
    const { doc, dayId } = day();
    const ops = moveOps(doc, live, { type: 'move_item', itemId: 'c', dayId, afterItemId: null });
    expect(schedule(applied(doc, ops).doc, dayId)).toEqual(['c 07:40', 'a 09:00', 'b 11:00']);
  });

  it('waits for a place to open', () => {
    const { doc, other } = day();
    const early = applied(doc, [
      {
        type: 'add_item',
        itemId: 'first',
        dayId: other,
        item: { type: 'activity', label: 'first', startTime: '09:30', durationMin: 60 },
      },
      { type: 'update_item', itemId: 'c', patch: { placeId: 'temple' } },
    ]).doc;
    const open = {
      ...live,
      places: {
        temple: {
          displayName: 'Temple',
          location: { lat: -8.5, lng: 115.2 },
          openingPeriods: Array.from({ length: 7 }, (_, weekday) => ({
            weekday,
            open: 540,
            close: 1080,
          })),
          rating: null,
          attribution: 'Google Maps',
        },
      },
    };
    const move = { type: 'move_item' as const, itemId: 'c', dayId: other, afterItemId: null };
    const at = (context: typeof live) =>
      applied(early, moveOps(early, context, move)).doc.items.c!.startTime!;
    expect(at(live) < '09:00').toBe(true);
    expect(at(open)).toBe('09:00');
    // After closing time there is no other hour that day, and tomorrow is another day.
    const late = applied(early, [
      { type: 'update_item', itemId: 'first', patch: { startTime: '18:30' } },
    ]).doc;
    const after = { ...move, afterItemId: 'first' };
    expect(applied(late, moveOps(late, open, after)).doc.items.c!.startTime! > '19:30').toBe(true);
  });

  it('keeps a time that fits, a locked time, and everything about a parked stop', () => {
    const { doc, dayId, other } = day();
    const across = { type: 'move_item' as const, itemId: 'b', dayId: other };
    expect(moveOps(doc, live, across)).toEqual([across]);
    const park = { type: 'move_item' as const, itemId: 'b', dayId: null };
    expect(moveOps(doc, live, park)).toEqual([park]);
    const locked = applied(doc, [{ type: 'set_lock', itemId: 'a', locked: true }]).doc;
    const move = { type: 'move_item' as const, itemId: 'a', dayId, afterItemId: 'c' };
    expect(moveOps(locked, live, move)).toEqual([move]);
  });
});

describe('changing a time', () => {
  it('keeps the day in the order things happen', () => {
    const { doc, dayId } = day();
    const ops = retimeOps(
      doc,
      { type: 'update_item', itemId: 'a', patch: { startTime: '12:30' } },
      NOW,
    );
    expect(schedule(applied(doc, ops).doc, dayId)).toEqual(['b 11:00', 'a 12:30', 'c 14:00']);
    const small = { type: 'update_item' as const, itemId: 'a', patch: { startTime: '09:30' } };
    expect(retimeOps(doc, small, NOW)).toEqual([small]);
  });

  it('finds the slot of a stop in another day by its time', () => {
    const { doc, dayId, other } = day();
    const moved = applied(doc, [{ type: 'move_item', itemId: 'b', dayId: other }]).doc;
    expect(slotInDay(moved, 'b', dayId)).toBe('a');
    expect(slotInDay(moved, 'a', other)).toBeNull();
  });

  it('never puts a stop after the flight home', () => {
    const { doc, dayId } = day();
    const lastDay = doc.days.at(-1)!.id;
    const flight = {
      type: 'add_item' as const,
      itemId: 'home',
      dayId: lastDay,
      item: { type: 'flight' as const, label: 'Home', startTime: '08:00', endTime: '10:00' },
    };
    const last = applied(doc, [flight]).doc;
    expect(slotInDay(last, 'a', lastDay)).toBeNull();
    expect(slotInDay(last, 'c', dayId)).toBe('b');
  });
});

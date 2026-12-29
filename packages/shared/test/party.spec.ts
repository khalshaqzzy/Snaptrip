import { describe, expect, it } from 'vitest';
import { countFlyers, flyersOf, payersOn, peopleOn, roomsOf, unitsOf } from '../src/index.js';
import { applied, booking, stop, trip } from './helpers.js';

const empty = trip();
const [first, second, third] = empty.days;
const doc = applied(empty, [
  stop('early', first!.id, '10:00'),
  stop('late', third!.id, '10:00'),
  stop('idea', null),
  {
    type: 'add_item',
    itemId: 'one',
    dayId: first!.id,
    item: { type: 'stay', label: 'One', startDate: first!.date, endDate: third!.date },
  },
  {
    type: 'add_item',
    itemId: 'two',
    dayId: second!.id,
    item: { type: 'stay', label: 'Two', startDate: second!.date, endDate: empty.days.at(-1)!.date },
  },
  ...booking('b-two', 900_000, ['two'], { category: 'stay' }),
]).doc;
const withParty = (partly?: { people: number; fromDay: number; toDay: number | null }[]) =>
  applied(doc, [
    {
      type: 'set_meta',
      patch: {
        travelers: { value: { adults: 3, children: 0, infants: 1, ...(partly && { partly }) } },
      },
    },
  ]).doc;

describe('who is there on which day', () => {
  it('is everybody until somebody joins later or leaves earlier', () => {
    const all = withParty();
    expect([first, third].map((d) => peopleOn(all, d!.id))).toEqual([4, 4]);
    const joins = withParty([{ people: 1, fromDay: 3, toDay: null }]);
    expect([first, second, third].map((d) => payersOn(joins, d!.id))).toEqual([2, 2, 3]);
    const leaves = withParty([{ people: 1, fromDay: 1, toDay: 1 }]);
    expect([first, second].map((d) => payersOn(leaves, d!.id))).toEqual([3, 2]);
    // Nobody knows the day of an idea, so it is for everybody.
    expect(payersOn(joins, null)).toBe(3);
  });

  it('decides the rooms, the prices for a person, and who flies', () => {
    const joins = withParty([{ people: 1, fromDay: 3, toDay: null }]);
    const units = (id: string, per: 'person' | 'group') => unitsOf(joins, joins.items[id]!, per);
    expect([units('early', 'person'), units('late', 'person'), units('late', 'group')]).toEqual([
      2, 3, 1,
    ]);
    // Two nights before the third person comes, and a stay that they come into.
    expect(roomsOf(joins, joins.items.one!)).toBe(1);
    expect(units('one', 'person')).toBe(2);
    expect(roomsOf(joins, joins.items.two!)).toBe(2);
    const own = applied(joins, [
      { type: 'upsert_booking', bookingId: 'b-two', patch: { rooms: 1 } },
    ]).doc;
    expect(roomsOf(own, own.items.two!)).toBe(1);
    expect(flyersOf(joins)).toEqual({ adults: 2, children: 0, infants: 1 });
    expect(countFlyers(withParty())).toBe(4);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buildStorySnapshot,
  itemsInDay,
  proofConfirmOps,
  type ExtractedBooking,
} from '../src/index.js';
import { applied, newId, NOW, trip } from './helpers.js';

const segment = (departDate: string, departTime: string, from: string, to: string) => ({
  from,
  to,
  departDate,
  departTime,
  arriveDate: departDate,
  arriveTime: `${String(Number(departTime.slice(0, 2)) + 1).padStart(2, '0')}${departTime.slice(2)}`,
  carrier: 'Nusa Air',
  number: 'NA1',
  sourcePage: 1,
});
const flights = (...segments: ReturnType<typeof segment>[]): ExtractedBooking => ({
  category: 'flight',
  provider: 'Nusa Air',
  confirmationMasked: null,
  total: 3_000_001,
  currency: 'IDR',
  paymentStatus: 'paid',
  passengers: 2,
  segments,
  stay: null,
  confidence: 0.9,
  lowConfidenceFields: [],
});
const confirm = (doc: ReturnType<typeof trip>, booking: ExtractedBooking) =>
  applied(
    doc,
    proofConfirmOps(doc, booking, {
      paymentStatus: 'paid',
      itemIds: null,
      amountIdr: null,
      documentId: 'proof-1',
      newId,
    }),
  ).doc;
const withStops = () => {
  const doc = trip({ destinations: ['Bali'] });
  const dayId = doc.days[0]!.id;
  return applied(doc, [
    {
      type: 'add_item',
      itemId: 'lunch',
      dayId,
      item: { type: 'food', label: 'Lunch', startTime: '13:00' },
    },
    { type: 'add_item', itemId: 'idea', dayId, item: { type: 'activity', label: 'No time yet' } },
    {
      type: 'add_item',
      itemId: 'dinner',
      dayId,
      item: { type: 'food', label: 'Dinner', startTime: '19:00' },
    },
  ]).doc;
};

describe('proofConfirmOps', () => {
  it('places booked flights by the clock among the stops of the day', () => {
    const doc = confirm(
      withStops(),
      flights(
        segment('2027-02-12', '07:50', 'CGK', 'SUB'),
        segment('2027-02-12', '10:10', 'SUB', 'DPS'),
      ),
    );
    expect(itemsInDay(doc, doc.days[0]!.id).map((i) => i.startTime)).toEqual([
      '07:50',
      '10:10',
      '13:00',
      null,
      '19:00',
    ]);
  });

  it('puts a later flight right after the last stop before it', () => {
    const doc = confirm(withStops(), flights(segment('2027-02-12', '15:00', 'DPS', 'CGK')));
    expect(itemsInDay(doc, doc.days[0]!.id).map((i) => i.startTime)).toEqual([
      '13:00',
      '15:00',
      null,
      '19:00',
    ]);
  });
});

describe('buildStorySnapshot', () => {
  it('publishes both the total and the categories per person', () => {
    const doc = confirm(withStops(), flights(segment('2027-02-12', '07:50', 'CGK', 'DPS')));
    const story = buildStorySnapshot(doc, {
      slug: 'bali',
      title: 'Bali',
      tripState: 'planned',
      includeCosts: true,
      includeDates: false,
      publishedAt: NOW,
    });
    expect(story.costSummary).toEqual({
      perPersonIdr: 1_500_001,
      basis: 'partial',
      byCategory: { flight: 1_500_001 },
    });
    expect(story.dates).toBeNull();
  });

  it('names flights without the home airport and puts stops in the order they happen', () => {
    const doc = confirm(
      withStops(),
      flights(
        segment('2027-02-12', '07:50', 'CGK', 'DPS'),
        segment('2027-02-13', '18:00', 'DPS', 'CGK'),
      ),
    );
    const story = buildStorySnapshot(doc, {
      slug: 'bali',
      title: 'Bali',
      tripState: 'planned',
      includeCosts: false,
      includeDates: false,
      publishedAt: NOW,
    });
    expect(story.days[0]!.stops[0]!.label).toBe('Flight to Bali');
    expect(story.days[1]!.stops.at(-1)!.label).toBe('Flight home');
    expect(JSON.stringify(story)).not.toContain('CGK');
    expect(story.days[0]!.stops.map((s) => s.startTime)).toEqual(['07:50', '13:00', '19:00', null]);
  });
});

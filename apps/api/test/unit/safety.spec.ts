import type { PublicStorySnapshot } from '@snaptrip/shared';
import { describe, expect, it } from 'vitest';
import { refusePersonalData } from '../../src/publish/safety.js';

const story = (over: Partial<PublicStorySnapshot>): PublicStorySnapshot => ({
  slug: 'preview',
  title: 'Bali',
  destinations: ['Bali'],
  provenance: 'community',
  tripState: 'planned',
  durationDays: 1,
  dates: null,
  tags: [],
  cover: null,
  photos: [],
  costSummary: null,
  days: [],
  publishedAt: '2027-01-02T03:00:00Z',
  ...over,
});

describe('personal data in a story', () => {
  it.each([
    'Call +62 812-3456-7890',
    'Call 0812\u00a03456\u00a07890',
    'Call 0812 - 3456 - 7890',
    'Call 0812_3456_7890',
    'Call 0\u200b8\u200b1\u200b2\u200b3456\u200b7890',
    'Call ０８１２３４５６７８９０',
    'NIK 3174051203990001',
    'Card 4111 1111 1111 1111',
    'Ask budi@example.test',
  ])('is refused: %s', (text) => {
    expect(() => refusePersonalData(story({ title: text }))).toThrow('The title has');
    expect(() => refusePersonalData(story({ tags: [text] }))).toThrow('An interest of the trip');
    expect(() => refusePersonalData(story({ destinations: [text] }))).toThrow('A destination');
  });

  it.each([
    'Bali 12/02/2027-16/02/2027',
    'Bali 2027 (12–15/02)',
    '2027-02-12 to 2027-02-15',
    'Bus 08.00-10.30 (2027)',
    'Under Rp 100.000.000 for 4 people',
    '4 days, 3 nights, 12 stops, 5 temples',
  ])('is not seen in: %s', (text) => {
    expect(() => refusePersonalData(story({ title: text }))).not.toThrow();
  });
});

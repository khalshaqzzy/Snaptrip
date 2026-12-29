import { describe, expect, it } from 'vitest';
import { objectFor, objectForDay, objectsForDays } from '../src/ui/objects.js';

describe('the object that stands for a stop', () => {
  it.each([
    ['Gedung Sate and Asia-Africa walk', 'building'],
    ['Nusa Air CGK → LBJ', 'plane'],
    ['National Gallery and Padang walk', 'building'],
    ['Prambanan temple complex before dusk', 'candi'],
    ['Pura Tirta Empul in Tampaksiring', 'spring'],
    ['Senso-ji temple and Nakamise lane', 'pagoda'],
    ['Meiji Jingu forested shrine walk', 'torii'],
    ['Walk across Galata Bridge', 'bridge'],
    ['Tumpak Sewu viewpoint and gorge', 'waterfall'],
    ['Grand Bazaar vaulted lanes walk', 'stall'],
    ['Metropolitan Government Building observatory', 'building'],
    ['Gardens by the Bay Supertree Grove', 'tree'],
    ['House reef snorkeling off the jetty', 'beach'],
    ['Drive north to Bangsal harbor', 'car'],
    ['Soto breakfast near Tugu', 'bowl'],
    ['Seafood breakfast at Tsukiji market', 'bowl'],
    ['Javanese noodle lunch near Mendut', 'bowl'],
    ['Jodipan painted riverside village', 'house'],
    ['Cat Street walk toward Shibuya', 'camera'],
    ['Ceramic studio visit', 'vase'],
    ['Shinkansen to Kyoto', 'train'],
    ['Kapal cepat ke Karimunjawa', 'boat'],
    ['Rancabali tea plantation ridge walk', 'mountain'],
  ])('%s', (label, object) => {
    expect(objectFor(label)).toBe(object);
  });
  it('falls back to what kind of stop it is', () => {
    expect(objectFor('Something new', 'food')).toBe('bowl');
    expect(objectFor('Something new', 'activity')).toBe('camera');
    expect(objectFor('Nusa Air CGK → DPS', 'flight')).toBe('plane');
  });
});

describe('the object that stands for a day', () => {
  const day = (title: string | null, ...labels: string[]) =>
    objectForDay(
      labels.map((label) => ({ label })),
      title,
    );
  it('follows the stops, not a word in the title', () => {
    expect(day('Temples above Ubud', 'Pura Kehen', 'Kopi tasting', 'Pura Ulun Danu Batur')).toBe(
      'gate',
    );
  });
  it('gives days that follow each other their own object when they have one', () => {
    const of = (...labels: string[]) => ({ stops: labels.map((label) => ({ label })) });
    expect(
      objectsForDays([
        of('Pura Kehen', 'Pura Ulun Danu Batur'),
        of('Pura Goa Lawah', 'Pura Besakih', 'Tegallalang rice terraces'),
        of('Pura Tanah Lot'),
        of('Pura Luhur Uluwatu'),
      ]),
    ).toEqual(['gate', objectFor('Tegallalang rice terraces'), 'gate', 'gate']);
  });
  it('lets the title settle a tie', () => {
    expect(day('Caves and waterfalls', 'Goa Gajah temple', 'Tegenungan waterfall')).toBe(
      'waterfall',
    );
  });
  it('says something about a day of meals only', () => {
    expect(day(null, 'Check in', 'Soto lunch')).toBe('bowl');
    expect(day(null)).toBeUndefined();
  });
});

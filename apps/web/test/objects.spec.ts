import { describe, expect, it } from 'vitest';
import { objectFor } from '../src/ui/objects.js';

describe('the object that stands for a stop', () => {
  it.each([
    ['Gedung Sate and Asia-Africa walk', 'building'],
    ['National Gallery and Padang walk', 'building'],
    ['Prambanan temple complex before dusk', 'candi'],
    ['Pura Tirta Empul in Tampaksiring', 'gate'],
    ['Senso-ji temple and Nakamise lane', 'pagoda'],
    ['Meiji Jingu forested shrine walk', 'torii'],
    ['Walk across Galata Bridge', 'building'],
    ['Metropolitan Government Building observatory', 'building'],
    ['Gardens by the Bay Supertree Grove', 'palm'],
    ['House reef snorkeling off the jetty', 'beach'],
    ['Drive north to Bangsal harbor', 'car'],
    ['Soto breakfast near Tugu', 'bowl'],
    ['Seafood breakfast at Tsukiji market', 'bowl'],
    ['Javanese noodle lunch near Mendut', 'bowl'],
    ['Jodipan painted riverside village', 'shoe'],
    ['Ceramic studio visit', 'vase'],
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

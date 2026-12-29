import { describe, expect, it } from 'vitest';
import { isIndonesian, readAnswer } from '../../src/agent/answer.js';

const plain = (text: string | null) => text?.replaceAll('\u00a0', ' ');

describe('what Koper wrote', () => {
  it('writes rupiah one way, and short in the headline', () => {
    const { headline, text } = readAnswer(
      'Drafted, Rp 21,103,924 over\n\nFlights are Rp 1,200,000. It is IDR 95,000 each, or Rp 8.5 million in all.',
    );
    expect(plain(headline)).toBe('Drafted, Rp 21,1 jt over');
    expect(plain(text)).toBe(
      'Flights are Rp 1.200.000. It is Rp 95.000 each, or Rp 8.5 million in all.',
    );
    expect(plain(readAnswer('Drafted, Rp 86.364 left').headline)).toBe('Drafted, Rp 86.364 left');
  });

  it('keeps bold words and lists, and drops other signs', () => {
    expect(
      readAnswer('Done\n\n* **Pagi:** minta *ground floor*, 2 * 3 kamar\n• `Sore` bebas').text,
    ).toBe('- **Pagi:** minta ground floor, 2 * 3 kamar\n- Sore bebas');
  });

  it('leaves out the names it uses for itself', () => {
    expect(readAnswer('Done\n\nThe cheapest fare I found (o1) leaves at 21:50.').text).toBe(
      'The cheapest fare I found leaves at 21:50.',
    );
  });

  it('knows when its headline is only the start of a sentence', () => {
    const long = `Lunch is at noon now, ${'and the temple comes after it, '.repeat(6)}as you asked.`;
    const { headline, text, cut } = readAnswer(`${long} Dinner stays.`);
    expect(cut).toBe(true);
    expect(headline).toMatch(/…$/);
    expect(text).toBe(`${long} Dinner stays.`);
    expect(readAnswer('Lunch is at noon now\n\nThe rest stays.').cut).toBe(false);
  });

  it('hears which language a message is in', () => {
    expect(isIndonesian('3 hari di Jogja buat 2 orang')).toBe(true);
    expect(isIndonesian('Ganti kopi jadi yang lebih murah')).toBe(true);
    expect(isIndonesian('3 days in Kyoto from Jakarta for 2 people')).toBe(false);
    expect(isIndonesian('Add nasi goreng di Ubud')).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { readConfig } from '../../src/config.js';

const complete = {
  NODE_ENV: 'production',
  SESSION_SECRET: 'x'.repeat(40),
  DATABASE_URL: 'postgres://db/snaptrip',
  APP_ORIGIN: 'https://snaptrip.example',
};

describe('configuration', () => {
  it('takes an empty line as not set', () => {
    const { port, limits, vertex } = readConfig({
      PORT: '',
      RUNS_PER_HOUR: '',
      VERTEX_MODEL: '',
      VERTEX_THINKING_LEVEL: '',
    });
    expect([port, limits.runsPerHour, vertex.model, vertex.location, vertex.thinkingLevel]).toEqual(
      [3000, 40, 'gemini-3.8-flash', 'global', 'medium'],
    );
  });

  it('refuses a production server without its essentials or without HTTPS', () => {
    expect(readConfig(complete).origin).toBe('https://snaptrip.example');
    for (const name of ['SESSION_SECRET', 'DATABASE_URL', 'APP_ORIGIN']) {
      expect(() => readConfig({ ...complete, [name]: '' })).toThrow(name);
    }
    expect(() => readConfig({ ...complete, APP_ORIGIN: 'http://snaptrip.example' })).toThrow(
      'https',
    );
  });

  it('names a wrong setting without showing its value', () => {
    expect(() => readConfig({ SESSION_SECRET: 'hunter2' })).toThrow(/^(?!.*hunter2).*SESSION/s);
  });
});

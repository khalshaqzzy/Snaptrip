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
    const { port, limits, deepseek } = readConfig({
      PORT: '',
      RUNS_PER_HOUR: '',
      DEEPSEEK_MODEL: '',
    });
    expect([port, limits.runsPerHour, deepseek.model]).toEqual([3000, 40, 'deepseek-flash']);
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

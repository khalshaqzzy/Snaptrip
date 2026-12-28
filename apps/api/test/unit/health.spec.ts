import { describe, expect, it } from 'vitest';
import { HealthController } from '../../src/health/health.controller.js';
import type { Readiness } from '../../src/health/readiness.js';

describe('health', () => {
  it('reports the release and the trip schema version', () => {
    const health = new HealthController({ release: 'abc' } as Readiness);
    expect(health.health()).toEqual({ status: 'ok', release: 'abc', tripSchemaVersion: 1 });
  });
});

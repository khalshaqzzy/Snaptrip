import { describe, expect, it } from 'vitest';
import { HealthController } from '../../src/app.module.js';

describe('health', () => {
  it('reports the trip schema version', () => {
    expect(new HealthController().health()).toMatchObject({ status: 'ok', tripSchemaVersion: 1 });
  });
});

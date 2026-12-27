import { vi } from 'vitest';
import { createMockHarness } from '../mockHarness.js';
import { describeProviderContract } from './providerContract.js';

describeProviderContract('mock', async () => {
  vi.useFakeTimers({ now: new Date('2027-01-02T03:00:00Z') });
  return createMockHarness();
});

import { vi } from 'vitest';
import { MockBackend } from '../src/lib/data/mock/backend.js';
import { memoryStorage, type MockBackendOptions } from '../src/lib/data/mock/state.js';
import type { ProviderHarness } from './contract/providerContract.js';

/** Requires fake timers. `reload()` drops all memory, as a full page load would. */
export function createMockHarness(options: MockBackendOptions = {}) {
  const storage = memoryStorage();
  const resolved: MockBackendOptions = { seedDemoTrips: false, ...options };
  let backend = new MockBackend(storage, resolved);
  const harness = {
    provider: backend.createProvider(),
    get backend() {
      return backend;
    },
    storage,
    reload() {
      backend = new MockBackend(storage, resolved);
      // Keeps `provider` references valid after the simulated page load.
      Object.assign(harness.provider, backend.createProvider());
    },
    async completeSignIn(redirectUrl: string, userId: string) {
      harness.reload();
      const state = new URL(redirectUrl, 'http://localhost').searchParams.get('mock_oauth_state')!;
      return backend.completeSignIn(state, userId).returnTo;
    },
    advance: async (ms: number) => void (await vi.advanceTimersByTimeAsync(ms)),
    dispose: async () => void vi.useRealTimers(),
  };
  return harness satisfies ProviderHarness;
}

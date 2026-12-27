import { vi } from 'vitest';
import { MockBackend } from '../src/lib/data/mock/backend.js';
import { memoryStorage } from '../src/lib/data/mock/state.js';
import type { ProviderHarness } from './contract/providerContract.js';

/** Requires fake timers. `reload()` drops all memory, as a full page load would. */
export function createMockHarness() {
  const storage = memoryStorage();
  let backend = new MockBackend(storage);
  const harness = {
    provider: backend.createProvider(),
    get backend() {
      return backend;
    },
    storage,
    reload() {
      backend = new MockBackend(storage);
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

import type { SnaptripDataProvider } from '@snaptrip/shared';
import { MockBackend } from './backend.js';

const STORAGE_KEY = 'snaptrip-mock-state';

/** Finishes a mock sign-in after its full page redirect, then returns the provider. */
export function createBrowserMockProvider(): SnaptripDataProvider {
  const backend = new MockBackend({
    read: () => sessionStorage.getItem(STORAGE_KEY),
    write: (value) => sessionStorage.setItem(STORAGE_KEY, value),
  });
  document.documentElement.dataset.provider = backend.sentinel;
  const state = new URL(location.href).searchParams.get('mock_oauth_state');
  if (state) history.replaceState(null, '', backend.completeSignIn(state).returnTo);
  return backend.createProvider();
}

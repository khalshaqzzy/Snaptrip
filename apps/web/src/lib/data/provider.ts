import type { SnaptripDataProvider } from '@snaptrip/shared';

export type { SnaptripDataProvider } from '@snaptrip/shared';

export interface ProviderHooks {
  /** A request was refused because nobody is signed in any more. */
  onSessionEnded: () => void;
}

/**
 * Loads the configured provider. The mock is a separate chunk behind a compile-time constant, so
 * a production build with VITE_DATA_PROVIDER=http does not contain it.
 */
export async function loadDataProvider(hooks: ProviderHooks): Promise<SnaptripDataProvider> {
  if (import.meta.env.VITE_DATA_PROVIDER === 'mock') {
    const { createBrowserMockProvider } = await import('./mock/browser.js');
    return createBrowserMockProvider(hooks);
  }
  const { createHttpProvider } = await import('./http.js');
  return createHttpProvider({ ...hooks, onWake: whenBack });
}

/** The network is there again, or the traveler looks at the page again. */
function whenBack(awake: () => void): () => void {
  const seen = () => document.visibilityState === 'visible' && awake();
  addEventListener('online', awake);
  addEventListener('focus', seen);
  document.addEventListener('visibilitychange', seen);
  return () => {
    removeEventListener('online', awake);
    removeEventListener('focus', seen);
    document.removeEventListener('visibilitychange', seen);
  };
}

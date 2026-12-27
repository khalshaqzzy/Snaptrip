import type { SnaptripDataProvider } from '@snaptrip/shared';

export type { SnaptripDataProvider } from '@snaptrip/shared';

/**
 * Loads the configured provider. The mock is a separate chunk behind a compile-time constant, so
 * a production build with VITE_DATA_PROVIDER=http does not contain it.
 */
export async function loadDataProvider(): Promise<SnaptripDataProvider> {
  if (import.meta.env.VITE_DATA_PROVIDER === 'mock') {
    const { createBrowserMockProvider } = await import('./mock/browser.js');
    return createBrowserMockProvider();
  }
  throw new Error('The HTTP data provider is not available yet');
}

import { QueryClient } from '@tanstack/react-query';
import { SnaptripError, type SnaptripDataProvider } from '@snaptrip/shared';
import { loadDataProvider } from './provider.js';

let provider: SnaptripDataProvider | null = null;

export async function startDataProvider(): Promise<void> {
  provider = await loadDataProvider();
}

/** The loaded provider. Only available after `startDataProvider` resolves. */
export function data(): SnaptripDataProvider {
  if (!provider) throw new Error('The data provider is not loaded');
  return provider;
}

const FINAL = new Set(['NOT_FOUND', 'GONE', 'UNAUTHORIZED', 'VALIDATION', 'CONFLICT', 'STALE']);

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 30 * 60_000,
      retry: (count, error) => !FINAL.has(errorCode(error) ?? '') && count < 2,
      retryDelay: (attempt) => Math.min(500 * 2 ** attempt, 4000),
      refetchOnWindowFocus: false,
    },
  },
});

export function errorCode(error: unknown): SnaptripError['code'] | null {
  return error instanceof SnaptripError ? error.code : null;
}

/** Wording for the traveler. Unknown failures never show internal text. */
export function errorText(error: unknown): string {
  return error instanceof SnaptripError
    ? error.message
    : 'Something went wrong on our side. Try again.';
}

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

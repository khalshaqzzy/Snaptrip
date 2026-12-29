import { focusManager, QueryClient } from '@tanstack/react-query';
import { SnaptripError, type SnaptripDataProvider } from '@snaptrip/shared';
import { sentence } from '../format.js';
import { loadDataProvider, type ProviderHooks } from './provider.js';
import { Unreachable } from './unreachable.js';

let provider: SnaptripDataProvider | null = null;

export async function startDataProvider(hooks: ProviderHooks): Promise<void> {
  provider = await loadDataProvider(hooks);
}

/** The loaded provider. Only available after `startDataProvider` resolves. */
export function data(): SnaptripDataProvider {
  if (!provider) throw new Error('The data provider is not loaded');
  return provider;
}

const FINAL = new Set(['NOT_FOUND', 'GONE', 'UNAUTHORIZED', 'VALIDATION', 'CONFLICT', 'STALE']);

/** Nobody watches a page load for longer than this, so a longer wait is said instead of kept. */
const SHORT_WAIT_MS = 4000;
const askedToWait = (error: unknown) =>
  error instanceof SnaptripError ? (error.retryAfterMs ?? 0) : 0;

/** Asking again right away would bring the same answer, or is what the server asked not to do. */
const isFinal = (error: unknown) =>
  FINAL.has(errorCode(error) ?? '') || askedToWait(error) > SHORT_WAIT_MS;
/** A page asks for its content before it opens. What was refused then is not asked once more by the page. */
const JUST_MS = 3000;

// Two windows side by side are both visible the whole time. The one that is used next catches up.
focusManager.setEventListener((check) => {
  const back = () => check();
  addEventListener('focus', back);
  document.addEventListener('visibilitychange', back);
  return () => {
    removeEventListener('focus', back);
    document.removeEventListener('visibilitychange', back);
  };
});

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 30 * 60_000,
      retry: (count, error) => !isFinal(error) && count < 2,
      retryOnMount: ({ state }) =>
        !isFinal(state.error) || Date.now() - state.errorUpdatedAt > JUST_MS,
      retryDelay: (attempt, error) =>
        Math.max(askedToWait(error), Math.min(500 * 2 ** attempt, 4000)),
      refetchOnWindowFocus: false,
    },
    // Without a connection a button says so at once. The default keeps it for later, and would delete a
    // trip minutes after the traveler had decided to keep it.
    mutations: { networkMode: 'always' },
  },
});

export function errorCode(error: unknown): SnaptripError['code'] | null {
  return error instanceof SnaptripError ? error.code : null;
}

/** Wording for the traveler. Unknown failures never show internal text. */
export function errorText(error: unknown): string {
  if (error instanceof SnaptripError) return error.message;
  return error instanceof Unreachable
    ? 'Snaptrip could not be reached. Check your connection and try again'
    : 'Something went wrong on our side. Try again';
}
/** The same where other sentences stand next to it. */
export const errorSentence = (error: unknown) => sentence(errorText(error));

const AGAIN_MS = [500, 1500];
/**
 * Sends a request that carries an id of its own, and sends it again when no proper answer came. The
 * server knows the id, so one that did arrive the first time still counts once.
 */
export async function persist<T>(send: () => Promise<T>): Promise<T> {
  for (const wait of AGAIN_MS) {
    try {
      return await send();
    } catch (error) {
      if (errorCode(error) !== null || !navigator.onLine) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  return send();
}

/** Removes something. When it is gone already, for example because the first answer was lost, that is fine. */
export const persistRemoval = <T>(send: () => Promise<T>, gone: 'NOT_FOUND' | 'GONE') =>
  persist(send).catch((error: unknown) => {
    if (errorCode(error) !== gone) throw error;
    return null;
  });

export function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

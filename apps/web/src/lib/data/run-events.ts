import {
  isTerminal,
  RunCursor,
  SnaptripError,
  SseDecoder,
  type ErrorCode,
  type RunEvent,
} from '@snaptrip/shared';

/** Opens the event stream after `lastSeq` (sent as `Last-Event-ID` over HTTP). */
export type ConnectRunStream = (
  lastSeq: number,
  signal: AbortSignal | undefined,
) => AsyncIterable<Uint8Array>;

export interface ReadOptions {
  afterSeq: number;
  signal?: AbortSignal;
  retryMs?: number;
  /** The run is over and only read again. Then a failure is said soon instead of waited out. */
  ended?: boolean;
  /** Calls back when the network or the page is back, and returns how to stop listening. */
  onWake?: (awake: () => void) => () => void;
}

const MAX_FAILURES = 6;
const MAX_WAIT_MS = 30_000;
/** The server says something every eight seconds, so after two missed ones nobody is there. */
const SILENCE_MS = 20_000;
/** After sleep a connection can look open and be dead. One missed beat is enough to doubt it. */
const DOUBT_MS = 10_000;
/** Asking again would only be refused again. */
const FINAL = new Set<ErrorCode>(['UNAUTHORIZED', 'NOT_FOUND', 'GONE', 'VALIDATION']);

/** Yields each run event once and reconnects until the run ends. Shared by every provider. */
export async function* readRunEvents(
  connect: ConnectRunStream,
  options: ReadOptions,
): AsyncGenerator<RunEvent> {
  const { signal, retryMs = 500, onWake } = options;
  const cursor = new RunCursor(options.afterSeq);
  const most = options.ended ? 1 : MAX_FAILURES;
  let failures = 0;
  let awake: () => void = () => undefined;
  const stopListening = onWake?.(() => awake());
  try {
    while (!signal?.aborted) {
      const decoder = new SseDecoder();
      const attempt = new AbortController();
      const drop = () => attempt.abort();
      signal?.addEventListener('abort', drop, { once: true });
      let heard = Date.now();
      awake = () => Date.now() - heard > DOUBT_MS && drop();
      let waitMs = 0;
      try {
        for await (const chunk of untilSilent(connect(cursor.lastSeq, attempt.signal), attempt)) {
          heard = Date.now();
          for (const event of decoder.push(chunk)) {
            if (!cursor.accept(event)) continue;
            failures = 0;
            yield event;
            if (isTerminal(event)) return;
          }
          if (signal?.aborted) return;
        }
      } catch (error) {
        if (signal?.aborted) return;
        if (error instanceof SnaptripError) {
          if (FINAL.has(error.code) || (options.ended && error.retryAfterMs)) throw error;
          waitMs = Math.min(error.retryAfterMs ?? 0, MAX_WAIT_MS);
        }
        if (failures >= most) throw error;
      } finally {
        signal?.removeEventListener('abort', drop);
      }
      if (++failures > most) throw new Error('The run stream ended before the run finished');
      await new Promise<void>((resolve) => {
        const go = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', go);
          resolve();
        };
        const timer = setTimeout(go, Math.max(waitMs, retryMs * 2 ** (failures - 1)));
        signal?.addEventListener('abort', go, { once: true });
        // Whatever failed while the network was away says nothing about now.
        awake = () => {
          failures = 0;
          go();
        };
      });
    }
  } finally {
    stopListening?.();
  }
}

/** Ends with an error once nothing came for a while, or as soon as the attempt is given up. */
async function* untilSilent(
  stream: AsyncIterable<Uint8Array>,
  attempt: AbortController,
): AsyncGenerator<Uint8Array> {
  const chunks = stream[Symbol.asyncIterator]();
  let gaveUp = () => {};
  const givenUp = new Promise<never>((_, reject) => {
    gaveUp = () => reject(new Error('The run stream went silent'));
  });
  // It can be given up while nobody waits for a chunk.
  givenUp.catch(() => undefined);
  attempt.signal.addEventListener('abort', gaveUp, { once: true });
  try {
    for (;;) {
      const timer = setTimeout(() => attempt.abort(), SILENCE_MS);
      const next = chunks.next();
      next.catch(() => undefined);
      const { done, value } = await Promise.race([next, givenUp]).finally(() =>
        clearTimeout(timer),
      );
      if (done) return;
      yield value;
    }
  } finally {
    attempt.abort();
    // Not waited for: a dead connection would never answer.
    void chunks.return?.().catch(() => undefined);
  }
}

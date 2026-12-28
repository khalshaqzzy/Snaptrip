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

const MAX_FAILURES = 6;
/** Asking again would only be refused again. */
const FINAL = new Set<ErrorCode>(['UNAUTHORIZED', 'NOT_FOUND', 'GONE', 'VALIDATION']);

/** Yields each run event once and reconnects until the run ends. Shared by every provider. */
export async function* readRunEvents(
  connect: ConnectRunStream,
  options: { afterSeq: number; signal?: AbortSignal; retryMs?: number },
): AsyncGenerator<RunEvent> {
  const { signal, retryMs = 500 } = options;
  const cursor = new RunCursor(options.afterSeq);
  let failures = 0;
  while (!signal?.aborted) {
    const decoder = new SseDecoder();
    try {
      for await (const chunk of connect(cursor.lastSeq, signal)) {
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
      if (error instanceof SnaptripError && FINAL.has(error.code)) throw error;
      if (failures >= MAX_FAILURES) throw error;
    }
    if (++failures > MAX_FAILURES) throw new Error('The run stream ended before the run finished');
    await new Promise((resolve) => setTimeout(resolve, retryMs * 2 ** (failures - 1)));
  }
}

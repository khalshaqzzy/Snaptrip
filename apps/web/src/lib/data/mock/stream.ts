import { encodeRunEvent, isTerminal, type RunEvent } from '@snaptrip/shared';

const CHUNK_SIZES = [7, 64, 1, 23, 311, 5];

/**
 * Emits raw `text/event-stream` bytes in uneven chunks. After a reconnect it repeats the last
 * delivered event, so the client has to drop duplicates.
 */
export async function* mockWire(
  events: readonly RunEvent[],
  lastSeq: number,
  options: {
    changed: () => Promise<void>;
    signal: AbortSignal | undefined;
    /** Ends the connection after this many events. */
    dropAfter: number | null;
  },
): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  let next = Math.max(0, lastSeq - 1);
  let sent = 0;
  let chunk = 0;
  while (!options.signal?.aborted) {
    const event = events[next];
    if (!event) {
      await options.changed();
      continue;
    }
    if (sent === options.dropAfter) return;
    const bytes = encoder.encode(encodeRunEvent(event));
    for (let at = 0; at < bytes.length;) {
      const size = CHUNK_SIZES[chunk++ % CHUNK_SIZES.length]!;
      yield bytes.slice(at, at + size);
      at += size;
    }
    next += 1;
    sent += 1;
    if (isTerminal(event)) return;
  }
}

import { encodeRunEvent, SnaptripError, type RunEvent } from '@snaptrip/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpProvider } from '../src/lib/data/http.js';
import { readRunEvents, type ConnectRunStream } from '../src/lib/data/run-events.js';

const text = (seq: number): RunEvent => ({
  runId: 'run-1',
  seq,
  type: 'text.delta',
  data: { text: String(seq) },
});
const end = (seq: number): RunEvent => ({
  runId: 'run-1',
  seq,
  type: 'run.finished',
  data: { status: 'completed', message: 'Done', receipt: null, suggestions: [] },
});
const bytes = (event: RunEvent) => new TextEncoder().encode(encodeRunEvent(event));

describe('the events of a run', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** Plays one script per connection and notes where each one began. */
  function server(...scripts: ((signal: AbortSignal) => AsyncIterable<Uint8Array>)[]) {
    const from: number[] = [];
    const connect: ConnectRunStream = (lastSeq, signal) => {
      from.push(lastSeq);
      return scripts[Math.min(from.length, scripts.length) - 1]!(signal!);
    };
    return { from, connect };
  }
  const says = (...events: RunEvent[]) =>
    async function* () {
      for (const event of events) yield bytes(event);
    };
  const thenNothing = (...events: RunEvent[]) =>
    async function* () {
      for (const event of events) yield bytes(event);
      // A dead connection does not even answer when it is given up.
      await new Promise(() => undefined);
    };
  const refuses = (error: Error) =>
    // eslint-disable-next-line require-yield -- it fails before it says anything
    async function* (): AsyncGenerator<Uint8Array> {
      throw error;
    };
  const read = (connect: ConnectRunStream, more: Partial<Parameters<typeof readRunEvents>[1]>) => {
    const seen: number[] = [];
    const done = (async () => {
      for await (const event of readRunEvents(connect, { afterSeq: 0, ...more })) {
        seen.push(event.seq);
      }
    })();
    // The test looks at it later than it can fail.
    done.catch(() => undefined);
    return { seen, done };
  };

  it('gives up a connection that went silent and goes on where it was', async () => {
    const { from, connect } = server(thenNothing(text(1)), says(text(1), text(2), end(3)));
    const { seen, done } = read(connect, {});
    await vi.advanceTimersByTimeAsync(19_000);
    expect(from).toEqual([0]);
    await vi.advanceTimersByTimeAsync(2_000);
    await done;
    expect(from).toEqual([0, 1]);
    expect(seen).toEqual([1, 2, 3]);
  });

  it('gives up soon on a run that is over', async () => {
    const busy = new SnaptripError('RATE_LIMITED', 'Slow down', undefined, 60_000);
    for (const [error, times] of [
      [new Error('503'), 2],
      [busy, 1],
    ] as const) {
      const connect = vi.fn(refuses(error));
      const { done } = read(connect, { ended: true });
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(done).rejects.toBe(error);
      expect(connect).toHaveBeenCalledTimes(times);
    }
  });

  it('doubts an old connection when the page wakes up, and not a fresh one', async () => {
    let wake = () => {};
    const onWake = (awake: () => void) => {
      wake = awake;
      return () => (wake = () => {});
    };
    const { from, connect } = server(thenNothing(text(1)), says(end(2)));
    const { done } = read(connect, { onWake });
    await vi.advanceTimersByTimeAsync(2_000);
    wake();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(from).toEqual([0]);
    await vi.advanceTimersByTimeAsync(9_000);
    wake();
    await vi.advanceTimersByTimeAsync(600);
    await done;
    expect(from).toEqual([0, 1]);
  });

  it('waits as long as the server asks, but not once the network is back', async () => {
    let wake = () => {};
    const busy = refuses(new SnaptripError('RATE_LIMITED', 'Slow down', undefined, 12_000));
    const { from, connect } = server(busy, busy, says(end(1)));
    const { done } = read(connect, {
      onWake: (awake) => {
        wake = awake;
        return () => undefined;
      },
    });
    await vi.advanceTimersByTimeAsync(11_000);
    expect(from).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(from).toHaveLength(2);
    wake();
    await vi.advanceTimersByTimeAsync(0);
    await done;
    expect(from).toHaveLength(3);
  });

  it('stops at once when it is left, and does not repeat what is final', async () => {
    const leave = new AbortController();
    const silent = server(thenNothing(text(1)));
    const { done } = read(silent.connect, { signal: leave.signal });
    await vi.advanceTimersByTimeAsync(100);
    leave.abort();
    await vi.advanceTimersByTimeAsync(0);
    await done;
    const gone = server(refuses(new SnaptripError('NOT_FOUND', 'There is nothing here')));
    const lost = read(gone.connect, {});
    await vi.advanceTimersByTimeAsync(0);
    await expect(lost.done).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(gone.from).toEqual([0]);
  });
});

describe('the provider over HTTP', () => {
  const answer = (body: string, status: number, type: string) =>
    createHttpProvider({
      onSessionEnded: () => ended++,
      fetch: () =>
        Promise.resolve(new Response(body, { status, headers: { 'content-type': type } })),
    });
  let ended = 0;
  beforeEach(() => void (ended = 0));

  it('takes no page for data, such as the sign-in of a hotel', async () => {
    const hotel = answer('<html>Welcome</html>', 200, 'text/html');
    await expect(hotel.session.get({})).rejects.not.toBeInstanceOf(SnaptripError);
    await expect(hotel.proofs.file({ proofId: 'p' })).rejects.toThrow('not from the API');
  });

  it('says that the session ended, and passes on how long to wait', async () => {
    const refused = answer(
      JSON.stringify({ code: 'UNAUTHORIZED', message: 'Sign in to continue' }),
      401,
      'application/json',
    );
    await expect(refused.trips.list({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(ended).toBe(1);
    const busy = answer(
      JSON.stringify({ code: 'RATE_LIMITED', message: 'Slow down', retryAfterMs: 2000 }),
      429,
      'application/json',
    );
    await expect(busy.trips.list({})).rejects.toMatchObject({ retryAfterMs: 2000 });
    await expect(answer('Bad gateway', 502, 'text/html').trips.list({})).rejects.toThrow('502');
    expect(ended).toBe(1);
  });
});

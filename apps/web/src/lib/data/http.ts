import {
  ApiErrorSchema,
  SnaptripError,
  type Endpoint,
  type SnaptripDataProvider,
} from '@snaptrip/shared';
import { bindEndpoints } from './bind.js';
import { readRunEvents, type ReadOptions } from './run-events.js';
import { Unreachable } from './unreachable.js';

export interface HttpOptions {
  /** Empty in the browser, where the API has the same origin. */
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Called when a request was refused because the session ended. */
  onSessionEnded?: () => void;
  /** See `ReadOptions` of the run events. */
  onWake?: ReadOptions['onWake'];
}

/** A phone that changes networks can leave a request open forever. Then it has to be sent again. */
const LIMIT_MS = 12_000;
/** These wait for other services, or carry a file. */
const LONG_LIMIT_MS = 120_000;
const LONG = new Set([
  'trips.getLiveContext',
  // Both can wait for the end of the run before it.
  'runs.steer',
  'runs.rideTime',
  'travel.searchFlights',
  'travel.compareStays',
  'travel.routeLeg',
  'travel.lookupPlaces',
  'proofs.upload',
  'proofs.confirm',
  'proofs.file',
  'photos.upload',
  'stories.publish',
]);

const noAnswer = (cause: unknown) => {
  throw new Unreachable('No answer', { cause });
};

/** The provider over HTTP. Paths, methods and shapes come from the endpoint registry (ADR 0004). */
export function createHttpProvider(options: HttpOptions = {}): SnaptripDataProvider {
  const { baseUrl = '', onSessionEnded, onWake } = options;
  const send = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  async function request(path: string, init: RequestInit): Promise<Response> {
    const answer = await send(baseUrl + path, { credentials: 'same-origin', ...init }).catch(
      noAnswer,
    );
    if (answer.ok) return answer;
    const error = await readError(answer);
    if (error instanceof SnaptripError && error.code === 'UNAUTHORIZED') onSessionEnded?.();
    throw error;
  }

  return bindEndpoints(
    async (name, endpoint, input) => {
      const { path, init } = toRequest(endpoint, input as Record<string, unknown>);
      const signal = AbortSignal.timeout(LONG.has(name) ? LONG_LIMIT_MS : LIMIT_MS);
      const answer = await request(path, { ...init, signal });
      if (answer.headers.get('content-type')?.startsWith('application/json')) {
        return endpoint.output.parse(await answer.json().catch(noAnswer));
      }
      const mimeType = answer.headers.get('content-type') ?? 'application/octet-stream';
      // A page where data was expected comes from something in between, such as a hotel's sign-in.
      if (mimeType.startsWith('text/html')) throw new Error('This answer is not from the API');
      const bytes = new Uint8Array(await answer.arrayBuffer().catch(noAnswer));
      return endpoint.output.parse({ mimeType, bytes });
    },
    ({ runId, afterSeq, signal, ended }) =>
      readRunEvents(
        async function* (lastSeq, abort) {
          const path = `/api/runs/${encodeURIComponent(runId)}/events?afterSeq=${lastSeq}`;
          const answer = await request(path, abort ? { signal: abort } : {});
          if (!answer.headers.get('content-type')?.startsWith('text/event-stream')) {
            throw new Error('This answer is not a stream of the API');
          }
          const reader = answer.body!.getReader();
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) return;
              yield value;
            }
          } finally {
            void reader.cancel().catch(() => undefined);
          }
        },
        { afterSeq, ...(signal && { signal }), ...(ended && { ended }), ...(onWake && { onWake }) },
      ),
  );
}

function toRequest(
  endpoint: Endpoint,
  input: Record<string, unknown>,
): { path: string; init: RequestInit } {
  const rest = { ...input };
  let path = endpoint.path.replace(/:(\w+)/g, (_match, name: string) => {
    const value = String(rest[name]);
    delete rest[name];
    return encodeURIComponent(value);
  });
  const { method } = endpoint;
  if (method !== 'POST') {
    const query = new URLSearchParams();
    const add = (fields: Record<string, unknown>) => {
      for (const [name, value] of Object.entries(fields)) {
        if (value === null || value === undefined) continue;
        if (typeof value === 'object') add(value as Record<string, unknown>);
        else query.set(name, String(value));
      }
    };
    add(rest);
    if (query.size) path += `?${query.toString()}`;
    return { path, init: { method } };
  }
  if (rest.bytes instanceof Uint8Array) {
    const form = new FormData();
    form.set('fileName', String(rest.fileName));
    form.set('file', new Blob([rest.bytes as Uint8Array<ArrayBuffer>]));
    return { path, init: { method, body: form } };
  }
  const headers = { 'Content-Type': 'application/json' };
  return { path, init: { method, headers, body: JSON.stringify(rest) } };
}

/** An answer that is not ours, such as an error page of a proxy, stays an unknown failure. */
async function readError(answer: Response): Promise<Error> {
  try {
    const { code, message, details, retryAfterMs } = ApiErrorSchema.parse(await answer.json());
    return new SnaptripError(code, message, details, retryAfterMs);
  } catch {
    return new Error(`The server answered with ${answer.status}`);
  }
}

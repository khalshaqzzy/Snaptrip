import {
  EndpointRegistry,
  SnaptripError,
  type Endpoint,
  type EndpointOutput,
} from '@snaptrip/shared';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import type { z } from 'zod';
import type { Config } from '../config.js';
import { HTTP_STATUS, toApiError } from '../core/errors.js';
import type { Limits } from '../core/limits.js';
import type { Log } from '../core/log.js';
import { MINUTE_MS } from '../core/runtime.js';
import type { Sessions } from '../auth/sessions.js';
import { Caller } from './caller.js';
import { readInput, withoutNul } from './input.js';

type Registry = typeof EndpointRegistry;
type Input<E> = E extends Endpoint<infer I, z.ZodType> ? z.output<I> : never;
type Awaitable<T> = T | Promise<T>;

/** One function per endpoint of the registry, checked by the compiler. */
export type Handlers = {
  [N in keyof Registry]: {
    [M in keyof Registry[N]]: (
      input: Input<Registry[N][M]>,
      caller: Caller,
    ) => Awaitable<EndpointOutput<Registry[N][M]>>;
  };
};

/** Far above what the pages ask for by themselves, so it only stops a script. */
const GENERAL = { max: 600, perMs: MINUTE_MS };

export interface RouterParts {
  handlers: Handlers;
  config: Config;
  sessions: Sessions;
  limits: Limits;
  log: Log;
}

export function createApiRouter(parts: RouterParts): Router {
  const router = express.Router();
  router.use((_req, res, next) => {
    // Private data and answers that differ per person. The feed does too.
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  router.use(refuseOtherSites(parts.config.origin));
  router.use(express.json({ limit: '1mb', strict: true, reviver: withoutNul }));
  for (const [namespace, group] of Object.entries(EndpointRegistry)) {
    for (const [method, endpoint] of Object.entries(group as Record<string, Endpoint>)) {
      const handler = (parts.handlers as unknown as Record<string, Record<string, AnyHandler>>)[
        namespace
      ]![method]!;
      const path = endpoint.path.replace(/^\/api/, '');
      const verb = endpoint.method.toLowerCase() as 'get' | 'post' | 'delete';
      router[verb](path, serve(`${namespace}.${method}`, endpoint, handler, parts));
    }
  }
  router.use(answerErrors(parts.log));
  return router;
}

type AnyHandler = (input: unknown, caller: Caller) => Awaitable<unknown>;

export function callerOf(req: Request, session: Caller['session'], res: Response): Caller {
  const gone = new AbortController();
  // The visitor may have left while the session was read.
  if (res.destroyed) gone.abort();
  else res.once('close', () => gone.abort());
  return new Caller(session, gone.signal, req, res);
}

function serve(name: string, endpoint: Endpoint, handler: AnyHandler, parts: RouterParts) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const started = performance.now();
    res.once('finish', () =>
      parts.log.info('request', {
        endpoint: name,
        status: res.statusCode,
        ms: Math.round(performance.now() - started),
      }),
    );
    try {
      const caller = callerOf(req, await parts.sessions.read(req.headers.cookie), res);
      parts.limits.take(`all:${caller.limitKey}`, GENERAL);
      if (endpoint.access === 'user') void caller.userId;
      if (endpoint.access === 'operator' && !caller.session?.isOperator) {
        throw new SnaptripError('NOT_FOUND', 'There is nothing here');
      }
      const parsed = endpoint.input.safeParse(await readInput(endpoint, req));
      if (!parsed.success) {
        const fields = parsed.error.issues.map((issue) => `${issue.path.join('.')}:${issue.code}`);
        parts.log.warn('request refused', { endpoint: name, fields: fields.slice(0, 5).join(' ') });
        throw new SnaptripError('VALIDATION', refusal(parsed.error));
      }
      const output = await handler(parsed.data, caller);
      if (res.headersSent || res.destroyed) return;
      send(res, endpoint.output.parse(output));
    } catch (error) {
      next(error);
    }
  };
}

function send(res: Response, output: unknown): void {
  const file = output as { mimeType?: string; bytes?: Uint8Array } | null;
  if (file && file.bytes instanceof Uint8Array && file.mimeType) {
    // Shown by the page itself. Opened directly, it must not act as a page of ours.
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Type', file.mimeType);
    res.end(file.bytes);
    return;
  }
  res.json(output);
}

/** The traveler never saw the names of our fields, so the sentence has none. */
function refusal(error: z.ZodError): string {
  const tooLong = error.issues.find((i) => i.code === 'too_big' && i.origin === 'string');
  if (tooLong?.code === 'too_big') {
    return `This text is too long. Keep it under ${Number(tooLong.maximum).toLocaleString('en-US')} characters`;
  }
  return 'Something in this request does not fit. Check what you entered and try again';
}

/** The cookie already stays off cross-site POST requests; this also covers sibling subdomains. */
function refuseOtherSites(origin: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    const site = req.headers['sec-fetch-site'];
    const from = req.headers.origin;
    if ((from && from !== origin) || (site && site !== 'same-origin' && site !== 'none')) {
      return next(new SnaptripError('VALIDATION', 'Open Snaptrip itself to do this'));
    }
    next();
  };
}

export function answerErrors(log: Log) {
  return (error: unknown, _req: Request, res: Response, next: NextFunction) => {
    const { body, known } = toApiError(fromParser(error));
    if (!known) log.error('request failed', error);
    if (res.headersSent) return next(error);
    if (body.retryAfterMs) res.setHeader('Retry-After', Math.ceil(body.retryAfterMs / 1000));
    res.status(HTTP_STATUS[body.code]).json(body);
  };
}

/** Errors of Express and its JSON parser, which have a format of their own. */
function fromParser(error: unknown): unknown {
  if (error instanceof URIError) return new SnaptripError('NOT_FOUND', 'There is nothing here');
  switch ((error as { type?: unknown } | null)?.type) {
    case 'entity.too.large':
      return new SnaptripError('VALIDATION', 'This is too much to send at once');
    case 'entity.parse.failed':
    case 'encoding.unsupported':
    case 'charset.unsupported':
    case 'request.aborted':
    case 'request.size.invalid':
      return new SnaptripError('VALIDATION', 'This request did not arrive whole. Try again');
    default:
      return error;
  }
}

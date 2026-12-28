import { SnaptripError, type ApiError, type ErrorCode } from '@snaptrip/shared';

export const HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
  STALE: 409,
  GONE: 410,
  RATE_LIMITED: 429,
  UPSTREAM_DEGRADED: 503,
};

export const notFound = (what: string): SnaptripError =>
  new SnaptripError('NOT_FOUND', `${what} is not available`);

const UNEXPECTED: ApiError = {
  code: 'UPSTREAM_DEGRADED',
  message: 'Something went wrong on our side. Try again in a moment',
};

/** What the traveler gets to read. `known` is false when the cause has to be logged. */
export function toApiError(error: unknown): { body: ApiError; known: boolean } {
  if (error instanceof SnaptripError) {
    const { code, message, details, retryAfterMs } = error;
    return {
      known: true,
      body: { code, message, ...(details && { details }), ...(retryAfterMs && { retryAfterMs }) },
    };
  }
  return { known: false, body: UNEXPECTED };
}

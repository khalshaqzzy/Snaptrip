import { SnaptripError, type Session } from '@snaptrip/shared';
import type { Request, Response } from 'express';

/** Who sent a request. */
export class Caller {
  constructor(
    readonly session: Session | null,
    /** Aborted when the connection is gone. */
    readonly signal: AbortSignal,
    /** Only for cookies. Input comes through the registry. */
    readonly req: Request,
    readonly res: Response,
  ) {}

  /** Refuses a guest. The registry already did for endpoints that need an account. */
  get userId(): string {
    if (!this.session) throw new SnaptripError('UNAUTHORIZED', 'Sign in to continue');
    return this.session.userId;
  }

  /** The address stands in for a visitor who is not signed in. It is never stored or logged. */
  get limitKey(): string {
    return this.session?.userId ?? this.req.ip ?? 'unknown';
  }
}

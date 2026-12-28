import { SnaptripError } from '@snaptrip/shared';
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Config } from '../config.js';
import { randomToken, sha256 } from '../core/crypto.js';
import type { Db, Tx } from '../core/db.js';
import type { Log } from '../core/log.js';
import { MINUTE_MS, type Runtime } from '../core/runtime.js';
import type { Units } from '../core/unit.js';
import type { Intents } from '../intents/intents.js';
import { hostCookie, readCookie, type Cookie } from './cookies.js';
import type { Identity, IdentityProvider } from './google.js';
import type { Sessions } from './sessions.js';

const STATE_LIFETIME_MS = 15 * MINUTE_MS;

interface Outcome {
  path: string;
  /** Null when the visitor stays a guest. */
  userId: string | null;
}

/** Google sign-in: leaving for Google, and coming back with a session and the unfinished request. */
export class SignIn {
  /** Ties the way back to the browser that left, so nobody can be signed in to another account. */
  private readonly browser: Cookie;
  /** A callback that is opened twice at once does its work once. */
  private readonly inFlight = new Map<string, Promise<Outcome>>();

  constructor(
    private readonly db: Db,
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly config: Config,
    private readonly log: Log,
    private readonly identity: IdentityProvider,
    private readonly sessions: Sessions,
    private readonly intents: Intents,
  ) {
    this.browser = hostCookie('snaptrip_sign_in', config.origin.startsWith('https:'));
  }

  async leave(
    { returnTo, intentId }: { returnTo: string; intentId: string | null },
    req: Request,
    res: Response,
  ): Promise<{ redirectUrl: string }> {
    if (!this.identity.ready) {
      throw new SnaptripError('UPSTREAM_DEGRADED', 'Sign-in is not set up yet');
    }
    if (!this.isOurs(returnTo)) {
      throw new SnaptripError('VALIDATION', 'This page cannot be opened after signing in');
    }
    if (intentId) await this.intents.open(intentId);
    const state = randomToken();
    const verifier = randomToken();
    // Kept when it is there already, so signing in from two tabs works in both.
    const known = readCookie(req.headers.cookie, this.browser.name);
    const browser = known && /^[\w-]{43}$/.test(known) ? known : randomToken();
    await this.db
      .insertInto('oauth_states')
      .values({
        state_hash: sha256(state),
        browser_hash: sha256(browser),
        code_verifier: verifier,
        return_to: returnTo,
        intent_id: intentId,
        created_at: this.runtime.now(),
        expires_at: this.runtime.after(STATE_LIFETIME_MS),
      })
      .execute();
    res.cookie(this.browser.name, browser, { ...this.browser.options, maxAge: STATE_LIFETIME_MS });
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    return { redirectUrl: this.identity.authorizeUrl({ state, challenge }) };
  }

  /** Answers the redirect from Google. Never shows an error page: the web app says what happened. */
  async comeBack(req: Request, res: Response): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      res.redirect(303, await this.arrive(req, res));
    } catch (error) {
      this.log.error('sign-in failed', error);
      res.redirect(303, '/?signin=failed');
    }
  }

  private async arrive(req: Request, res: Response): Promise<string> {
    const { state, code, error } = req.query;
    const outcome = await this.outcome(
      typeof state === 'string' ? state : '',
      typeof code === 'string' && !error ? code : null,
      // Google says so when the traveler pressed Cancel. Anything else went wrong.
      error === 'access_denied' ? 'cancelled' : 'failed',
      readCookie(req.headers.cookie, this.browser.name),
    );
    if (outcome.userId) {
      const { userId } = outcome;
      const token = await this.units.run(({ tx }) => this.sessions.start(tx, userId));
      this.sessions.give(res, token);
    }
    return outcome.path;
  }

  /** Without this, going back to the callback after signing out would sign in again. */
  forget(res: Response): void {
    res.clearCookie(this.browser.name, this.browser.options);
  }

  private async outcome(
    state: string,
    code: string | null,
    otherwise: 'cancelled' | 'failed',
    browser: string | undefined,
  ): Promise<Outcome> {
    const stateHash = sha256(state);
    const known = await this.db
      .selectFrom('oauth_states')
      .selectAll()
      .where('state_hash', '=', stateHash)
      .where('expires_at', '>', this.runtime.now())
      .executeTakeFirst();
    if (!known) return { path: `/?signin=${otherwise}`, userId: null };
    const guest = { path: withQuery(known.return_to, 'signin', otherwise), userId: null };
    if (!browser || sha256(browser) !== known.browser_hash) return guest;
    if (known.result_path && known.user_id) {
      return { path: known.result_path, userId: known.user_id };
    }
    if (!code) return guest;
    const running = this.inFlight.get(stateHash);
    if (running) return running;
    const work = this.finish(known, code).catch((error: unknown) => {
      this.log.error('sign-in failed', error);
      return guest;
    });
    this.inFlight.set(stateHash, work);
    try {
      return await work;
    } finally {
      this.inFlight.delete(stateHash);
    }
  }

  private async finish(
    known: {
      state_hash: string;
      code_verifier: string;
      return_to: string;
      intent_id: string | null;
    },
    code: string,
  ): Promise<Outcome> {
    const identity = await this.identity.identify(code, known.code_verifier);
    const userId = await this.units.run(({ tx }) => this.remember(tx, identity));
    let path = known.return_to;
    if (known.intent_id) {
      try {
        const { resultTripId } = await this.intents.claim(known.intent_id, userId);
        if (resultTripId) path = `/trip/${resultTripId}`;
      } catch (error) {
        // The page claims it again and shows the reason.
        if (!(error instanceof SnaptripError)) this.log.error('claim failed', error);
        path = withQuery(path, 'intent', known.intent_id);
      }
    }
    await this.db
      .updateTable('oauth_states')
      .set({ user_id: userId, result_path: path })
      .where('state_hash', '=', known.state_hash)
      .execute();
    return { path, userId };
  }

  private async remember(tx: Tx, { sub, name, picture, email }: Identity): Promise<string> {
    const seen = {
      display_name: name.slice(0, 200),
      avatar_url: picture,
      email_hash: email && this.sessions.emailHash(email),
    };
    const { id } = await tx
      .insertInto('users')
      .values({
        id: this.runtime.id('user'),
        google_sub: sub,
        created_at: this.runtime.now(),
        ...seen,
      })
      .onConflict((c) => c.column('google_sub').doUpdateSet(seen))
      .returning('id')
      .executeTakeFirstOrThrow();
    return id;
  }

  /** Compared the way a browser reads it, which also drops tabs and line breaks. */
  private isOurs(path: string): boolean {
    try {
      return new URL(path, this.config.origin).origin === this.config.origin;
    } catch {
      return false;
    }
  }

  async sweep(): Promise<void> {
    await this.db
      .deleteFrom('oauth_states')
      .where('expires_at', '<=', this.runtime.now())
      .execute();
  }
}

function withQuery(path: string, name: string, value: string): string {
  const url = new URL(path, 'http://ours');
  url.searchParams.set(name, value);
  return url.pathname + url.search + url.hash;
}

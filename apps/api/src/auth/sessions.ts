import type { Session } from '@snaptrip/shared';
import type { Response } from 'express';
import type { Config } from '../config.js';
import { Keyed, randomToken, sha256 } from '../core/crypto.js';
import type { Db, Tx } from '../core/db.js';
import { DAY_MS, type Runtime } from '../core/runtime.js';
import { hostCookie, readCookie, type Cookie } from './cookies.js';

const LIFETIME_MS = 30 * DAY_MS;

/** Sign-ins. The database holds only a hash, so a copy of it cannot be used to sign in. */
export class Sessions {
  private readonly cookie: Cookie;
  private readonly keyed: Keyed;

  constructor(
    private readonly db: Db,
    private readonly runtime: Runtime,
    private readonly config: Config,
  ) {
    this.cookie = hostCookie('snaptrip_session', config.origin.startsWith('https:'));
    this.keyed = new Keyed(config.sessionSecret);
  }

  /** Same address, same hash; the address itself is not stored. */
  emailHash(email: string): string {
    return this.keyed.hash('operator', email.trim().toLowerCase());
  }

  async start(tx: Tx, userId: string): Promise<string> {
    const token = randomToken();
    await tx
      .insertInto('sessions')
      .values({
        token_hash: sha256(token),
        user_id: userId,
        created_at: this.runtime.now(),
        expires_at: this.runtime.after(LIFETIME_MS),
      })
      .execute();
    return token;
  }

  give(res: Response, token: string): void {
    res.cookie(this.cookie.name, this.keyed.sign('session', token), {
      ...this.cookie.options,
      maxAge: LIFETIME_MS,
    });
  }

  private token(cookies: string | undefined): string | null {
    return this.keyed.open('session', readCookie(cookies, this.cookie.name));
  }

  async read(cookies: string | undefined): Promise<Session | null> {
    const token = this.token(cookies);
    if (!token) return null;
    const user = await this.db
      .selectFrom('sessions')
      .innerJoin('users', 'users.id', 'sessions.user_id')
      .select(['users.id', 'display_name', 'avatar_url', 'email_hash'])
      .where('token_hash', '=', sha256(token))
      .where('expires_at', '>', this.runtime.now())
      .executeTakeFirst();
    if (!user) return null;
    return {
      userId: user.id,
      displayName: user.display_name,
      avatarUrl: user.avatar_url,
      isOperator: this.config.operatorEmails.some((e) => this.emailHash(e) === user.email_hash),
    };
  }

  async end(cookies: string | undefined, res: Response): Promise<void> {
    const token = this.token(cookies);
    if (token) {
      await this.db.deleteFrom('sessions').where('token_hash', '=', sha256(token)).execute();
    }
    res.clearCookie(this.cookie.name, this.cookie.options);
  }

  async sweep(): Promise<void> {
    await this.db.deleteFrom('sessions').where('expires_at', '<=', this.runtime.now()).execute();
  }
}

import { z } from 'zod';
import type { Config } from '../config.js';

export interface Identity {
  sub: string;
  name: string;
  picture: string | null;
  /** Null unless Google says that the address belongs to this person. */
  email: string | null;
}

/** The part of Google that sign-in needs. Tests replace it. */
export abstract class IdentityProvider {
  abstract readonly ready: boolean;
  abstract authorizeUrl(request: { state: string; challenge: string }): string;
  abstract identify(code: string, verifier: string): Promise<Identity>;
}

const ClaimsSchema = z.object({
  iss: z.enum(['https://accounts.google.com', 'accounts.google.com']),
  aud: z.string(),
  sub: z.string().min(1).max(255),
  exp: z.number(),
  name: z.string().optional(),
  given_name: z.string().optional(),
  picture: z.url().optional(),
  email: z.string().optional(),
  email_verified: z.boolean().optional(),
});

export class GoogleIdentity extends IdentityProvider {
  constructor(private readonly config: Config) {
    super();
  }

  get ready(): boolean {
    return Boolean(this.config.oauth.clientId && this.config.oauth.clientSecret);
  }

  authorizeUrl({ state, challenge }: { state: string; challenge: string }): string {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.search = new URLSearchParams({
      client_id: this.config.oauth.clientId,
      redirect_uri: this.config.oauth.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return url.toString();
  }

  async identify(code: string, verifier: string): Promise<Identity> {
    const { clientId, clientSecret, redirectUri } = this.config.oauth;
    const answer = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        code,
        code_verifier: verifier,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!answer.ok) throw new Error(`Google refused the code with ${answer.status}`);
    const { id_token: token } = z.object({ id_token: z.string() }).parse(await answer.json());
    // Received straight from Google over TLS, so OpenID Connect does not ask for the signature.
    const payload = Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8');
    const claims = ClaimsSchema.parse(JSON.parse(payload));
    if (claims.aud !== clientId || claims.exp * 1000 < Date.now()) {
      throw new Error('This identity is not for Snaptrip');
    }
    return {
      sub: claims.sub,
      name: claims.name ?? claims.given_name ?? 'Traveler',
      picture: claims.picture ?? null,
      email: claims.email_verified && claims.email ? claims.email : null,
    };
  }
}

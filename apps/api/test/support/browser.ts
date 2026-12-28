import type { SnaptripDataProvider } from '@snaptrip/shared';
import { createHttpProvider } from '../../../web/src/lib/data/http.js';

export const APP_ORIGIN = 'http://localhost:5173';

/** One browser: keeps its cookies and sends the headers a browser would. */
export class TestBrowser {
  readonly cookies = new Map<string, string>();
  readonly provider: SnaptripDataProvider;

  constructor(readonly baseUrl: string) {
    this.provider = createHttpProvider({ baseUrl, fetch: this.fetch });
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    if (!headers.has('origin') && init?.method && init.method !== 'GET') {
      headers.set('origin', APP_ORIGIN);
    }
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) headers.set('cookie', cookie);
    const answer = await fetch(input, { ...init, headers, redirect: 'manual' });
    for (const line of answer.headers.getSetCookie()) {
      const [pair = '', ...attributes] = line.split(';');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at);
      if (attributes.some((a) => /expires=Thu, 01 Jan 1970/i.test(a))) this.cookies.delete(name);
      else this.cookies.set(name, pair.slice(at + 1));
    }
    return answer;
  };

  get(path: string, init?: RequestInit): Promise<Response> {
    return this.fetch(this.baseUrl + path, init);
  }

  post(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return this.fetch(this.baseUrl + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  }

  /** Comes back from Google as this person and returns the page the API leads to. */
  async comeBack(redirectUrl: string, userName: string): Promise<string> {
    const state = new URL(redirectUrl).searchParams.get('state')!;
    const query = new URLSearchParams({ state, code: `code-of-${userName}` });
    const answer = await this.get(`/api/auth/google/callback?${query}`);
    return answer.headers.get('location')!;
  }

  async signIn(userName = 'ana', intentId: string | null = null, returnTo = '/trips') {
    const { redirectUrl } = await this.provider.session.signIn({ returnTo, intentId });
    return this.comeBack(redirectUrl, userName);
  }
}

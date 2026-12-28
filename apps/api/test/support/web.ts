import { Web } from '../../src/core/web.js';

export interface WebCall {
  url: string;
  headers: Headers;
  /** The JSON that was sent. */
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- read by tests only
}
type Reply = unknown;

/** The outside world. Nothing answers until a test says what does. */
export class FakeWeb extends Web {
  calls: WebCall[] = [];
  private services: [part: string, reply: (call: WebCall) => Reply][] = [];

  /** Answers every address that contains `part`. The reply is JSON, or a whole `Response`. */
  on(part: string, reply: (call: WebCall) => Reply): void {
    this.services.unshift([part, reply]);
  }

  reset(): void {
    this.calls = [];
    this.services = [];
  }

  to(part: string): WebCall[] {
    return this.calls.filter((call) => call.url.includes(part));
  }

  override async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    const call: WebCall = { url, headers: new Headers(init.headers), body };
    this.calls.push(call);
    const service = this.services.find(([part]) => url.includes(part));
    if (!service) throw new TypeError(`Nothing answers at ${new URL(url).host}`);
    const reply = await service[1](call);
    return reply instanceof Response ? reply : Response.json(reply);
  }
}

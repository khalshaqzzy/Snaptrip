/** The way to services outside. Tests replace it, so they never reach a real one. */
export class Web {
  fetch(url: string, init?: RequestInit): Promise<Response> {
    return fetch(url, init);
  }
}

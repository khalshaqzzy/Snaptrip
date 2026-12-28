import type { CookieOptions } from 'express';

/** The first cookie with this name. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

export interface Cookie {
  name: string;
  options: CookieOptions;
}

/** Over HTTPS the browser itself guarantees that only this host can set a `__Host-` cookie. */
export function hostCookie(name: string, secure: boolean): Cookie {
  return {
    name: secure ? `__Host-${name}` : name,
    options: { httpOnly: true, sameSite: 'lax', secure, path: '/' },
  };
}

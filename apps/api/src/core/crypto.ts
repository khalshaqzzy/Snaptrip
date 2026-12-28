import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const sha256 = (value: string | Uint8Array): string =>
  createHash('sha256').update(value).digest('hex');

export const randomToken = (): string => randomBytes(32).toString('base64url');

/** Hashes and signatures under the server's secret, with a purpose so they cannot be swapped. */
export class Keyed {
  constructor(private readonly secret: string) {}

  hash(purpose: string, value: string): string {
    return createHmac('sha256', this.secret).update(`${purpose}\n${value}`).digest('base64url');
  }

  sign(purpose: string, value: string): string {
    return `${value}.${this.hash(purpose, value)}`;
  }

  /** The signed value, or null when it was not signed here. */
  open(purpose: string, signed: string | undefined): string | null {
    const dot = signed?.lastIndexOf('.') ?? -1;
    if (!signed || dot < 1) return null;
    const value = signed.slice(0, dot);
    const given = Buffer.from(signed.slice(dot + 1));
    const expected = Buffer.from(this.hash(purpose, value));
    return given.length === expected.length && timingSafeEqual(given, expected) ? value : null;
  }
}

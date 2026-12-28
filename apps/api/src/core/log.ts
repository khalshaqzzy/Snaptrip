import type { ApiError } from '@snaptrip/shared';

type Fields = Record<string, string | number | boolean | null | undefined>;

/**
 * One line of JSON per event. Fields are ids, codes, counts and timings; never text of travelers,
 * models or providers, and never request bodies or headers.
 */
export class Log {
  constructor(private readonly write: (line: string) => void = (line) => console.log(line)) {}

  info(event: string, fields: Fields = {}): void {
    this.line('info', event, fields);
  }

  warn(event: string, fields: Fields = {}): void {
    this.line('warn', event, fields);
  }

  /** The message of an unexpected error stays out: drivers and providers put data into it. */
  error(event: string, error: unknown, fields: Fields = {}): void {
    this.line('error', event, { ...fields, ...describeError(error) });
  }

  private line(level: string, event: string, fields: Fields): void {
    this.write(JSON.stringify({ at: new Date().toISOString(), level, event, ...fields }));
  }
}

function describeError(error: unknown): Fields {
  if (!(error instanceof Error)) return { kind: typeof error };
  const { code, status } = error as { code?: unknown; status?: unknown };
  const frames = (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line));
  return {
    kind: error.name,
    code: typeof code === 'string' || typeof code === 'number' ? code : undefined,
    status: typeof status === 'number' ? status : undefined,
    at_code: frames
      .slice(0, 4)
      .map((frame) => frame.trim())
      .join(' < '),
  };
}

export const problem = (code: ApiError['code'], message: string): ApiError => ({ code, message });

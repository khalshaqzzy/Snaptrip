import type { Endpoint } from '@snaptrip/shared';
import busboy from 'busboy';
import type { Request } from 'express';
import { SnaptripError } from '@snaptrip/shared';
import { z } from 'zod';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** PostgreSQL cannot store this character in text, and nobody types it. */
export const withoutNul = (_key: string, value: unknown): unknown =>
  typeof value === 'string' ? value.replaceAll('\0', '') : value;

const object = (schema: unknown): z.ZodObject | null =>
  schema instanceof z.ZodObject ? schema : null;

/**
 * Query of a GET or DELETE. A missing field that may be null is null, and the fields of a nested
 * object, such as the filters of the feed, stand next to the others.
 */
function fromQuery(schema: z.ZodObject, query: Record<string, unknown>): Record<string, unknown> {
  const rest = Object.fromEntries(Object.entries(query).map(([k, v]) => [k, withoutNul(k, v)]));
  const input: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema.shape)) {
    const nested = object(field);
    if (nested) {
      input[key] = Object.fromEntries(
        Object.keys(nested.shape)
          .filter((name) => name in rest)
          .map((name) => [name, rest[name]]),
      );
      for (const name of Object.keys(nested.shape)) delete rest[name];
    } else if (key in rest) {
      input[key] = rest[key];
      delete rest[key];
    } else if ((field as z.ZodType).safeParse(null).success) input[key] = null;
  }
  return { ...input, ...rest };
}

/** Puts path, query, body and file back together as the input the registry describes. */
export async function readInput(endpoint: Endpoint, req: Request): Promise<unknown> {
  const schema = object(endpoint.input)!;
  const path = req.params as Record<string, string>;
  if (endpoint.method !== 'POST') {
    const mask = Object.fromEntries(Object.keys(path).map((name) => [name, true] as const));
    const query = fromQuery(schema.omit(mask as object), req.query);
    return { ...query, ...path };
  }
  if ('bytes' in schema.shape) return { ...(await readFile(req)), ...path };
  const body: unknown = req.body ?? {};
  if (typeof body !== 'object' || Array.isArray(body)) return null;
  return { ...body, ...path };
}

function readFile(req: Request): Promise<{ fileName: string; bytes: Uint8Array }> {
  return new Promise((resolve, reject) => {
    const refuse = (message: string) => {
      req.unpipe();
      req.resume();
      reject(new SnaptripError('VALIDATION', message));
    };
    const unreadable = () => refuse('The file did not arrive whole. Try again');
    let form: busboy.Busboy;
    try {
      form = busboy({
        headers: req.headers,
        defParamCharset: 'utf8',
        // One more than allowed, because the limit is reported when it is reached.
        limits: { files: 1, fileSize: MAX_FILE_BYTES + 1, fields: 2, fieldSize: 1_000, parts: 3 },
      });
    } catch {
      return unreadable();
    }
    let fileName: string | null = null;
    let bytes: Buffer | null = null;
    form.on('field', (name, value) => {
      if (name === 'fileName') fileName = value.replaceAll('\0', '');
    });
    form.on('file', (_name, stream, info) => {
      fileName ??= info.filename || null;
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('limit', () => refuse('This file is larger than 10 MB'));
      stream.on('error', unreadable);
      stream.on('end', () => (bytes = Buffer.concat(chunks)));
    });
    form.on('error', unreadable);
    form.on('close', () => {
      if (!bytes) return unreadable();
      // A plain Uint8Array of its own, as the contract has it.
      resolve({
        fileName: (fileName ?? 'file').slice(0, 255) || 'file',
        bytes: new Uint8Array(bytes),
      });
    });
    req.on('aborted', unreadable);
    req.pipe(form);
  });
}

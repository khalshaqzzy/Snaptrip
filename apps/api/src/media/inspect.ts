import type { Proof } from '@snaptrip/shared';
import sharp from 'sharp';
import { Lane } from '../core/memo.js';
import { Worker } from 'node:worker_threads';

export type FileType = 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
type Failure = NonNullable<Proof['failure']>;

export const MAX_PAGES = 20;
const PDF_MS = 5_000;
/** A small PDF can unpack into a lot of memory, so there is only ever one open. */
const oneAtATime = new Lane(1);
/** More than any phone takes, and little enough to decode without running out of memory. */
export const MAX_PIXELS = 80_000_000;

const starts = (bytes: Uint8Array, ...head: number[]) => head.every((b, i) => bytes[i] === b);
const ascii = (bytes: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...bytes.subarray(from, to));

/** What a file is, from its first bytes. Its name and what the browser says prove nothing. */
export function typeOf(bytes: Uint8Array): FileType | null {
  if (ascii(bytes, 0, 5) === '%PDF-') return 'application/pdf';
  if (starts(bytes, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (starts(bytes, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Why a booking file cannot be read, or null when it can. */
export async function problemOf(bytes: Uint8Array, type: FileType): Promise<Failure | null> {
  if (type !== 'application/pdf') {
    try {
      await sharp(bytes, { limitInputPixels: MAX_PIXELS }).stats();
      return null;
    } catch {
      return 'UNREADABLE';
    }
  }
  const read = await oneAtATime.run(() => readPdf(bytes));
  if ('problem' in read) return read.problem;
  return read.pages > MAX_PAGES ? 'TOO_MANY_PAGES' : null;
}

/** The compiled server runs JavaScript, the tests run the source. */
const WORKER = new URL(
  import.meta.url.endsWith('.ts') ? './pdf-worker.ts' : './pdf-worker.js',
  import.meta.url,
);

function readPdf(bytes: Uint8Array): Promise<{ pages: number } | { problem: Failure }> {
  return new Promise((resolve) => {
    const worker = new Worker(WORKER, {
      workerData: bytes,
      resourceLimits: { maxOldGenerationSizeMb: 256 },
      // No keys for a thread that opens files of strangers, and no output of its library.
      env: {},
      stdout: true,
      stderr: true,
    });
    const done = (result: { pages: number } | { problem: Failure }) => {
      clearTimeout(timer);
      resolve(result);
      void worker.terminate();
    };
    const timer = setTimeout(() => done({ problem: 'UNREADABLE' }), PDF_MS);
    worker.once('message', done);
    worker.once('error', () => done({ problem: 'UNREADABLE' }));
    worker.once('exit', () => done({ problem: 'UNREADABLE' }));
  });
}

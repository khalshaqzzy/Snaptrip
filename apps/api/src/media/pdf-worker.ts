import { parentPort, workerData } from 'node:worker_threads';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

/** Runs apart from the server: a file made to keep a parser busy only keeps this thread busy. */
try {
  const task = getDocument({
    data: new Uint8Array(workerData as Uint8Array),
    useSystemFonts: false,
    verbosity: 0,
  });
  const { numPages } = await task.promise;
  parentPort!.postMessage({ pages: numPages });
} catch (error) {
  const locked = error instanceof Error && error.name === 'PasswordException';
  parentPort!.postMessage({ problem: locked ? 'ENCRYPTED' : 'UNREADABLE' });
}

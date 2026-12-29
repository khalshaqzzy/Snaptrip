import type { Proof } from '@snaptrip/shared';
import { useQuery } from '@tanstack/react-query';
import { data, queryClient } from '../../lib/data/client.js';

export const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PAGES = 20;

const key = (tripId: string) => ['proofs', tripId];

/** Booking files of this trip that were not thrown away, newest first. */
export function useProofs(tripId: string) {
  return useQuery({
    queryKey: key(tripId),
    queryFn: () => data().proofs.list({ tripId }),
    refetchInterval: ({ state }) => (state.data?.some(isBeingRead) ? 2000 : false),
    select: (all) => all.filter((p) => p.status !== 'discarded').reverse(),
  });
}
const READING: readonly Proof['status'][] = ['uploaded', 'validating', 'extracting'];
/** It was closed while a file was read, or another tab added one. */
export const isBeingRead = (proof: Proof) => READING.includes(proof.status);

export function keepProof(proof: Proof): void {
  queryClient.setQueryData<Proof[]>(key(proof.tripId), (old) =>
    old?.some((p) => p.id === proof.id)
      ? old.map((p) => (p.id === proof.id ? proof : p))
      : [...(old ?? []), proof],
  );
}
export const reloadProofs = (tripId: string) =>
  queryClient.invalidateQueries({ queryKey: key(tripId) });
export const proofFileQuery = (proofId: string) => ({
  queryKey: ['proof-file', proofId],
  queryFn: () => data().proofs.file({ proofId }),
  staleTime: Infinity,
});

export const PROOF_FAILURE: Record<NonNullable<Proof['failure']>, string> = {
  ENCRYPTED: 'This PDF has a password. Save a copy without it and add that one',
  UNREADABLE: 'The details could not be read from this file',
  TOO_LARGE: 'Larger than 10 MB',
  TOO_MANY_PAGES: `More than ${MAX_PAGES} pages`,
  UNSUPPORTED: 'Not a PDF, PNG, JPEG or WebP file',
};

/** PDF.js is large, so it is loaded with the first PDF. */
export async function openPdf(bytes: Uint8Array) {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  // PDF.js takes the buffer over, and the file is still needed afterwards.
  return pdfjs.getDocument({ data: bytes.slice() }).promise;
}

function kindOf(bytes: Uint8Array): 'pdf' | 'image' | null {
  const head = String.fromCharCode(...bytes.slice(0, 12));
  if (head.startsWith('%PDF-')) return 'pdf';
  const image =
    head.startsWith('\x89PNG\r\n') ||
    head.startsWith('\xff\xd8\xff') ||
    (head.startsWith('RIFF') && head.slice(8) === 'WEBP');
  return image ? 'image' : null;
}

/** What makes a file unusable, found on the device before anything is sent. */
export async function checkFile(
  file: File,
): Promise<{ bytes: Uint8Array<ArrayBuffer> } | { problem: NonNullable<Proof['failure']> }> {
  if (file.size > MAX_BYTES) return { problem: 'TOO_LARGE' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = kindOf(bytes);
  if (!kind) return { problem: 'UNSUPPORTED' };
  if (kind === 'pdf') {
    try {
      const pdf = await openPdf(bytes);
      const pages = pdf.numPages;
      void pdf.loadingTask.destroy();
      if (pages > MAX_PAGES) return { problem: 'TOO_MANY_PAGES' };
    } catch (error) {
      // Anything else that is wrong with the PDF is left for the server to explain.
      if ((error as Error).name === 'PasswordException') return { problem: 'ENCRYPTED' };
    }
  }
  return { bytes };
}

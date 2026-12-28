import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { cx } from '../../ui/cx.js';
import { LoadFailed, Skeleton } from '../../ui/feedback.js';
import { openPdf, proofFileQuery } from './files.js';

type Pdf = Awaited<ReturnType<typeof openPdf>>;

/** The traveler's own file, page by page, next to what was read from it. */
export function ProofPages({
  proofId,
  name,
  page,
  className,
}: {
  proofId: string;
  name: string;
  /** Page to show, counted from 1. `at` changes on every request, so the same page can be asked twice. */
  page: { number: number; at: number };
  className?: string;
}) {
  const file = useQuery(proofFileQuery(proofId));
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = box.current?.querySelector<HTMLElement>(`[data-page="${page.number}"]`);
    if (target && page.at) box.current!.scrollTo({ top: target.offsetTop - 8, behavior: 'smooth' });
  }, [page]);
  return (
    <div
      ref={box}
      tabIndex={0}
      role="region"
      aria-label={`File ${name}`}
      className={cx(
        'relative overflow-y-auto overscroll-contain rounded-lg bg-well p-2',
        className,
      )}
    >
      {file.isPending ? (
        <Skeleton className="aspect-[1/1.3] rounded-sm" />
      ) : file.isError ? (
        <LoadFailed what="The file" onRetry={() => void file.refetch()} />
      ) : file.data.mimeType === 'application/pdf' ? (
        <PdfPages bytes={file.data.bytes} />
      ) : (
        <Picture bytes={file.data.bytes} type={file.data.mimeType} name={name} />
      )}
    </div>
  );
}

function Picture({ bytes, type, name }: { bytes: Uint8Array; type: string; name: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [bytes, type]);
  return (
    <img data-page={1} src={url} alt={`Your file ${name}`} className="w-full rounded-sm bg-paper" />
  );
}

function PdfPages({ bytes }: { bytes: Uint8Array }) {
  const [pdf, setPdf] = useState<Pdf | 'failed' | null>(null);
  useEffect(() => {
    let gone = false;
    let opened: Pdf | null = null;
    openPdf(bytes).then(
      (doc) => {
        opened = doc;
        if (gone) void doc.loadingTask.destroy();
        else setPdf(doc);
      },
      () => !gone && setPdf('failed'),
    );
    return () => {
      gone = true;
      void opened?.loadingTask.destroy();
    };
  }, [bytes]);
  if (pdf === 'failed') {
    return (
      <p data-unshown className="p-6 text-center text-sm text-slate">
        This file cannot be shown here.
      </p>
    );
  }
  if (!pdf) return <Skeleton className="aspect-[1/1.3] rounded-sm" />;
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: pdf.numPages }, (_, i) => (
        <PdfPage key={i} pdf={pdf} number={i + 1} />
      ))}
    </div>
  );
}

function PdfPage({ pdf, number }: { pdf: Pdf; number: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [text, setText] = useState('');
  // Zero while the file is behind another tab, where a page cannot be drawn.
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)));
    watch.observe(canvas.current!.parentElement!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (!width) return;
    let task: { cancel: () => void } | null = null;
    let gone = false;
    void (async () => {
      const page = await pdf.getPage(number);
      const target = canvas.current;
      if (gone || !target) return;
      const plain = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: (width / plain.width) * Math.min(2, devicePixelRatio || 1),
      });
      target.style.aspectRatio = `${plain.width} / ${plain.height}`;
      target.width = viewport.width;
      target.height = viewport.height;
      const render = page.render({ canvas: target, viewport });
      task = render;
      await render.promise.catch(() => undefined);
      const content = await page.getTextContent();
      if (!gone) setText(content.items.map((i) => ('str' in i ? i.str : '')).join(' '));
    })();
    return () => {
      gone = true;
      task?.cancel();
    };
  }, [pdf, number, width]);
  return (
    <div data-page={number} className="relative">
      <canvas
        ref={canvas}
        aria-hidden
        className="block aspect-[1/1.41] w-full rounded-sm bg-paper shadow-card"
      />
      <p className="sr-only">
        Page {number}. {text}
      </p>
      {pdf.numPages > 1 && (
        <span
          aria-hidden
          className="absolute right-1.5 bottom-1.5 rounded-full bg-ink/75 px-1.5 text-2xs font-medium text-white"
        >
          {number} of {pdf.numPages}
        </span>
      )}
    </div>
  );
}

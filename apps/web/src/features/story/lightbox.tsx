import { CaretLeftIcon, CaretRightIcon, XIcon } from '@phosphor-icons/react';
import { Dialog } from 'radix-ui';
import { useRef, useState } from 'react';
import { mediaUrl } from '../../lib/data/media.js';
import { useClosedByBack } from '../../ui/back.js';
import { IconButton } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import type { GalleryPhoto } from './parts.js';

/** One photo at a time on ink. Arrow keys, a swipe or the buttons move between photos. */
export function Lightbox({
  photos,
  index,
  onIndex,
}: {
  photos: readonly GalleryPhoto[];
  index: number | null;
  onIndex: (index: number | null) => void;
}) {
  // Keeps the last photo in place while the viewer closes.
  const [last, setLast] = useState(0);
  // A panorama on a tall screen is shown large and slides sideways.
  const [panorama, setPanorama] = useState(false);
  if (index !== null && index !== last) {
    setLast(index);
    setPanorama(false);
  }
  useClosedByBack(index !== null, () => onIndex(null));
  const opener = useRef<HTMLElement | null>(null);
  const from = useRef<number | null>(null);
  const at = index ?? last;
  const photo = photos[at];
  const many = photos.length > 1;
  const go = (delta: number) => many && onIndex((at + delta + photos.length) % photos.length);
  if (!photo) return null;
  return (
    <Dialog.Root open={index !== null} onOpenChange={(open) => !open && onIndex(null)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 animate-fade bg-ink" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => (opener.current = document.activeElement as HTMLElement | null)}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
          }}
          className="fixed inset-0 z-50 flex animate-fade flex-col text-white [--color-focus:white] focus:outline-none"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') go(1);
            if (e.key === 'ArrowLeft') go(-1);
          }}
        >
          <header className="flex h-13 shrink-0 items-center gap-3 px-4 md:h-15 md:px-6">
            <Dialog.Title className="min-w-0 flex-1 truncate font-semibold">
              {photo.stop ?? 'The whole trip'}
            </Dialog.Title>
            {many && (
              <span className="text-sm text-white/75" aria-live="polite">
                {at + 1} of {photos.length}
              </span>
            )}
            <Dialog.Close asChild>
              <IconButton label="Close" className="-mr-2 hover:bg-white/14! active:bg-white/20!">
                <XIcon weight="bold" />
              </IconButton>
            </Dialog.Close>
          </header>
          <div
            className={cx(
              'relative min-h-0 flex-1 select-none md:px-18',
              panorama ? 'scroll-none flex items-center overflow-x-auto' : 'touch-pan-y',
            )}
            onPointerDown={(e) => (from.current = e.pointerType === 'mouse' ? null : e.clientX)}
            onPointerUp={(e) => {
              const moved = from.current === null ? 0 : e.clientX - from.current;
              from.current = null;
              if (!panorama && Math.abs(moved) > 48) go(moved < 0 ? 1 : -1);
            }}
          >
            <img
              key={photo.url}
              src={mediaUrl(photo.url)}
              alt={photo.caption}
              draggable={false}
              onLoad={({ currentTarget: img }) => {
                const wide = img.naturalWidth / img.naturalHeight > 1.9;
                if (!wide || innerWidth > innerHeight) return;
                setPanorama(true);
                const pane = img.parentElement!;
                requestAnimationFrame(() => {
                  pane.scrollLeft = (pane.scrollWidth - pane.clientWidth) / 2;
                });
              }}
              className={cx(
                'animate-fade',
                panorama ? 'h-3/5 w-auto max-w-none' : 'size-full object-contain',
              )}
            />
            {many && (
              <div className="pointer-events-none absolute inset-x-4 top-1/2 flex -translate-y-1/2 justify-between max-md:hidden [&>*]:pointer-events-auto">
                <IconButton label="Previous photo" tone="photo" onClick={() => go(-1)}>
                  <CaretLeftIcon weight="bold" />
                </IconButton>
                <IconButton label="Next photo" tone="photo" onClick={() => go(1)}>
                  <CaretRightIcon weight="bold" />
                </IconButton>
              </div>
            )}
          </div>
          <footer className="flex shrink-0 items-end justify-between gap-4 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-6 md:pb-5">
            <div className="min-w-0">
              <p>{photo.caption}</p>
              <p className="mt-0.5 text-sm text-white/75">
                {photo.aiIllustration ? 'AI illustration' : photo.credit}
              </p>
            </div>
            {many && (
              <div className="flex shrink-0 gap-1.5 md:hidden">
                <IconButton label="Previous photo" tone="photo" onClick={() => go(-1)}>
                  <CaretLeftIcon weight="bold" />
                </IconButton>
                <IconButton label="Next photo" tone="photo" onClick={() => go(1)}>
                  <CaretRightIcon weight="bold" />
                </IconButton>
              </div>
            )}
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

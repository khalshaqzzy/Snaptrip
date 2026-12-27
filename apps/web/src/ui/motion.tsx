import { useEffect, useState, type ReactNode } from 'react';
import { cx } from './cx.js';

/**
 * Opens and closes to the height of what is inside. The content leaves the page once it is closed,
 * so nothing hidden can take the focus.
 */
export function Reveal({
  open,
  appear = false,
  children,
  className,
}: {
  open: boolean;
  /** Opens when it first comes on screen, instead of being there at once. */
  appear?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  // Opens a frame later, from closed, unless it was open from the start.
  const [wide, setWide] = useState(open && !appear);
  useEffect(() => {
    if (!open) return setWide(false);
    const frame = requestAnimationFrame(() => setWide(true));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  // Clipped while it moves, so focus rings and shadows inside are whole again after that.
  const [still, setStill] = useState(wide);
  useEffect(() => {
    if (!wide) return setStill(false);
    const timer = setTimeout(() => setStill(true), 300);
    return () => clearTimeout(timer);
  }, [wide]);
  useEffect(() => {
    if (open || !mounted) return;
    const timer = setTimeout(() => setMounted(false), 320);
    return () => clearTimeout(timer);
  }, [open, mounted]);
  if (!mounted) return null;
  return (
    <div
      inert={!open}
      className={cx(
        'grid transition-[grid-template-rows,opacity] duration-280 ease-settle',
        wide && open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0',
        className,
      )}
    >
      <div className={cx('min-h-0 min-w-0', !(still && open) && 'overflow-hidden')}>{children}</div>
    </div>
  );
}

/** Text that is replaced in place: the new words come up as the old ones are gone. */
export function Swap({ children, className }: { children: string; className?: string }) {
  return (
    <span key={children} className={cx('inline-block max-w-full animate-swap', className)}>
      {children}
    </span>
  );
}

const TICK_MS = 28;
/** However much arrives at once, it is all on screen within this time. */
const CATCH_UP_MS = 600;

/**
 * An answer while it is being written. Whole words fade in, at a pace that does not depend on how
 * the network happened to cut the text. What was there before this appeared is shown at once.
 */
export function Stream({ text, className }: { text: string; className?: string }) {
  const words = text.trimStart().match(/\S+\s*/g) ?? [];
  const [start] = useState(words.length);
  const [shown, setShown] = useState(words.length);
  const total = words.length;
  useEffect(() => {
    if (shown >= total) return;
    const step = Math.max(1, Math.ceil((total - shown) / (CATCH_UP_MS / TICK_MS)));
    const timer = setTimeout(() => setShown((n) => Math.min(total, n + step)), TICK_MS);
    return () => clearTimeout(timer);
  }, [shown, total]);
  return (
    <p className={cx('whitespace-pre-line', className)}>
      {words.slice(0, start).join('')}
      {words.slice(start, shown).map((word, i) => (
        <span key={i} className="animate-fade">
          {word}
        </span>
      ))}
    </p>
  );
}

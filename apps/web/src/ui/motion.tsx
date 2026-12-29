import { textParts } from '@snaptrip/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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

/**
 * Lets a box whose content is still arriving grow to its new height, instead of jumping there and
 * pushing the page along.
 */
export function useGrowth(on: boolean): (box: HTMLElement | null) => (() => void) | undefined {
  const active = useRef(on);
  active.current = on;
  return useCallback((box: HTMLElement | null) => {
    if (!box) return;
    let height = box.offsetHeight;
    let growing: Animation | null = null;
    const measure = () => {
      const from = growing ? box.offsetHeight : height;
      growing?.cancel();
      growing = null;
      height = box.offsetHeight;
      if (!active.current || Math.abs(height - from) < 6) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      growing = box.animate(
        [
          { height: `${from}px`, overflow: 'clip' },
          { height: `${height}px`, overflow: 'clip' },
        ],
        { duration: 280, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
      growing.onfinish = () => (growing = null);
    };
    // Its children, because the box itself changes on every frame of the way.
    const sizes = new ResizeObserver(measure);
    const follow = () => {
      sizes.disconnect();
      for (const child of box.children) sizes.observe(child);
    };
    follow();
    const list = new MutationObserver(follow);
    list.observe(box, { childList: true });
    return () => {
      sizes.disconnect();
      list.disconnect();
    };
  }, []);
}

/**
 * Keeps something that is opening clear of what covers the foot of the screen, in step with it, so
 * it grows and moves as one.
 */
export function followInto(id: string): void {
  const began = performance.now();
  const step = (now: number) => {
    const box = document.getElementById(id);
    if (!box) return;
    const { top, bottom } = box.getBoundingClientRect();
    const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(box);
    const under = bottom + parseFloat(scrollMarginBottom) - innerHeight;
    const by = Math.min(under, top - parseFloat(scrollMarginTop));
    if (by > 0) scrollBy({ top: by, behavior: 'instant' });
    if (now - began < 360) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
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

/** Removes an unclosed trailing `**` delimiter while text is still streaming. */
function cleanBold(text: string): string {
  if ((text.match(/\*\*/g)?.length ?? 0) % 2 === 1) {
    const idx = text.lastIndexOf('**');
    return text.slice(0, idx) + text.slice(idx + 2);
  }
  return text;
}

interface StreamWord {
  /** Words, or what stands behind a mark such as [[s4|Tirta Empul]]. */
  word: string;
  mark?: { id: string; label: string };
  bold: boolean;
  index: number;
}

interface StreamBlock {
  kind: 'p' | 'ul' | 'ol';
  /** The lines of a list, or the one text of a paragraph. */
  lines: StreamWord[][];
}

const ITEM = /^\s*(?:([-•])|\d+[.)])\s+/;

/** Splits an answer into paragraphs and lists, and those into words that can fade in one by one. */
export function parseStream(text: string): { blocks: StreamBlock[]; total: number } {
  let index = 0;
  const wordsOf = (line: string) => {
    const words: StreamWord[] = [];
    for (const part of line.split(/(\*\*[^*\n]+\*\*)/g)) {
      const bold = part.startsWith('**') && part.endsWith('**') && part.length > 4;
      for (const piece of textParts(bold ? part.slice(2, -2) : part)) {
        if ('id' in piece) {
          words.push({ word: piece.label, mark: piece, bold, index: index++ });
          continue;
        }
        // Spaces belong to the word before them, or to the mark that they follow.
        for (const word of piece.text.match(/\s*\S+\s*|\s+/g) ?? []) {
          words.push({ word, bold, index: index++ });
        }
      }
    }
    return words;
  };
  const blocks: StreamBlock[] = [];
  // A mark that has come only halfway waits for its end.
  const whole = text
    .trim()
    .replace(/\[\[?[^\]\n]*\]?$/, (cut) => (cut.startsWith('[[') ? '' : cut))
    // Stars inside a mark would cut it in two, and a link stands out by itself.
    .replace(/\[\[[^\]\n]*\]\]/g, (found) => found.replaceAll('*', ''))
    // “at 10:45” stays on one line.
    .replace(/(?<=\b(?:at|by|to|until|from|jam|pukul)) (?=\d{1,2}[:.]\d{2}\b)/gi, '\u00a0');
  for (const chunk of cleanBold(whole).split(/\n{2,}/)) {
    const groups: { kind: StreamBlock['kind']; lines: string[] }[] = [];
    for (const line of chunk.split('\n')) {
      const item = ITEM.exec(line);
      const kind = item ? (item[1] ? 'ul' : 'ol') : 'p';
      const said = item ? line.slice(item[0].length) : line;
      const group = groups.at(-1);
      if (group?.kind !== kind) groups.push({ kind, lines: [said] });
      else if (kind === 'p') group.lines[0] += `\n${said}`;
      else group.lines.push(said);
    }
    blocks.push(...groups.map(({ kind, lines }) => ({ kind, lines: lines.map(wordsOf) })));
  }
  return { blocks: blocks.filter((b) => b.lines.some((l) => l.length)), total: index };
}

/**
 * An answer while it is being written. Whole words fade in, at a pace that does not depend on how
 * the network happened to cut the text. An answer from before is shown at once.
 */
export function Stream({
  text,
  live,
  wait = 0,
  onShown,
  mark = ({ label }) => label,
  className,
}: {
  text: string;
  /** It is being given now, so it starts with the first word. */
  live: boolean;
  /** Time for what stood in its place to go, in milliseconds. */
  wait?: number;
  /** Every word that came so far can be read. */
  onShown?: () => void;
  /** What stands for a mark in the text. */
  mark?: (mark: { id: string; label: string }) => ReactNode;
  className?: string;
}) {
  const { blocks, total } = useMemo(() => parseStream(text), [text]);
  const [start] = useState(
    live && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : total,
  );
  const [shown, setShown] = useState(start);
  const told = useRef(onShown);
  told.current = onShown;
  useEffect(() => {
    if (shown >= total) return told.current?.();
    const step = Math.max(1, Math.ceil((total - shown) / (CATCH_UP_MS / TICK_MS)));
    const timer = setTimeout(
      () => setShown((n) => Math.min(total, n + step)),
      shown === 0 ? Math.max(TICK_MS, wait) : TICK_MS,
    );
    return () => clearTimeout(timer);
  }, [shown, total, wait]);
  if (!shown) return null;
  return (
    <div className={cx('space-y-2 text-ink/88', className ?? 'leading-[1.45]')}>
      {blocks.map(({ kind, lines }, b) => {
        const said = lines.map((line) => line.filter((w) => w.index < shown));
        if (!said.some((line) => line.length)) return null;
        const words = (line: StreamWord[]) =>
          line.map((w) => (
            <span
              key={w.index}
              className={cx(w.index >= start && 'animate-fade', w.bold && 'font-semibold text-ink')}
            >
              {w.mark ? mark(w.mark) : w.word}
            </span>
          ));
        if (kind === 'p') {
          return (
            <p key={b} className="whitespace-pre-line">
              {words(said[0]!)}
            </p>
          );
        }
        const List = kind;
        return (
          <List
            key={b}
            className={cx(
              'space-y-1 pl-4.5 marker:text-slate',
              kind === 'ul' ? 'list-disc' : 'list-decimal',
            )}
          >
            {said.map((line, l) => line.length > 0 && <li key={l}>{words(line)}</li>)}
          </List>
        );
      })}
    </div>
  );
}

/**
 * Words on a photo that leads to another page. They stay out of the photo's way: gone before it
 * moves, and there again once it has landed.
 */
export const leaving = (name: string) => ({
  viewTransitionName: name,
  viewTransitionClass: 'cover-words',
});

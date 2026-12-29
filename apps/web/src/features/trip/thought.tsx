import { CaretDownIcon, SparkleIcon } from '@phosphor-icons/react';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { plural } from '../../lib/format.js';
import { cx } from '../../ui/cx.js';
import { Reveal, Swap } from '../../ui/motion.js';
import {
  latestThoughtHeading,
  parseThoughts,
  type ThoughtBlock,
  type ThoughtSection,
  type Turn,
} from './turns.js';

/** Strips trailing unclosed markdown delimiters (`**` and `` ` ``) that arrive mid-stream. */
function cleanTrailingDelimiters(text: string): string {
  let out = text;
  if ((out.match(/\*\*/g)?.length ?? 0) % 2 === 1) {
    const idx = out.lastIndexOf('**');
    out = out.slice(0, idx) + out.slice(idx + 2);
  }
  if ((out.match(/`/g)?.length ?? 0) % 2 === 1) {
    const idx = out.lastIndexOf('`');
    out = out.slice(0, idx) + out.slice(idx + 1);
  }
  return out;
}

const INLINE_TOKEN = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*(?!\s)[^*\n]+?(?<!\s)\*)/g;

/** Renders inline `**bold**`, `` `code` ``, and `*italic*` cleanly without raw Markdown markers. */
function InlineText({ text }: { text: string }): ReactNode {
  const clean = cleanTrailingDelimiters(text);
  const segments = clean.split(INLINE_TOKEN);
  return segments.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-medium text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <span key={i} className="rounded-xs bg-well px-1 py-px font-medium text-ink">
          {part.slice(1, -1)}
        </span>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={i} className="italic [font-synthesis-style:auto]">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function edgeMask(top: boolean, bottom: boolean): string | undefined {
  if (top && bottom) {
    return 'linear-gradient(to bottom, transparent, black 14px, black calc(100% - 14px), transparent)';
  }
  if (top) return 'linear-gradient(to bottom, transparent, black 14px, black 100%)';
  if (bottom) return 'linear-gradient(to bottom, black 0%, black calc(100% - 14px), transparent)';
  return undefined;
}

/**
 * Koper's streamed reasoning summary.
 *
 * Uses a single persistent tree so transitioning from live streaming to collapsed keeps focus
 * intact and animates cleanly via `<Reveal>`. Stays open if a turn stopped/failed before answering
 * with no route steps, matching `docs/design/DESIGN.md` §7.
 */
export function ThoughtPanel({
  turn,
  working,
  headline,
  compact = false,
}: {
  turn: Turn;
  working: boolean;
  headline?: string | null;
  /** Shares vertical room with the live `Route` timeline during multi-day planning. */
  compact?: boolean;
}) {
  const triggerId = useId();
  const panelId = useId();
  const sections = useMemo(() => parseThoughts(turn.thoughts), [turn.thoughts]);
  const hasThoughts = sections.length > 0;
  const live = working && !turn.text;
  const early =
    !working &&
    !turn.text &&
    turn.end !== null &&
    turn.end.status !== 'completed' &&
    !turn.steps.length;
  const [open, setOpen] = useState(live || early);
  const userToggled = useRef(false);
  const wasLive = useRef(live);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const [fade, setFade] = useState({ top: false, bottom: false, scrollable: false });

  const updateFade = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    const scrollable = box.scrollHeight > box.clientHeight + 1;
    const top = box.scrollTop > 4;
    const bottom = box.scrollHeight - box.scrollTop - box.clientHeight > 6;
    setFade((prev) =>
      prev.top === top && prev.bottom === bottom && prev.scrollable === scrollable
        ? prev
        : { top, bottom, scrollable },
    );
  }, []);

  useEffect(() => {
    if (live && !wasLive.current) {
      wasLive.current = true;
      if (!userToggled.current) setOpen(true);
    } else if (!live && wasLive.current) {
      wasLive.current = false;
      if (!userToggled.current) setOpen(early);
    }
  }, [live, early]);

  const charCount = turn.thoughts.reduce((sum, item) => sum + item.length, 0);
  useEffect(() => {
    const box = scroller.current;
    if (!box || !open) return;
    if (live && pinned.current) {
      box.scrollTo({ top: box.scrollHeight, behavior: 'instant' });
    }
    updateFade();
  }, [charCount, live, open, updateFade]);

  useEffect(() => {
    const box = scroller.current;
    if (!box || !open || !hasThoughts) return;
    updateFade();
    const observer = new ResizeObserver(updateFade);
    observer.observe(box);
    return () => observer.disconnect();
  }, [open, hasThoughts, updateFade]);

  if (!hasThoughts) return null;

  const latestTitle = latestThoughtHeading(turn);
  const matchesHeadline =
    live &&
    latestTitle !== null &&
    headline != null &&
    latestTitle.trim().toLowerCase() === headline.trim().toLowerCase();
  const label = live
    ? matchesHeadline
      ? 'Reasoning'
      : (latestTitle ?? 'Thinking')
    : sections.length > 1
      ? `Thought through ${plural(sections.length, 'step')}`
      : open
        ? 'Hide reasoning'
        : 'Show reasoning';

  // Suppress duplicating the active section's title directly beneath the live header or matching Headline.
  const suppressLastTitle = live && latestTitle !== null && sections.at(-1)?.title === latestTitle;
  const hasVisibleBody = sections.some(
    (s, idx) =>
      Boolean(s.title && !(suppressLastTitle && idx === sections.length - 1)) ||
      s.blocks.length > 0,
  );

  const toggle = () => {
    if (!hasVisibleBody) return;
    userToggled.current = true;
    setOpen((prev) => !prev);
  };

  const handleScroll = () => {
    const box = scroller.current;
    if (!box) return;
    pinned.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
    updateFade();
  };

  const mask = edgeMask(fade.top, fade.bottom);

  return (
    <div
      className={cx(
        'rounded-xl border transition-[background-color,border-color,box-shadow,padding] duration-220 ease-settle',
        live
          ? 'border-rule bg-paper px-3 py-2 shadow-card'
          : 'border-transparent px-0 py-0 shadow-none',
      )}
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={open && hasVisibleBody}
        aria-controls={panelId}
        onClick={toggle}
        className={cx(
          'group hit flex items-center gap-1.5 rounded-sm text-left text-sm transition-colors',
          live ? 'w-full font-medium text-ink' : 'animate-swap text-slate hover:text-ink',
        )}
      >
        <SparkleIcon
          weight="fill"
          aria-hidden
          className={cx(
            'size-3.5 shrink-0 transition-colors',
            live
              ? 'animate-breathe text-koper motion-reduce:animate-none'
              : 'text-slate/75 group-hover:text-koper',
          )}
        />
        <span className={cx('min-w-0', live && 'flex-1 truncate')}>
          {live ? <Swap>{label}</Swap> : label}
        </span>
        <CaretDownIcon
          weight="bold"
          aria-hidden
          className={cx(
            'size-3 shrink-0 text-slate transition-[transform,opacity] duration-180',
            open && hasVisibleBody && 'rotate-180',
            !hasVisibleBody && 'opacity-0',
          )}
        />
      </button>
      <Reveal open={open && hasVisibleBody} appear={live}>
        <div id={panelId} className="pt-2">
          <div
            ref={scroller}
            role={fade.scrollable ? 'region' : undefined}
            aria-labelledby={fade.scrollable ? triggerId : undefined}
            tabIndex={fade.scrollable ? 0 : undefined}
            onScroll={handleScroll}
            style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
            className={cx(
              'overflow-y-auto pr-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-koper',
              live
                ? compact
                  ? 'max-h-24'
                  : 'max-h-40'
                : 'max-h-72 rounded-xl bg-mist px-3 py-2.5',
            )}
          >
            <ThoughtList
              sections={sections}
              suppressLastTitle={suppressLastTitle}
              highlightLast={live && sections.length > 1}
            />
          </div>
        </div>
      </Reveal>
    </div>
  );
}

function ThoughtList({
  sections,
  suppressLastTitle,
  highlightLast,
}: {
  sections: readonly ThoughtSection[];
  suppressLastTitle: boolean;
  highlightLast: boolean;
}) {
  return (
    <ol className="flex flex-col gap-2.5">
      {sections.map((section, idx) => {
        const isLast = idx === sections.length - 1;
        const showTitle = section.title && !(suppressLastTitle && isLast);
        if (!showTitle && !section.blocks.length) return null;
        return (
          <li
            key={section.id}
            className={cx(
              'flex animate-fade flex-col gap-1 border-l-2 pl-2.5 transition-colors duration-180',
              highlightLast && isLast ? 'border-koper/60' : 'border-rule',
            )}
          >
            {showTitle && (
              <p
                className={cx(
                  'text-xs',
                  highlightLast && !isLast ? 'font-medium text-slate' : 'font-semibold text-ink',
                )}
              >
                {section.title}
              </p>
            )}
            {section.blocks.map((block, i) => (
              <BlockView key={i} block={block} />
            ))}
          </li>
        );
      })}
    </ol>
  );
}

function BlockView({ block }: { block: ThoughtBlock }) {
  if (block.kind === 'ul') {
    return (
      <ul className="flex flex-col gap-0.5 pl-3.5 text-xs leading-5 text-slate list-disc">
        {block.items.map((item, i) => (
          <li key={i}>
            <InlineText text={item} />
          </li>
        ))}
      </ul>
    );
  }
  if (block.kind === 'ol') {
    return (
      <ol className="flex flex-col gap-0.5 pl-4 text-xs leading-5 text-slate list-decimal">
        {block.items.map((item, i) => (
          <li key={i}>
            <InlineText text={item} />
          </li>
        ))}
      </ol>
    );
  }
  return (
    <p className="text-xs leading-5 whitespace-pre-line text-slate">
      <InlineText text={block.text} />
    </p>
  );
}

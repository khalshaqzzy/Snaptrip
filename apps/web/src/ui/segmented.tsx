import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { cx } from './cx.js';

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  /** Shown as a small count after the label. */
  count?: number;
  accessibleLabel?: string;
}

/** Exclusive choice. The selected pill slides, so the eye can follow what changed. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  fill = false,
  size = 'md',
  className,
}: {
  label: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  fill?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const active = root.current?.querySelector<HTMLElement>('[aria-checked="true"]');
      if (!active || !thumb.current) return;
      thumb.current.style.width = `${active.offsetWidth}px`;
      thumb.current.style.transform = `translateX(${active.offsetLeft}px)`;
      thumb.current.style.opacity = '1';
    };
    place();
    const observer = new ResizeObserver(place);
    if (root.current) observer.observe(root.current);
    return () => observer.disconnect();
  }, [value, options]);

  const move = (delta: number) => {
    const index = options.findIndex((o) => o.value === value);
    const next = options[(index + delta + options.length) % options.length]!;
    onChange(next.value);
    requestAnimationFrame(() =>
      root.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(),
    );
  };

  return (
    <div
      ref={root}
      role="radiogroup"
      aria-label={label}
      className={cx(
        'relative isolate rounded-full bg-well p-0.75',
        fill ? 'flex w-full' : 'inline-flex w-fit',
        className,
      )}
      onKeyDown={(e) => {
        const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!delta) return;
        e.preventDefault();
        move(delta);
      }}
    >
      <span
        ref={thumb}
        aria-hidden
        className="absolute inset-y-0.75 left-0 -z-10 rounded-full bg-ink opacity-0 transition-[transform,width] duration-220 ease-settle"
      />
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          aria-label={o.accessibleLabel}
          tabIndex={o.value === value ? 0 : -1}
          onClick={() => onChange(o.value)}
          className={cx(
            'inline-flex items-center justify-center gap-1.5 rounded-full font-semibold whitespace-nowrap transition-colors',
            'hit',
            size === 'sm' ? 'h-6.5 px-2.5 text-xs' : 'h-8 px-3.5 text-sm',
            fill && 'min-w-0 flex-1 px-2',
            o.value === value ? 'text-white' : 'text-slate hover:text-ink',
          )}
        >
          {o.icon}
          {o.label}
          {o.count !== undefined && <span className="font-normal">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

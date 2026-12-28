import { useLayoutEffect, useRef, useState } from 'react';
import { cx } from './cx.js';

/**
 * The longest of several ways to say something that fits on the line, so a value is never cut in the
 * middle. Inside a `data-fit` box, the line is as wide as that box allows. The last way may be cut.
 */
export function Fit({ texts: ways, className }: { texts: readonly string[]; className?: string }) {
  const texts = [...new Set(ways)];
  const root = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState(0);
  const key = texts.join('\n');
  useLayoutEffect(() => {
    const el = root.current!;
    const box = el.closest<HTMLElement>('[data-fit]');
    const measure = () => {
      const beside = box ? el.parentElement!.offsetWidth - el.offsetWidth : 0;
      const room = (box ?? el).clientWidth - beside;
      const widths = [...el.querySelectorAll<HTMLElement>('[data-way]')].map((w) => w.offsetWidth);
      const fits = widths.findIndex((w) => w <= room);
      setAt(fits < 0 ? widths.length - 1 : fits);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box ?? el);
    // The words are wider or narrower in the font that is still on its way.
    void document.fonts.ready.then(measure);
    return () => observer.disconnect();
  }, [key]);
  return (
    <span ref={root} className={cx('relative min-w-0 truncate', className)}>
      {texts[Math.min(at, texts.length - 1)]}
      <span aria-hidden className="invisible absolute top-0 left-0">
        {texts.map((text) => (
          <span key={text} data-way className="absolute whitespace-nowrap">
            {text}
          </span>
        ))}
      </span>
    </span>
  );
}

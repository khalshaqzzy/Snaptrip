import { cx } from './cx.js';

/**
 * A figure whose digits turn to their new value, like a counter. Digits keep their place counted
 * from the end, so "99" growing to "100" adds one in front instead of moving all of them.
 */
export function Rolling({ children, className }: { children: string; className?: string }) {
  const chars = [...children];
  return (
    <span className={cx('whitespace-nowrap', className)}>
      <span className="sr-only">{children}</span>
      <span aria-hidden className="inline-flex">
        {chars.map((char, i) => {
          const key = chars.length - i;
          if (!/\d/.test(char)) {
            return (
              <span key={`${key}${char}`} className="whitespace-pre">
                {char}
              </span>
            );
          }
          return (
            <span key={key} className="relative inline-block overflow-y-clip">
              {/* Holds the width and the baseline of the digit. */}
              <span className="invisible">{char}</span>
              <span
                className="absolute inset-x-0 top-0 flex flex-col transition-transform duration-420 ease-settle"
                style={{ transform: `translateY(${-10 * Number(char)}%)` }}
              >
                {[...'0123456789'].map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}

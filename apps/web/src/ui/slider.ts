import { useLayoutEffect, useRef } from 'react';

/**
 * Moves a pill under the chosen entry of a row, so the eye can follow what changed. The pill starts
 * in place, and it is not shown while nothing is chosen.
 */
export function useSlider<T extends HTMLElement>(
  /** Finds the chosen entry in the row. */
  chosen: string,
  deps: readonly unknown[],
  onPlace?: (entry: HTMLElement, row: T) => void,
) {
  const row = useRef<T>(null);
  const pill = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const entry = row.current?.querySelector<HTMLElement>(chosen);
      if (!pill.current) return;
      const { style } = pill.current;
      if (!entry) {
        style.opacity = '0';
        return;
      }
      const first = style.opacity !== '1';
      if (first) style.transitionProperty = 'none';
      style.width = `${entry.offsetWidth}px`;
      style.transform = `translateX(${entry.offsetLeft}px)`;
      style.opacity = '1';
      if (first) {
        // Settles the first place before moves are animated again.
        void pill.current.offsetWidth;
        style.transitionProperty = '';
      }
      onPlace?.(entry, row.current!);
    };
    place();
    const observer = new ResizeObserver(place);
    if (row.current) observer.observe(row.current);
    return () => observer.disconnect();
  }, deps);
  return { row, pill };
}

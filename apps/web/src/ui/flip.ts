import { useLayoutEffect, useRef } from 'react';

/**
 * Rows that change place glide there from where they were. Only a new order moves them: a row that
 * grows, or another list in the same place, does not.
 */
export function useFlip<T extends HTMLElement>(
  list: string,
  order: readonly string[],
  /** A row that was dragged is where it belongs already. */
  still: boolean,
) {
  const root = useRef<T>(null);
  const last = useRef<{ list: string; order: string; tops: Map<string, number> } | null>(null);
  const held = useRef(false);
  useLayoutEffect(() => {
    const rows = [...(root.current?.children ?? [])] as HTMLElement[];
    const tops = new Map(order.map((id, i) => [id, rows[i]?.offsetTop ?? 0]));
    const was = last.current;
    const now = order.join();
    last.current = { list, order: now, tops };
    const dropped = held.current;
    held.current = still;
    if (still || dropped || was?.list !== list || was.order === now) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    order.forEach((id, i) => {
      const from = was.tops.get(id);
      const by = from === undefined ? 0 : from - tops.get(id)!;
      if (!by) return;
      rows[i]?.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], {
        duration: 280,
        easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
      });
    });
  });
  return root;
}

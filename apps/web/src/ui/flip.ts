import { useLayoutEffect, useRef } from 'react';

let next: string | null = null;
/** Names the row that is about to be moved, which passes over the ones that make room. */
export const leadMove = (id: string) => void (next = id);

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
    const ways = order.map((id) => {
      const from = was.tops.get(id);
      return from === undefined ? 0 : from - tops.get(id)!;
    });
    // Without a name, the one that went furthest is the one that was moved.
    const far = Math.max(...ways.map(Math.abs));
    const named = next ? order.indexOf(next) : -1;
    next = null;
    const lead = named >= 0 ? named : ways.findIndex((by) => Math.abs(by) === far);
    ways.forEach((by, i) => {
      const row = rows[i];
      if (!row) return;
      const [card, ...between] = [...row.children] as HTMLElement[];
      // What stands between two rows belongs to their old order, so it comes back afterwards.
      for (const line of between) {
        line.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], {
          duration: 460,
        });
      }
      if (!by) return;
      const leads = i === lead;
      row.animate(
        [
          { transform: `translateY(${by}px)`, zIndex: leads ? 2 : 1 },
          { transform: 'none', zIndex: leads ? 2 : 1 },
        ],
        { duration: 280, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
      if (leads) {
        const lifted = { boxShadow: 'var(--shadow-lift)' };
        card?.animate([lifted, { ...lifted, offset: 0.6 }, { boxShadow: 'none' }], 420);
      }
    });
  });
  return root;
}

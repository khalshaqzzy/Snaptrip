import { useEffect, useRef } from 'react';

/** What lies over the page, the last one on top. */
const layers: { close: () => void }[] = [];
const watchers = new Set<() => void>();

/** While `open`, going back in the browser closes this instead of leaving the page under it. */
export function useClosedByBack(open: boolean, close: () => void): void {
  const latest = useRef(close);
  useEffect(() => void (latest.current = close));
  useEffect(() => {
    if (!open) return;
    const layer = { close: () => latest.current() };
    layers.push(layer);
    for (const run of watchers) run();
    return () => void layers.splice(layers.indexOf(layer), 1);
  }, [open]);
}

export const somethingOpen = () => layers.length > 0;
export const closeTop = () => layers.at(-1)?.close();
/** Runs whenever something opens. Returns how to stop. */
export function onOpened(run: () => void): () => void {
  watchers.add(run);
  return () => void watchers.delete(run);
}

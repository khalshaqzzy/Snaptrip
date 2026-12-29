import { useEffect } from 'react';
import { servedPage } from '../lib/data/page.js';
import { toast } from '../ui/toast.js';

/**
 * A tab can stay open for days while the API moves on. The old page then shows what it does not know
 * as raw text, such as the marks of stops in an answer. So the page looks whether it is still the one
 * that the server hands out.
 */
const EVERY_MS = 2 * 60_000;
const APART_MS = 20_000;

/** The script a page starts with. Its name changes with every build that changes the app. */
export const entryOf = (html: string): string | null =>
  /\/assets\/index-[\w-]+\.js/.exec(html)?.[0] ?? null;

/** Null on the development server, where the page updates itself. */
const mine = () =>
  entryOf([...document.querySelectorAll('script[type="module"]')].map((s) => s.outerHTML).join());

/** Whether the server has another version of the app than this page. Unknown counts as no. */
export async function isOutdated(): Promise<boolean> {
  const own = mine();
  if (!own) return false;
  const page = await servedPage();
  const now = page && entryOf(page);
  return Boolean(now && now !== own);
}

/** Offers the new version once there is one: when the traveler comes back, and now and then. */
export function useNewVersion(): void {
  useEffect(() => {
    let last = 0;
    let told = false;
    const look = async () => {
      if (told || document.hidden || Date.now() - last < APART_MS) return;
      last = Date.now();
      if (!(await isOutdated()) || told) return;
      told = true;
      toast({
        key: 'version',
        tone: 'info',
        stays: true,
        message: 'Snaptrip has a new version',
        action: { label: 'Reload', run: () => location.reload() },
      });
    };
    const again = () => void look();
    const timer = setInterval(again, EVERY_MS);
    document.addEventListener('visibilitychange', again);
    addEventListener('pageshow', again);
    addEventListener('online', again);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', again);
      removeEventListener('pageshow', again);
      removeEventListener('online', again);
    };
  }, []);
}

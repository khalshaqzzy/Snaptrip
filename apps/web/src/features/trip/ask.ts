import { create } from 'zustand';
import { setDesk, useDesk } from './context.js';

const DRAFT = 'koper-draft';

/** The message being written to Koper and what it is about. */
interface Compose {
  text: string;
  scope: { dayId: string | null; itemId: string | null } | null;
  /** Set when a button already said everything; the assistant sends it as soon as it is free. */
  send: boolean;
}
export const useCompose = create<Compose>(() => ({
  text: '',
  scope: null,
  send: false,
  ...keptDraft(),
}));

/** A message that was not sent survives a reload and the way through the sign-in. */
function keptDraft(): Pick<Compose, 'text' | 'scope'> | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null') as
      (Pick<Compose, 'text' | 'scope'> & { path: string }) | null;
    sessionStorage.removeItem(DRAFT);
    return kept?.path === location.pathname ? { text: kept.text, scope: kept.scope } : null;
  } catch {
    return null;
  }
}
addEventListener('pagehide', () => {
  const { text, scope } = useCompose.getState();
  if (!text || !location.pathname.startsWith('/trip/')) return;
  sessionStorage.setItem(DRAFT, JSON.stringify({ path: location.pathname, text, scope }));
});

/** Opens Koper with a message about one stop or day. */
export function askKoper(
  text: string,
  options: { dayId?: string | null; itemId?: string | null; send?: boolean } = {},
): void {
  const open = useDesk.getState().koper;
  const { dayId = null, itemId = null, send = false } = options;
  useCompose.setState((s) => ({
    text: text || s.text,
    scope: dayId || itemId ? { dayId, itemId } : null,
    send,
  }));
  setDesk({ koper: true });
  // The panel moves the cursor to the message when it opens. Beside an open one, the button does.
  if (open && !send) {
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('[data-composer]')?.focus({ preventScroll: true }),
    );
  }
}

import { create } from 'zustand';
import { setDesk } from './context.js';

/** The message being written to Koper and what it is about. */
interface Compose {
  text: string;
  scope: { dayId: string | null; itemId: string | null } | null;
  /** Set when a button already said everything; the assistant sends it as soon as it is free. */
  send: boolean;
}
export const useCompose = create<Compose>(() => ({ text: '', scope: null, send: false }));

/** Opens Koper with a message about one stop or day. */
export function askKoper(
  text: string,
  options: { dayId?: string | null; itemId?: string | null; send?: boolean } = {},
): void {
  const { dayId = null, itemId = null, send = false } = options;
  useCompose.setState((s) => ({
    text: text || s.text,
    scope: dayId || itemId ? { dayId, itemId } : null,
    send,
  }));
  setDesk({ koper: true });
}

import { CheckCircleIcon, InfoIcon, WarningCircleIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router';
import { create } from 'zustand';
import { cx } from './cx.js';

export interface ToastInput {
  message: string;
  tone?: 'done' | 'info' | 'problem';
  action?: { label: string; run: () => void };
  /** Keeps one toast per key, so repeated edits replace the last message. */
  key?: string;
  /** It is about the whole app, so it waits on every page until it is answered. */
  stays?: boolean;
}
type Toast = ToastInput & { id: number; at: number; leaving?: boolean };

const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));
let next = 0;
const LEAVE_MS = 120;

function removeToast(id: number): void {
  useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}
export function dismissToast(id: number): void {
  useToasts.setState((s) => ({
    toasts: s.toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t)),
  }));
  setTimeout(() => removeToast(id), LEAVE_MS);
}
/** Removes the message about something that has changed again since. */
export const dropToast = (key: string) =>
  useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.key !== key) }));
/**
 * A dialog that opens or closes takes the page to another place. What was said before that has been
 * read, and would only lie on its buttons. A problem stays.
 */
export const passToasts = () =>
  useToasts.setState((s) => ({
    toasts: s.toasts.filter((t) => t.stays || t.tone === 'problem' || Date.now() - t.at < 400),
  }));
/** What stays is not pushed out by newer messages. */
const lastTwo = (all: Toast[]) => {
  const passing = all.filter((t) => !t.stays).slice(-2);
  return all.filter((t) => t.stays || passing.includes(t));
};
export function toast(input: ToastInput | string): void {
  const value: ToastInput = typeof input === 'string' ? { message: input } : input;
  const item: Toast = { ...value, id: ++next, at: Date.now() };
  useToasts.setState((s) => ({
    toasts: lastTwo([...s.toasts.filter((t) => !value.key || t.key !== value.key), item]),
  }));
}

function ToastRow({ toast: t }: { toast: Toast }) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || t.leaving || t.stays) return;
    const timer = setTimeout(() => dismissToast(t.id), t.action ? 8000 : 5000);
    return () => clearTimeout(timer);
  }, [t, held]);
  const Icon =
    t.tone === 'problem' ? WarningCircleIcon : t.tone === 'info' ? InfoIcon : CheckCircleIcon;
  return (
    <div
      data-toast
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className={cx(
        'flex min-h-10.5 max-w-full items-center gap-2 rounded-xl bg-ink py-1 pr-1.5 pl-3.5 text-white shadow-float ring-1 ring-white/16',
        t.leaving ? 'pointer-events-none animate-pop-out' : 'pointer-events-auto animate-pop',
      )}
    >
      <Icon
        weight="fill"
        aria-hidden
        className={cx(
          'size-4.5 shrink-0',
          t.tone === 'problem' ? 'text-[#ffb3a8]' : 'text-[#b9ec6b]',
        )}
      />
      <span className="min-w-0 py-1 leading-snug">{t.message}</span>
      {t.action && (
        <button
          type="button"
          className="hit ml-1 h-7.5 shrink-0 rounded-full bg-white/14 px-3 text-sm font-semibold hover:bg-white/22 focus-visible:outline-white"
          onClick={() => {
            t.action!.run();
            dismissToast(t.id);
          }}
        >
          {t.action.label}
        </button>
      )}
      <button
        type="button"
        aria-label="Dismiss"
        className="hit grid size-7.5 shrink-0 place-items-center rounded-full text-white/80 hover:bg-white/14 focus-visible:outline-white"
        onClick={() => dismissToast(t.id)}
      >
        <XIcon />
      </button>
    </div>
  );
}

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const { pathname } = useLocation();
  // A message about the last page would be a riddle on this one. One that came with the move stays.
  useEffect(() => {
    useToasts.setState((s) => ({
      toasts: s.toasts.filter((t) => t.stays || Date.now() - t.at < 1000),
    }));
  }, [pathname]);
  // Next to the dialogs, not under them. Over an open one it stays clear of the buttons at its foot.
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      data-toasts
      className="pointer-events-none fixed inset-x-3 bottom-[calc(var(--dock,0px)+1rem)] z-60 flex flex-col items-center gap-2 lg:right-auto lg:bottom-6 lg:left-[var(--toast-left,1.5rem)] lg:items-start"
    >
      {toasts.map((t) => (
        <ToastRow key={t.id} toast={t} />
      ))}
    </div>,
    document.body,
  );
}

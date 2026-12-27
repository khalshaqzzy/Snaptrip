import type { ReactNode } from 'react';
import { cx } from './cx.js';

export type Tone = 'neutral' | 'ok' | 'warn' | 'stop' | 'signal' | 'day' | 'paper';
const TONES: Record<Tone, string> = {
  neutral: 'bg-well text-ink',
  ok: 'bg-ok-wash text-ok',
  warn: 'bg-warn-wash text-warn',
  stop: 'bg-stop-wash text-stop',
  signal: 'bg-signal-wash text-signal',
  day: 'bg-tint text-deep',
  paper: 'bg-paper/92 text-ink',
};

/** A short state or property. Never a control. */
export function Tag({
  tone = 'neutral',
  icon,
  children,
  className,
}: {
  tone?: Tone;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap [&_svg]:size-3.5',
        TONES[tone],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

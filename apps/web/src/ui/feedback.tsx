import {
  ArrowClockwiseIcon,
  InfoIcon,
  WarningCircleIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { Button } from './button.js';
import { cx } from './cx.js';

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cx('block animate-breathe rounded-md bg-well', className)} />;
}

/** Inline explanation with an optional way forward. */
export function Notice({
  tone = 'info',
  title,
  children,
  action,
  className,
  role,
}: {
  tone?: 'info' | 'warn' | 'stop';
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  role?: 'alert' | 'status';
}) {
  const Icon = tone === 'stop' ? WarningCircleIcon : tone === 'warn' ? WarningIcon : InfoIcon;
  return (
    <div
      role={role}
      className={cx(
        'flex flex-wrap items-start gap-x-2.5 gap-y-2 rounded-lg px-3.5 py-3',
        tone === 'info' && 'bg-signal-wash',
        tone === 'warn' && 'bg-warn-wash',
        tone === 'stop' && 'bg-stop-wash',
        className,
      )}
    >
      <Icon
        weight="fill"
        aria-hidden
        className={cx(
          'mt-0.5 size-4 shrink-0',
          tone === 'info' && 'text-signal',
          tone === 'warn' && 'text-warn',
          tone === 'stop' && 'text-stop',
        )}
      />
      <div className="min-w-[60%] flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cx(title ? 'text-ink/80' : undefined)}>{children}</div>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap gap-2">{action}</div>}
    </div>
  );
}

/** Says once for the whole page why nothing arrives. */
export function Offline({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <Notice role="status" tone="warn" title="You are offline" className={cx(className)}>
      {children ?? 'This page catches up once you are connected again.'}
    </Notice>
  );
}

export function EmptyState({
  title,
  children,
  action,
  art,
  className,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  art?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('mx-auto flex max-w-md flex-col items-center py-10 text-center', className)}>
      {art && <div className="mb-4">{art}</div>}
      <h2 className="display text-2xl">{title}</h2>
      {children && <p className="mt-1.5 text-slate">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export function LoadFailed({
  what,
  message,
  onRetry,
}: {
  what: string;
  message?: string | undefined;
  onRetry: () => void;
}) {
  return (
    <Notice
      tone="stop"
      role="alert"
      title={`${what} could not be loaded`}
      action={
        <Button
          size="sm"
          variant="secondary"
          icon={<ArrowClockwiseIcon weight="bold" />}
          onClick={onRetry}
        >
          Try again
        </Button>
      }
    >
      {/* The button says the rest. */}
      {message?.replace(/(?<=\. )Try again\.?$/, '').trim() ?? 'Check your connection.'}
    </Notice>
  );
}

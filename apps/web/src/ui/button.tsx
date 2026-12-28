import { CircleNotchIcon } from '@phosphor-icons/react';
import { Slot } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from './cx.js';

type Variant = 'primary' | 'onInk' | 'secondary' | 'soft' | 'quiet' | 'danger' | 'day';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-ink text-white hover:bg-ink-soft active:bg-ink-soft',
  /** The main button on an ink panel. */
  onInk: 'bg-white text-ink hover:bg-white/90 active:bg-white/80',
  secondary: 'bg-paper text-ink shadow-card hover:bg-mist active:bg-well',
  /** Same rank as secondary, for use on white. */
  soft: 'bg-well text-ink hover:bg-rule active:bg-rule',
  quiet: 'text-ink hover:bg-ink/6 active:bg-ink/10',
  danger: 'bg-stop text-white hover:bg-stop/90',
  /** Sits on a day-tinted panel. */
  day: 'bg-deep text-white hover:bg-deep/88 active:bg-deep/88',
};
const SIZES: Record<Size, string> = {
  sm: 'h-8 gap-1.5 px-3 text-sm',
  md: 'h-9.5 gap-1.5 px-4 text-base',
  lg: 'h-11.5 gap-2 px-5.5 text-lg',
};

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: Variant;
  size?: Size;
  busy?: boolean;
  icon?: ReactNode;
  asChild?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  busy = false,
  icon,
  asChild = false,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  const classes = cx(
    'hit inline-flex shrink-0 items-center justify-center rounded-full font-semibold whitespace-nowrap select-none',
    'transition-[background-color,color,transform] duration-150 ease-settle active:scale-[0.98]',
    'disabled:pointer-events-none disabled:opacity-45',
    VARIANTS[variant],
    SIZES[size],
    className,
  );
  if (asChild) {
    return (
      <Slot.Root className={classes} {...rest}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button
      type="button"
      className={classes}
      disabled={disabled}
      aria-busy={busy || undefined}
      {...rest}
      {...(busy && { onClick: (e) => e.preventDefault() })}
    >
      {busy ? <CircleNotchIcon className="size-[1.15em] animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

export interface IconButtonProps extends ComponentProps<'button'> {
  label: string;
  size?: 'sm' | 'md';
  tone?: 'plain' | 'paper' | 'photo';
  /** Nothing to do right now. It keeps the focus, which a disabled button would drop. */
  idle?: boolean;
}

export function IconButton({
  label,
  size = 'md',
  tone = 'plain',
  idle = false,
  className,
  onClick,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-disabled={idle || undefined}
      onClick={idle ? undefined : onClick}
      className={cx(
        'hit inline-grid shrink-0 place-items-center rounded-full transition-[background-color,transform] duration-150 ease-settle active:scale-95',
        'disabled:pointer-events-none disabled:opacity-40',
        idle && 'cursor-default opacity-40 hover:bg-transparent! active:scale-100!',
        size === 'sm' ? 'size-8 text-[1rem]' : 'size-9.5 text-[1.125rem]',
        tone === 'plain' && 'hover:bg-ink/6 active:bg-ink/10',
        tone === 'paper' && 'bg-paper shadow-card hover:bg-mist',
        tone === 'photo' && 'bg-paper/90 text-ink backdrop-blur-md hover:bg-paper',
        className,
      )}
      {...rest}
    />
  );
}

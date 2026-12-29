import { CaretDownIcon, CheckIcon, XIcon } from '@phosphor-icons/react';
import { Dialog as RDialog, DropdownMenu, Popover as RPopover } from 'radix-ui';
import {
  cloneElement,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useMediaQuery } from '../lib/hooks.js';
import { useClosedByBack } from './back.js';
import { Button, IconButton } from './button.js';
import { cx } from './cx.js';
import { passToasts } from './toast.js';

/** What opened a dialog. A menu item is gone by the time it closes, so its menu button stands in. */
function openedBy(): Opener {
  const active = document.activeElement as HTMLElement | null;
  // A dialog that leads to the next one is gone when that closes. What opened the first one counts.
  if (active?.closest('[role=dialog]')) return { ...outer, step: active };
  const menu = active?.closest('[role=menu]')?.getAttribute('aria-labelledby');
  const element = menu ? document.getElementById(menu) : active;
  outer = { element, home: element?.closest('[data-home]') ?? null };
  return outer;
}
interface Opener {
  /** What was pressed inside another dialog that is still there. */
  step?: HTMLElement;
  element: HTMLElement | null;
  home: Element | null;
}
const NOWHERE: Opener = { element: null, home: null };
let outer = NOWHERE;

/** Where the keyboard goes on when the button that was pressed is gone: its group's first choice. */
export function focusHome(home: Element | null | undefined) {
  const to = home?.querySelector<HTMLElement>('[data-home-first]') ?? home?.querySelector('button');
  to?.focus({ preventScroll: true });
}

/** A centred dialog on wide screens and a bottom sheet on phones. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
  onOpenAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  onOpenAutoFocus?: (event: Event) => void;
}) {
  // Noted before a field inside takes the focus, so closing leads back to what opened it.
  const [opener, setOpener] = useState<Opener & { open: boolean }>({ ...NOWHERE, open: false });
  // What it says stays as it was while it closes, even when the thing it was about is gone.
  const kept = useRef({ title, description, children, footer });
  if (open) kept.current = { title, description, children, footer };
  const shown = kept.current;
  if (open !== opener.open) {
    setOpener({ ...(open ? openedBy() : opener), open });
  }
  useClosedByBack(open, () => onOpenChange(false));
  const began = useRef(open);
  useEffect(() => {
    if (began.current !== open) passToasts();
    began.current = open;
  }, [open]);
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-50 animate-fade bg-ink/40 backdrop-blur-[2px] data-[state=closed]:animate-fade-out" />
        <RDialog.Content
          {...(shown.description === undefined && { 'aria-describedby': undefined })}
          onOpenAutoFocus={(e) => {
            onOpenAutoFocus?.(e);
            if (e.defaultPrevented) return;
            // The dialog itself, not its Close button, so the title is read and nothing is armed.
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          // Answering a message about the last step does not close this one.
          onInteractOutside={(e) => {
            const target = e.detail.originalEvent.target as Element | null;
            if (target?.closest('[data-toast]')) e.preventDefault();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const back = [opener.step, opener.element].find((e) => e?.isConnected);
            if (back) back.focus({ preventScroll: true });
            else focusHome(opener.home);
          }}
          className={cx(
            'fixed z-50 flex flex-col bg-paper shadow-lift focus:outline-none',
            'inset-x-0 bottom-0 max-h-[92dvh] animate-sheet rounded-t-2xl data-[state=closed]:animate-sheet-out',
            'md:inset-auto md:top-1/2 md:left-1/2 md:max-h-[88dvh] md:w-[calc(100vw-3rem)] md:-translate-x-1/2 md:-translate-y-1/2 md:animate-pop-center md:rounded-2xl md:data-[state=closed]:animate-pop-out',
            size === 'sm' && 'md:max-w-md',
            size === 'md' && 'md:max-w-lg',
            size === 'lg' && 'md:max-w-2xl',
            size === 'xl' && 'md:max-w-5xl',
          )}
        >
          <span
            aria-hidden
            className="absolute top-1.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-ink/15 md:hidden"
          />
          <header className="flex items-start gap-3 px-4 pt-4 pb-3 md:px-6 md:pt-5">
            <div className="min-w-0 flex-1">
              <RDialog.Title className="display text-xl">{shown.title}</RDialog.Title>
              {shown.description !== undefined && (
                <RDialog.Description className="mt-1 text-slate">
                  {shown.description}
                </RDialog.Description>
              )}
            </div>
            <RDialog.Close asChild>
              <IconButton label="Close" size="sm" className="-mt-1 -mr-1">
                <XIcon />
              </IconButton>
            </RDialog.Close>
          </header>
          <div
            // A second press while it closes would do everything twice.
            inert={!open}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-px pb-5 md:px-6 md:pb-6"
          >
            {shown.children}
          </div>
          {shown.footer && (
            <footer
              inert={!open}
              className="pb-safe flex flex-wrap items-center justify-end gap-2 border-t border-rule px-4 pt-3 md:px-6 md:pb-4"
            >
              {shown.footer}
            </footer>
          )}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
export const DialogClose = RDialog.Close;

/** Over the messages in the corner, which would hide its last choices. */
const surface =
  'z-65 animate-pop rounded-lg bg-paper p-1.5 shadow-float focus:outline-none data-[state=closed]:animate-pop-out data-chosen:data-[state=closed]:animate-none';
/** A menu that was used is gone at once. It would follow the row it belongs to when that one moves. */
const chosen = (e: { currentTarget: HTMLElement }) => void (e.currentTarget.dataset.chosen = '');

export function Menu({
  trigger,
  children,
  align = 'end',
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'end';
}) {
  const button = useRef<HTMLButtonElement>(null);
  const pressed = useRef(false);
  const [open, setOpen] = useState(false);
  useClosedByBack(open, () => setOpen(false));
  return (
    <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenu.Trigger ref={button} asChild>
        {trigger}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          sideOffset={6}
          collisionPadding={12}
          onClickCapture={chosen}
          onPointerDown={() => (pressed.current = true)}
          onKeyDown={() => (pressed.current = false)}
          onCloseAutoFocus={(e) => {
            // After a click the ring would look like a state of the button.
            if (!pressed.current) return;
            e.preventDefault();
            const quiet = { preventScroll: true, focusVisible: false };
            button.current?.focus(quiet);
          }}
          className={cx(surface, 'max-h-[min(26rem,80dvh)] min-w-48 overflow-y-auto')}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** One of several values, with a check on the current one. */
export function MenuChoices<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <DropdownMenu.RadioGroup value={value} onValueChange={(next) => onChange(next as T)}>
      {options.map((o) => (
        <DropdownMenu.RadioItem key={o.value} value={o.value} className={menuItem}>
          <CheckIcon weight="bold" className={cx(o.value !== value && 'invisible')} aria-hidden />
          {o.label}
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.RadioGroup>
  );
}
const menuItem =
  'flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-base font-medium outline-none select-none ' +
  'data-highlighted:bg-well data-disabled:pointer-events-none data-disabled:opacity-45 pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0';

export function MenuItem({
  icon,
  danger = false,
  children,
  className,
  ...rest
}: ComponentProps<typeof DropdownMenu.Item> & { icon?: ReactNode; danger?: boolean }) {
  return (
    <DropdownMenu.Item className={cx(menuItem, danger && 'text-stop', className)} {...rest}>
      {icon}
      {children}
    </DropdownMenu.Item>
  );
}
export function MenuSub({
  icon,
  label,
  children,
}: {
  icon?: ReactNode;
  label: string;
  children: ReactNode;
}) {
  const narrow = useMediaQuery('(max-width: 47.99rem)');
  const [open, setOpen] = useState(false);
  // Beside the menu there is no room on a phone, so there it opens in the menu itself.
  if (narrow)
    return (
      <>
        <DropdownMenu.Item
          aria-expanded={open}
          className={menuItem}
          onSelect={(e) => {
            e.preventDefault();
            setOpen(!open);
          }}
        >
          {icon}
          {label}
          <CaretDownIcon
            weight="bold"
            aria-hidden
            className={cx(
              'ml-auto size-3! text-slate transition-transform duration-180',
              open && 'rotate-180',
            )}
          />
        </DropdownMenu.Item>
        {open && (
          <DropdownMenu.Group aria-label={label} className="mb-1 animate-fade rounded-md bg-mist">
            {children}
          </DropdownMenu.Group>
        )}
      </>
    );
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger className={cx(menuItem, 'data-[state=open]:bg-well')}>
        {icon}
        {label}
        <span aria-hidden className="ml-auto pl-3 text-slate">
          ›
        </span>
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent
          onClickCapture={chosen}
          sideOffset={4}
          collisionPadding={12}
          className={cx(surface, 'max-h-80 min-w-44 overflow-y-auto')}
        >
          {children}
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}
export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <DropdownMenu.Label className="px-2.5 pt-1.5 pb-1 text-xs text-slate">
      {children}
    </DropdownMenu.Label>
  );
}
export function MenuRule() {
  return <DropdownMenu.Separator className="mx-2.5 my-1 h-px bg-rule" />;
}

export function Popover({
  open,
  onOpenChange,
  trigger,
  children,
  label,
  align = 'start',
  foot = false,
  className,
}: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger: ReactNode;
  children: ReactNode;
  label: string;
  align?: 'start' | 'center' | 'end';
  /** The page has a fixed bar at the bottom. */
  foot?: boolean;
  className?: string;
}) {
  useClosedByBack(open ?? false, () => onOpenChange?.(false));
  return (
    <RPopover.Root {...(open !== undefined && { open })} {...(onOpenChange && { onOpenChange })}>
      <RPopover.Trigger asChild>{trigger}</RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content
          aria-label={label}
          align={align}
          sideOffset={8}
          // A calendar starts on its day, so the arrow keys work at once.
          onOpenAutoFocus={(e) => {
            const day = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(
              '[data-date][tabindex="0"]',
            );
            if (!day) return;
            e.preventDefault();
            day.focus({ preventScroll: true });
          }}
          // Clear of a bar with the main button at the bottom of the screen.
          collisionPadding={{ top: 12, left: 12, right: 12, bottom: foot ? 112 : 12 }}
          className={cx(
            surface,
            'w-76 max-w-[calc(100vw-1.5rem)] p-3.5',
            foot && 'max-sm:w-[max(19rem,var(--radix-popover-trigger-width))]',
            className,
          )}
        >
          {children}
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}
export const PopoverClose = RPopover.Close;

/** Sets the value of a form field: next to the field, or as a sheet on phones like every dialog. */
export function Picker({
  open,
  onOpenChange,
  trigger,
  label,
  children,
  actions,
  ...rest
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactElement<ComponentProps<'button'>>;
  label: string;
  children: ReactNode;
  /** Beside Done. */
  actions?: (size: 'sm' | 'md') => ReactNode;
  align?: 'start' | 'end';
  foot?: boolean;
}) {
  const sheet = useMediaQuery('(max-width: 47.99rem)');
  const body = <div className="flex flex-col gap-3">{children}</div>;
  const foot = (size: 'sm' | 'md') => (
    <>
      {actions?.(size)}
      <Button size={size} className="ml-auto" onClick={() => onOpenChange(false)}>
        Done
      </Button>
    </>
  );
  if (sheet)
    return (
      <>
        {cloneElement(trigger, {
          onClick: () => onOpenChange(true),
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
        })}
        <Dialog open={open} onOpenChange={onOpenChange} title={label} footer={foot('md')}>
          {body}
        </Dialog>
      </>
    );
  return (
    <Popover open={open} onOpenChange={onOpenChange} trigger={trigger} label={label} {...rest}>
      {body}
      <div className="mt-2.5 flex items-center gap-2 border-t border-rule pt-2.5">{foot('sm')}</div>
    </Popover>
  );
}

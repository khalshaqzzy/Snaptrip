import { CheckIcon, MinusIcon, PlusIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cx } from './cx.js';

const control =
  'w-full rounded-md bg-paper text-ink ring-1 ring-inset ring-edge placeholder:text-slate hover:ring-slate ' +
  'transition-[box-shadow,background-color] duration-150 focus:outline-none focus:ring-2 focus:ring-ink ' +
  'aria-invalid:ring-2 aria-invalid:ring-stop disabled:bg-well disabled:text-slate';

export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input className={cx(control, 'h-10 px-3', className)} {...rest} />;
}
export function Textarea({ className, ...rest }: ComponentProps<'textarea'>) {
  return <textarea className={cx(control, 'min-h-20 px-3 py-2.5', className)} {...rest} />;
}
export function Select({ className, children, ...rest }: ComponentProps<'select'>) {
  return (
    <select
      className={cx(
        control,
        'h-10 appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2016%2016%27%20fill=%27none%27%20stroke=%27%235e6470%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27m4%206%204%204%204-4%27/%3E%3C/svg%3E")] bg-[length:13px] bg-[position:right_12px_center] bg-no-repeat pr-9 pl-3',
        className,
      )}
      {...rest}
    >
      {children}
    </select>
  );
}

/** Label, control and message. The control receives matching ids through `children`. */
export function Field({
  label,
  hint,
  error,
  action,
  optional = false,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** A way to settle the message with one press. */
  action?: ReactNode;
  optional?: boolean;
  className?: string;
  children: (props: {
    id: string;
    'aria-describedby': string | undefined;
    'aria-invalid': true | undefined;
  }) => ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
        {optional && <span className="font-normal text-slate"> (optional)</span>}
      </label>
      {children({
        id,
        'aria-describedby': note ? `${id}-note` : undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {note && (
        <p
          id={`${id}-note`}
          className={cx('flex items-start gap-1.5 text-sm', error ? 'text-stop' : 'text-slate')}
        >
          {error && <WarningCircleIcon weight="fill" className="mt-0.5 shrink-0" aria-hidden />}
          <span>{note}</span>
        </p>
      )}
      {action && <div>{action}</div>}
    </div>
  );
}

export function Stepper({
  label,
  hint,
  value,
  min,
  max,
  step: by = 1,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const step =
    'hit grid size-8 place-items-center rounded-full bg-well transition-colors hover:bg-rule disabled:opacity-35 disabled:pointer-events-none';
  return (
    <div className="flex items-center justify-between gap-4 py-1.5" role="group" aria-label={label}>
      <div>
        <div className="font-semibold">{label}</div>
        {hint && <div className="text-sm text-slate">{hint}</div>}
      </div>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={step}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - by))}
          aria-label={`Fewer ${label.toLowerCase()}`}
        >
          <MinusIcon weight="bold" />
        </button>
        <output className="display w-8 text-center text-lg" aria-live="polite">
          {value}
        </output>
        <button
          type="button"
          className={step}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + by))}
          aria-label={`More ${label.toLowerCase()}`}
        >
          <PlusIcon weight="bold" />
        </button>
      </div>
    </div>
  );
}

export function Switch({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <label htmlFor={id} className={cx('min-w-0', disabled && 'opacity-50')}>
        <span className="block font-semibold">{label}</span>
        {hint && <span className="block text-sm text-slate">{hint}</span>}
      </label>
      <RSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled ?? false}
        className="hit mt-0.5 h-5.5 w-9.5 shrink-0 rounded-full bg-edge transition-colors duration-150 disabled:opacity-45 data-[state=checked]:bg-ink"
      >
        <RSwitch.Thumb className="block size-4 translate-x-[3px] shadow-[0_1px_2px_rgb(0_0_0/0.25)] rounded-full bg-white transition-transform duration-150 ease-settle data-[state=checked]:translate-x-[19px]" />
      </RSwitch.Root>
    </div>
  );
}

export function Checkbox({
  label,
  checked,
  onChange,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5">
      <RCheckbox.Root
        id={id}
        checked={checked}
        onCheckedChange={(v) => onChange(v === true)}
        className="hit mt-px grid size-4.5 shrink-0 place-items-center rounded-[5px] bg-paper text-white ring-1 ring-edge ring-inset transition-colors data-[state=checked]:bg-ink data-[state=checked]:ring-ink"
      >
        <RCheckbox.Indicator>
          <CheckIcon weight="bold" className="size-3" />
        </RCheckbox.Indicator>
      </RCheckbox.Root>
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

/** One of a few answers. The mark on the left says that only one can be chosen. */
export function ChoiceCard({
  name,
  checked,
  onChange,
  disabled = false,
  invalid = false,
  className,
  children,
}: {
  name: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label
      className={cx(
        'flex items-start gap-2.5 rounded-lg px-3 py-2.5 transition-[box-shadow,background-color] duration-150 ring-inset',
        // The black ring already marks a chosen card, so its focus is a soft halo around that.
        checked
          ? 'has-focus-visible:outline-4 has-focus-visible:outline-offset-0 has-focus-visible:outline-ink/20'
          : 'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink',
        checked ? 'bg-mist ring-2 ring-ink' : invalid ? 'ring-2 ring-stop' : 'ring-1 ring-edge/60',
        disabled ? 'opacity-60' : 'cursor-pointer hover:bg-mist',
        className,
      )}
    >
      <input
        type="radio"
        name={name}
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <span
        aria-hidden
        className={cx(
          'mt-0.5 size-4 shrink-0 rounded-full bg-paper transition-[box-shadow] duration-150 ring-inset',
          checked ? 'ring-5 ring-ink' : 'ring-[1.5px] ring-edge',
        )}
      />
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
}

/** A count in a box as high as a field, for a row of related counts. */
export function CountField({
  label,
  value,
  min,
  max,
  onChange,
  text,
  unit = label.toLowerCase(),
  hint,
  row = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** The value with its unit, such as "4 days". */
  text?: string;
  /** What there is more or fewer of, for the names of the buttons. */
  unit?: string;
  hint?: string;
  /** The label beside the buttons, for a list of several. */
  row?: boolean;
}) {
  const step =
    'grid h-full min-w-8 flex-1 place-items-center rounded-md text-ink transition-colors hover:bg-well active:bg-rule focus-visible:-outline-offset-2 aria-disabled:cursor-default aria-disabled:bg-transparent aria-disabled:text-edge/60';
  return (
    <div
      role="group"
      aria-label={label}
      className={cx(
        'flex min-w-0',
        row ? 'items-center justify-between gap-3' : 'flex-col gap-1.5',
      )}
    >
      <span className={cx(row ? 'font-semibold' : 'text-sm font-semibold')}>
        {label}
        {hint && <span className="block text-sm font-normal text-slate">{hint}</span>}
      </span>
      <div
        className={cx(
          row && 'w-30 shrink-0',
          'flex h-10 items-center justify-between rounded-md bg-paper ring-1 ring-edge ring-inset',
        )}
      >
        <button
          type="button"
          className={step}
          // Not `disabled`, which would take the focus away at the last step.
          aria-disabled={value <= min}
          onClick={() => value > min && onChange(value - 1)}
          aria-label={`Fewer ${unit}`}
        >
          <MinusIcon weight="bold" className="size-3.5" />
        </button>
        <output className="min-w-4 text-center font-semibold whitespace-nowrap" aria-live="polite">
          {text ?? value}
        </output>
        <button
          type="button"
          className={step}
          aria-disabled={value >= max}
          onClick={() => value < max && onChange(value + 1)}
          aria-label={`More ${unit}`}
        >
          <PlusIcon weight="bold" className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

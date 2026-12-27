import { CheckIcon, MinusIcon, PlusIcon, WarningCircleIcon } from '@phosphor-icons/react';
import { Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cx } from './cx.js';

const control =
  'w-full rounded-md bg-mist text-ink ring-1 ring-inset ring-rule placeholder:text-slate ' +
  'transition-[box-shadow,background-color] duration-150 focus:outline-none focus:ring-2 focus:ring-ink focus:bg-paper ' +
  'aria-invalid:ring-2 aria-invalid:ring-stop disabled:bg-well disabled:text-slate';

export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input className={cx(control, 'h-12 px-4', className)} {...rest} />;
}
export function Textarea({ className, ...rest }: ComponentProps<'textarea'>) {
  return <textarea className={cx(control, 'min-h-22 px-4 py-3', className)} {...rest} />;
}
export function Select({ className, children, ...rest }: ComponentProps<'select'>) {
  return (
    <select
      className={cx(
        control,
        'h-12 appearance-none bg-[url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2016%2016%27%20fill=%27none%27%20stroke=%27%2317181c%27%20stroke-width=%271.8%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3E%3Cpath%20d=%27m4%206%204%204%204-4%27/%3E%3C/svg%3E")] bg-[length:16px] bg-[position:right_14px_center] bg-no-repeat pr-10 pl-4',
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
  optional = false,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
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
    </div>
  );
}

export function Stepper({
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const step =
    'hit grid size-9 place-items-center rounded-full bg-well transition-colors hover:bg-rule disabled:opacity-35 disabled:pointer-events-none';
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
          onClick={() => onChange(value - 1)}
          aria-label={`Fewer ${label.toLowerCase()}`}
        >
          <MinusIcon weight="bold" />
        </button>
        <output className="display w-9 text-center text-xl" aria-live="polite">
          {value}
        </output>
        <button
          type="button"
          className={step}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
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
        className="hit mt-0.5 h-6.5 w-11 shrink-0 rounded-full bg-edge transition-colors duration-150 disabled:opacity-45 data-[state=checked]:bg-ink"
      >
        <RSwitch.Thumb className="block size-5 translate-x-[3px] rounded-full bg-white transition-transform duration-150 ease-settle data-[state=checked]:translate-x-[21px]" />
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
        className="hit mt-px grid size-5 shrink-0 place-items-center rounded-[6px] bg-paper text-white ring-1 ring-edge ring-inset transition-colors data-[state=checked]:bg-ink data-[state=checked]:ring-ink"
      >
        <RCheckbox.Indicator>
          <CheckIcon weight="bold" className="size-3.5" />
        </RCheckbox.Indicator>
      </RCheckbox.Root>
      <label htmlFor={id}>{label}</label>
    </div>
  );
}

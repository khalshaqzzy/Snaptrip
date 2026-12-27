import { useId, useState, type ReactNode } from 'react';
import { cx } from './cx.js';
import { Input } from './fields.js';

export interface Suggestion {
  value: string;
  detail?: string;
  art?: ReactNode;
}

/** A text field that suggests known answers and accepts any other. */
export function Combobox({
  value,
  onChange,
  options,
  start,
  waits = false,
  className,
  inputClassName,
  ...rest
}: {
  value: string;
  onChange: (value: string) => void;
  options: readonly Suggestion[];
  /** Shown inside the field, before the text. */
  start?: ReactNode;
  /** Suggests nothing before the first letter, because the page shows the same answers itself. */
  waits?: boolean;
  className?: string;
  inputClassName?: string;
  id: string;
  placeholder?: string;
  maxLength?: number;
  autoFocus?: boolean;
  'aria-describedby': string | undefined;
  'aria-invalid': true | undefined;
}) {
  const list = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const typed = value.trim().toLowerCase();
  const exact = options.some((o) => o.value.toLowerCase() === typed);
  // A settled answer does not narrow the list down to itself.
  const matches =
    typed && !exact
      ? options.filter((o) => `${o.value} ${o.detail ?? ''}`.toLowerCase().includes(typed))
      : options;
  const shown = open && matches.length > 0;
  const pick = (option: Suggestion) => {
    onChange(option.value);
    setOpen(false);
    setActive(-1);
  };
  return (
    <div className={cx('relative', className)}>
      {start && (
        <span aria-hidden className="absolute inset-y-0 left-1.5 z-1 flex items-center">
          {start}
        </span>
      )}
      <Input
        {...rest}
        role="combobox"
        aria-expanded={shown}
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `${list}-${active}` : undefined}
        autoComplete="off"
        value={value}
        className={cx(start !== undefined && 'pl-13', inputClassName)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(!waits || e.target.value.trim() !== '');
          setActive(-1);
        }}
        onClick={() => setOpen(!waits || typed !== '')}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const next = shown ? active + (e.key === 'ArrowDown' ? 1 : -1) : 0;
            setOpen(true);
            setActive((next + matches.length) % Math.max(1, matches.length));
          } else if (e.key === 'Enter' && shown && matches[active]) {
            e.preventDefault();
            pick(matches[active]);
          } else if (e.key === 'Escape' && shown) {
            e.preventDefault();
            setOpen(false);
          }
        }}
      />
      {shown && (
        <ul
          id={list}
          role="listbox"
          aria-label="Suggestions"
          className="absolute inset-x-0 top-full z-20 mt-1.5 max-h-76 origin-top animate-pop overflow-y-auto overscroll-contain rounded-lg bg-paper p-1.5 shadow-float"
        >
          {matches.map((o, i) => (
            <li
              key={o.value}
              id={`${list}-${i}`}
              role="option"
              aria-selected={o.value.toLowerCase() === typed}
              // Pressing keeps the focus in the field, so the list does not close before the click.
              onPointerDown={(e) => e.preventDefault()}
              onPointerMove={() => active !== i && setActive(i)}
              onClick={() => pick(o)}
              ref={(el) => {
                if (el && i === active) el.scrollIntoView({ block: 'nearest' });
              }}
              className={cx(
                'flex min-h-9 cursor-pointer items-center gap-2.5 rounded-sm px-2 py-1 pointer-coarse:min-h-11',
                i === active && 'bg-well',
              )}
            >
              {o.art}
              <span className="min-w-0 flex-1 truncate font-medium">{o.value}</span>
              {o.detail && <span className="shrink-0 text-sm text-slate">{o.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

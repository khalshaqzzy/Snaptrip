import { CalendarBlankIcon, CaretDownIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { addDays, dateSpan, shortSpan } from '../lib/format.js';
import { Button } from './button.js';
import { TripCalendar } from './calendar.js';
import { cx } from './cx.js';
import { Field } from './fields.js';
import { Fit } from './fit.js';
import { Picker } from './overlay.js';

/** A field that opens a picker instead of a keyboard. */
export const opener =
  'flex h-10 w-full pointer-coarse:h-11 items-center gap-2 rounded-md bg-paper px-3 text-left ring-1 ring-edge transition-[box-shadow] duration-150 ring-inset hover:ring-slate aria-expanded:ring-2 aria-expanded:ring-ink aria-invalid:ring-2 aria-invalid:ring-stop';

/** When a trip is: its first day is chosen, and the days after it follow from its length. */
export function WhenField({
  start,
  days,
  near = null,
  min,
  empty,
  clear,
  hint,
  error,
  foot = false,
  next,
  onChange,
}: {
  /** Empty while no day is chosen. */
  start: string;
  days: number;
  near?: string | null;
  min: string;
  /** What the field says without a day. */
  empty: string;
  /** Takes the day away again, where a trip can be without one. */
  clear?: string;
  hint?: string | undefined;
  error?: string | undefined;
  foot?: boolean;
  /** Name of the field that leads here with Enter. */
  next?: string;
  onChange: (start: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const last = start && addDays(start, days - 1);
  const text = start ? dateSpan(start, last) : empty;
  return (
    <Field label="When" hint={hint} error={error}>
      {(p) => (
        <Picker
          open={open}
          onOpenChange={setOpen}
          label="Choose the first day"
          foot={foot}
          trigger={
            <button
              {...p}
              data-next={next}
              type="button"
              aria-label={`When: ${text}`}
              className={opener}
            >
              <CalendarBlankIcon
                className="size-4 shrink-0 text-slate max-[24rem]:hidden"
                aria-hidden
              />
              <Fit
                texts={start ? [text, shortSpan(start, last)] : [text]}
                className={cx('flex-1', !start && 'text-slate')}
              />
              <CaretDownIcon weight="bold" className="size-3 shrink-0 text-slate" aria-hidden />
            </button>
          }
          {...(clear && {
            actions: (size) => (
              <Button
                size={size}
                variant="quiet"
                disabled={!start}
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
              >
                {clear}
              </Button>
            ),
          })}
        >
          <TripCalendar
            start={start || null}
            near={near}
            days={days}
            min={min}
            onPick={(date) => onChange(date)}
          />
        </Picker>
      )}
    </Field>
  );
}

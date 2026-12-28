import { CaretDownIcon, UsersIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { plural } from '../lib/format.js';
import { CountField, Field } from './fields.js';
import { Fit } from './fit.js';
import { Picker } from './overlay.js';
import { opener } from './when.js';

interface Party {
  adults: number;
  children: number;
  infants: number;
}

/** One field for the whole group. Most trips never have to open it. */
export function WhoField({
  value: { adults, children, infants },
  foot = false,
  className,
  onChange,
}: {
  value: Party;
  foot?: boolean;
  className?: string;
  onChange: (patch: Partial<Party>) => void;
}) {
  const [open, setOpen] = useState(false);
  const text = [
    plural(adults, 'adult'),
    children > 0 && plural(children, 'child', 'children'),
    infants > 0 && plural(infants, 'infant'),
  ]
    .filter(Boolean)
    .join(', ');
  const all = plural(adults + children + infants, 'person', 'people');
  return (
    <Field label="Who" className={className}>
      {(p) => (
        <Picker
          open={open}
          onOpenChange={setOpen}
          label="Who is going"
          align="end"
          foot={foot}
          trigger={
            <button
              id={p.id}
              type="button"
              aria-label={`Who: ${children || infants ? `${all}, ` : ''}${text}`}
              className={opener}
            >
              <UsersIcon className="size-4 shrink-0 text-slate max-[24rem]:hidden" aria-hidden />
              <Fit texts={[text, all]} className="flex-1" />
              <CaretDownIcon weight="bold" className="size-3 shrink-0 text-slate" aria-hidden />
            </button>
          }
        >
          <CountField
            row
            label="Adults"
            hint="12 and older"
            min={1}
            max={9}
            value={adults}
            onChange={(adults) => onChange({ adults })}
          />
          <CountField
            row
            label="Children"
            hint="2 to 11"
            min={0}
            max={8}
            value={children}
            onChange={(children) => onChange({ children })}
          />
          <CountField
            row
            label="Infants"
            hint="Under 2, on a lap"
            min={0}
            max={4}
            value={infants}
            onChange={(infants) => onChange({ infants })}
          />
        </Picker>
      )}
    </Field>
  );
}

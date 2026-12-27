import { useState } from 'react';
import { formatIdr } from '../../lib/format.js';
import { Button } from '../../ui/button.js';
import { Field, Input } from '../../ui/fields.js';
import { budgetOf } from './draft.js';

/** An amount the way travelers write it. It is only wrong once it is finished. */
export function BudgetField({
  value,
  people,
  hint,
  placeholder,
  optional = false,
  tried = false,
  onChange,
}: {
  value: string;
  people: number;
  /** Said while there is no amount yet. */
  hint?: string | undefined;
  placeholder: string;
  optional?: boolean;
  /** The form was sent with it, so what is wrong with it is said while it is corrected too. */
  tried?: boolean;
  onChange: (value: string) => void;
}) {
  const [typing, setTyping] = useState(false);
  const { idr, suggestion, error } = budgetOf(value, people);
  const each = idr !== null && people > 1 && `${formatIdr(Math.round(idr / people))} per person`;
  return (
    <Field
      label="Budget for everyone"
      optional={optional}
      error={typing && !tried ? undefined : error}
      action={
        (tried || !typing) && suggestion ? (
          <Button size="sm" variant="soft" onClick={() => onChange(formatIdr(suggestion))}>
            Use {formatIdr(suggestion)}
          </Button>
        ) : undefined
      }
      hint={idr === null ? hint : each || formatIdr(idr)}
    >
      {(p) => (
        <Input
          {...p}
          inputMode="text"
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onFocus={() => setTyping(true)}
          onBlur={() => {
            setTyping(false);
            // "8,5jt" settles into the amount it stands for.
            if (idr !== null && !suggestion) onChange(formatIdr(idr));
          }}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

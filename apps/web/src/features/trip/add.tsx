import { itemsInDay, type ItemType, type TripOp } from '@snaptrip/shared';
import { MapPinIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { newId } from '../../lib/data/client.js';
import { addDays, dayMonth, minutes } from '../../lib/format.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { Field, Input, Select } from '../../ui/fields.js';
import { Obj, type ObjectName } from '../../ui/objects.js';
import { Dialog } from '../../ui/overlay.js';
import { closeDialog, setDesk, useDesk, useTrip } from './context.js';
import { PlaceResults } from './place.js';
import { dayNumber } from './when.js';

const TYPES: { value: ItemType; label: string; object: ObjectName }[] = [
  { value: 'activity', label: 'Activity', object: 'camera' },
  { value: 'food', label: 'Food', object: 'bowl' },
  { value: 'stay', label: 'Stay', object: 'bed' },
  { value: 'transfer', label: 'Transfer', object: 'car' },
  { value: 'note', label: 'Note', object: 'notes' },
];

/** A name that was typed and not added yet. Closing the form by accident does not lose it. */
let unfinished = { tripId: '', label: '' };

export function AddDialog() {
  const dialog = useDesk((s) => s.dialog);
  const open = dialog?.kind === 'add';
  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeDialog()} title="Add a stop">
      {open && <AddForm dayId={dialog.dayId} type={dialog.type ?? 'activity'} />}
    </Dialog>
  );
}

function AddForm({ dayId: initial, type: first }: { dayId: string | null; type: ItemType }) {
  const { id, doc, edit } = useTrip();
  const [type, setType] = useState<ItemType>(first);
  const [label, setLabel] = useState(unfinished.tripId === id ? unfinished.label : '');
  useEffect(() => void (unfinished = { tripId: id, label }), [id, label]);
  const leave = () => {
    closeDialog();
    setLabel('');
  };
  const [place, setPlace] = useState<{ id: string; name: string } | null>(null);
  const [searching, setSearching] = useState(true);
  const [dayId, setDayId] = useState(initial);
  const [time, setTime] = useState('');
  const [length, setLength] = useState(90);
  const [tried, setTried] = useState(false);
  const day = doc.days.find((d) => d.id === dayId);
  const timed = type !== 'note';
  const save = () => {
    if (!label.trim()) return setTried(true);
    const itemId = newId('item');
    const add: TripOp = {
      type: 'add_item',
      itemId,
      dayId,
      item: {
        type,
        label: label.trim(),
        ...(place && { placeId: place.id }),
        ...(timed && time && day && { startTime: time }),
        ...(timed && type !== 'stay' && { durationMin: length }),
        ...(type === 'stay' &&
          day && { startDate: day.date, endDate: addDays(day.date, 1), durationMin: 30 }),
      },
    };
    // Adding with a time puts the stop where it happens, not at the end.
    const after =
      time && day
        ? (itemsInDay(doc, dayId)
            .filter((i) => i.startTime !== null && i.startTime <= time)
            .at(-1)?.id ?? null)
        : undefined;
    const op = after === undefined ? add : { ...add, afterItemId: after };
    if (!edit([op], `Added ${label.trim()}`)) return;
    leave();
    setDesk({ view: 'plan', day: dayNumber(doc, dayId), open: null });
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div role="radiogroup" aria-label="Kind of stop" className="grid grid-cols-5 gap-1.5">
        {TYPES.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={type === t.value}
            onClick={() => setType(t.value)}
            className={cx(
              'flex flex-col items-center gap-1 rounded-lg py-2 text-xs font-semibold transition-shadow',
              type === t.value ? 'ring-2 ring-ink ring-inset' : 'shadow-card hover:bg-mist',
            )}
          >
            <Obj name={t.object} className="size-8" />
            {t.label}
          </button>
        ))}
      </div>
      <Field label="Name" error={tried && !label.trim() ? 'Give the stop a name' : undefined}>
        {(p) => (
          <Input
            {...p}
            autoFocus
            onFocus={(e) => e.target.select()}
            placeholder={type === 'food' ? 'Lunch at the market' : 'Sunset at the temple'}
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              setSearching(true);
            }}
          />
        )}
      </Field>
      {type !== 'note' &&
        (place ? (
          <p className="-mt-2 flex items-center gap-1.5 text-sm">
            <MapPinIcon weight="fill" className="text-ok" aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              {place.name}, from <span translate="no">Google Maps</span>
            </span>
            <IconButton label="Remove the place" size="sm" onClick={() => setPlace(null)}>
              <XIcon />
            </IconButton>
          </p>
        ) : (
          searching && (
            <div className="-mt-2">
              <PlaceResults
                query={label}
                onPick={(id, name) => {
                  setPlace({ id, name });
                  setSearching(false);
                }}
              />
            </div>
          )
        ))}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Day" className="max-sm:col-span-2">
          {(p) => (
            <Select {...p} value={dayId ?? ''} onChange={(e) => setDayId(e.target.value || null)}>
              {doc.days.map((d, i) => (
                <option key={d.id} value={d.id}>
                  Day {i + 1}, {dayMonth(d.date)}
                </option>
              ))}
              <option value="">Ideas, without a day</option>
            </Select>
          )}
        </Field>
        {timed && dayId !== null && (
          <Field label={type === 'stay' ? 'Check-in' : 'Starts'} optional>
            {(p) => (
              <Input {...p} type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            )}
          </Field>
        )}
        {timed && type !== 'stay' && (
          <Field label="Takes">
            {(p) => (
              <Select {...p} value={length} onChange={(e) => setLength(Number(e.target.value))}>
                {[30, 45, 60, 90, 120, 180, 240, 360].map((m) => (
                  <option key={m} value={m}>
                    {minutes(m)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onClick={leave}>
          Cancel
        </Button>
        <Button type="submit">Add stop</Button>
      </div>
    </form>
  );
}

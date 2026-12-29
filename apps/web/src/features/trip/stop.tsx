import {
  bookingOf,
  hoursAt,
  isBooked,
  itemDurationMin,
  itemStart,
  retimeOps,
  roomsOf,
  type HoursState,
  type Item,
  type TripOp,
} from '@snaptrip/shared';
import {
  ArrowDownIcon,
  ArrowSquareOutIcon,
  ArrowUpIcon,
  CalendarBlankIcon,
  CopyIcon,
  DotsSixVerticalIcon,
  DotsThreeIcon,
  LockSimpleIcon,
  LockSimpleOpenIcon,
  PaperclipIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useState, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { dayMonth, minutes, priceText, shortIdr, weekday } from '../../lib/format.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { StopNumber } from '../../ui/day.js';
import { Input, Select, Textarea } from '../../ui/fields.js';
import { Koper } from '../../ui/koper.js';
import { followInto, Reveal } from '../../ui/motion.js';
import { ObjTile, objectFor } from '../../ui/objects.js';
import { Menu, MenuItem, MenuRule, MenuSub } from '../../ui/overlay.js';
import { openDialog, setDesk, useDesk, useTrip } from './context.js';
import { askKoper } from './ask.js';
import { FindingLine, stopFindings } from './findings.js';
import { copyStop, removeStop, useMove } from './move.js';
import { timeText } from './when.js';
import { PlaceSearch } from './place.js';
import { PriceButton, sourceText, STATUS_LABELS, wrongFareOf } from './price.js';
import { placeMapsLink } from './rides.js';

const HOURS: Record<HoursState, string> = {
  open: 'Open when you arrive',
  closes_soon: 'Closes within 30 min of your arrival',
  closed: 'Closed when you arrive',
  after_close: 'Closes before you arrive',
  unverified: 'Opening hours not verified',
};

/** One stop of the plan. Its details open in place. */
export function Stop({
  item,
  number,
  handle,
  lifted = false,
  quiet = false,
}: {
  item: Item;
  number?: number | undefined;
  /** Drag listeners. A mouse drags the row at once, a finger after a short hold. */
  handle?: HTMLAttributes<HTMLElement> | undefined;
  lifted?: boolean;
  /** Something is being dragged over it, which is no pointing at this one. */
  quiet?: boolean;
}) {
  const { doc, live, findings } = useTrip();
  const open = useDesk((s) => s.open === item.id) && !lifted;
  const hinted = useDesk((s) => s.hint === item.id) && !quiet;
  const fresh = useDesk((s) => s.fresh.includes(item.id));
  const move = useMove(item);
  const booking = bookingOf(doc, item);
  const day = doc.days.find((d) => d.id === item.dayId);
  const problems = stopFindings(findings, item.id);
  const start = itemStart(item);
  const place = item.placeId ? live.places[item.placeId] : undefined;
  const hours = place && start !== null ? hoursAt(place, start, item.startZone) : null;
  const toggle = () => {
    setDesk({ open: open ? null : item.id });
    if (!open) followInto(`stop-${item.id}`);
  };
  // A round trip has one price, shown on its first flight.
  const shared =
    booking !== null &&
    Object.values(doc.items).some(
      (i) => i.bookingId === booking.id && i.id !== item.id && (itemStart(i) ?? 0) < (start ?? 0),
    );

  const onKeyDown = (e: KeyboardEvent) => {
    if (!e.altKey) return;
    const act = {
      ArrowUp: move.up,
      ArrowDown: move.down,
      ArrowLeft: move.previousDay,
      ArrowRight: move.nextDay,
    }[e.key];
    if (!act) return;
    e.preventDefault();
    act();
  };

  if (item.type === 'note') {
    return (
      <div
        id={`stop-${item.id}`}
        className="flex items-start gap-2 rounded-lg bg-white/60 py-1.5 pr-1 pl-3"
      >
        <p className="min-w-0 flex-1 py-1 text-sm">
          {item.label}
          {item.notes && <span className="block text-ink/75">{item.notes}</span>}
        </p>
        <StopMenu item={item} />
      </div>
    );
  }
  const price = booking?.amountIdr ?? null;
  const rooms = roomsOf(doc, item);
  const wrong = booking && wrongFareOf(doc, booking);
  return (
    <article
      id={`stop-${item.id}`}
      aria-label={item.label}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setDesk({ hint: item.id })}
      onPointerLeave={() => setDesk({ hint: null })}
      className={cx(
        'group/stop scroll-mt-36 scroll-mb-28 max-md:scroll-mb-38 rounded-lg bg-paper transition-[box-shadow,transform] duration-180 ease-settle hover:shadow-card',
        'has-[[data-toggle]:focus-visible]:outline-2 has-[[data-toggle]:focus-visible]:outline-offset-2 has-[[data-toggle]:focus-visible]:outline-ink',
        open && !lifted && 'shadow-raised ring-2 ring-deep',
        !open && hinted && !lifted && 'ring-2 ring-deep/75',
        lifted && 'rotate-1 shadow-lift',
        fresh && 'animate-point',
      )}
    >
      <div
        {...handle}
        className={cx(
          'flex items-center gap-2.5 p-1.5 pr-1',
          handle && 'select-none [-webkit-touch-callout:none]',
        )}
      >
        <span
          className={cx(
            'group relative shrink-0 rounded-md',
            handle && 'cursor-grab active:cursor-grabbing',
          )}
        >
          <ObjTile name={objectFor(item.label, item.type)} className="size-10 rounded-sm" />
          {handle && (
            <span
              aria-hidden
              className="absolute inset-0 grid place-items-center rounded-sm bg-tint/90 text-deep opacity-0 transition-opacity group-hover:opacity-100 pointer-coarse:hidden"
            >
              <DotsSixVerticalIcon weight="bold" className="size-5" />
            </span>
          )}
          {number !== undefined && (
            <StopNumber className="absolute -top-1 -left-1 ring-2 ring-paper">{number}</StopNumber>
          )}
        </span>
        <button
          type="button"
          data-toggle
          aria-expanded={open}
          onClick={toggle}
          onKeyDown={onKeyDown}
          onFocus={(e) => e.target.matches(':focus-visible') && setDesk({ hint: item.id })}
          onBlur={() => setDesk({ hint: null })}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight"
          className="min-w-0 flex-1 self-stretch rounded-sm text-left focus-visible:outline-none"
        >
          <span className="line-clamp-2 leading-4.5 font-semibold">
            {item.label.replaceAll(' → ', '\u00a0→\u00a0')}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate">
            <span className={cx(item.type !== 'stay' && 'whitespace-nowrap')}>
              {item.locked && (
                <LockSimpleIcon
                  weight="fill"
                  className="mr-1 mb-0.5 inline text-ink"
                  role="img"
                  aria-label="Locked"
                />
              )}
              {timeText(item, day?.date ?? null, doc) ??
                (item.dayId ? 'No time yet' : 'No day yet')}
              {/* What an estimate is made of. A booking says itself how many rooms it has. */}
              {item.type === 'stay' && !isBooked(booking) && rooms > 1 && `, ${rooms}\u00a0rooms`}
            </span>
            {hours === 'unverified' && item.type !== 'transfer' && item.type !== 'stay' && (
              <span className="max-sm:hidden">Hours not verified</span>
            )}
          </span>
        </button>
        {(price !== null || isBooked(booking)) && (
          <span className="shrink-0 text-right text-xs">
            {price !== null && !shared && (
              <span className="block font-semibold text-ink">
                <span className="max-[24rem]:hidden">{priceText(price)}</span>
                <span aria-hidden className="min-[24rem]:hidden">
                  {price === 0 ? 'Free' : shortIdr(price)}
                </span>
              </span>
            )}
            {wrong && !shared && <span className="block font-medium text-warn">{wrong}</span>}
            {/* Only what is settled is worth a word on every row. */}
            <span
              className={cx(
                'block font-medium',
                booking!.paymentStatus === 'paid'
                  ? 'text-ok'
                  : booking!.paymentStatus === 'unbooked'
                    ? !shared
                      ? 'sr-only'
                      : 'text-slate'
                    : 'text-warn',
              )}
            >
              {shared && booking!.paymentStatus === 'unbooked'
                ? 'Same booking'
                : STATUS_LABELS[booking!.paymentStatus]}
            </span>
          </span>
        )}
        {price === null &&
          !open &&
          !booking &&
          !lifted &&
          item.type !== 'flight' &&
          item.type !== 'stay' && (
            <PriceButton
              target={{ kind: 'item', item }}
              booking={null}
              className="text-xs text-signal opacity-0 group-hover/stop:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
            />
          )}
        <StopMenu item={item} />
      </div>
      {problems.map((d) => (
        <FindingLine key={d.id} finding={d} className="mx-1.5 mb-1.5" />
      ))}
      <Reveal open={open}>
        <Details item={item} hours={hours}>
          <div className="flex items-center gap-2">
            <span className="flex-1">
              <span className="font-semibold">Price</span>
              {booking && (
                <span className="block text-xs text-slate">
                  {sourceText(booking, live.now, doc)}
                </span>
              )}
            </span>
            <PriceButton
              target={{ kind: 'item', item }}
              booking={booking}
              className="flex h-9.5 items-center gap-2 rounded-md px-3 ring-1 ring-edge/45 ring-inset"
            >
              {price === null ? <span className="text-signal">Add price</span> : priceText(price)}
              <PencilSimpleIcon className="size-4 text-slate" aria-hidden />
            </PriceButton>
          </div>
        </Details>
      </Reveal>
    </article>
  );
}

const NOTE_HINT: Record<Item['type'], string> = {
  flight: 'Seats, baggage, terminal',
  stay: 'Late arrival, breakfast, who has the key',
  transfer: 'Where to meet the driver',
  food: 'What to order, a table outside',
  activity: 'Tickets, what to bring, best light',
  note: '',
};
const DURATIONS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480];

function Details({
  item,
  hours,
  children,
}: {
  item: Item;
  hours: HoursState | null;
  children: ReactNode;
}) {
  const { doc, live, edit } = useTrip();
  const booking = bookingOf(doc, item);
  const place = item.placeId ? live.places[item.placeId] : undefined;
  const duration = itemDurationMin(item);
  const update = (patch: Extract<TripOp, { type: 'update_item' }>['patch'], label: string) =>
    edit(retimeOps(doc, { type: 'update_item', itemId: item.id, patch }, live.now), label);
  const visit = item.type === 'activity' || item.type === 'food';
  const [noting, setNoting] = useState(false);
  return (
    <div
      className="flex flex-col gap-3 border-t border-rule p-3"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        setDesk({ open: null });
        document.querySelector<HTMLElement>(`#stop-${CSS.escape(item.id)} [data-toggle]`)?.focus();
      }}
    >
      <div className="flex flex-wrap gap-1.5 rounded-md bg-mist p-1.5">
        {visit && !item.locked && !isBooked(booking) && (
          <>
            {(['Cheaper', 'Closer', 'Indoor'] as const).map((wish) => (
              <Button
                key={wish}
                size="sm"
                variant="soft"
                onClick={() =>
                  askKoper(`Find a ${wish.toLowerCase()} alternative for ${item.label}`, {
                    dayId: item.dayId,
                    itemId: item.id,
                    send: true,
                  })
                }
              >
                {wish}
              </Button>
            ))}
          </>
        )}
        {item.type === 'stay' && !isBooked(booking) && (
          <Button
            size="sm"
            variant="soft"
            onClick={() => openDialog({ kind: 'stays', itemId: item.id })}
          >
            Compare stays
          </Button>
        )}
        {item.type === 'flight' && !isBooked(booking) && (
          <Button size="sm" variant="soft" onClick={() => openDialog({ kind: 'flights' })}>
            Compare flights
          </Button>
        )}
        {isBooked(booking) && !booking!.documentId && (
          <Button
            size="sm"
            variant="soft"
            icon={<PaperclipIcon weight="bold" />}
            onClick={() => openDialog({ kind: 'proof', itemId: item.id })}
          >
            Add the booking file
          </Button>
        )}
        {booking?.documentId && (
          <Button
            size="sm"
            variant="soft"
            icon={<PaperclipIcon weight="bold" />}
            onClick={() => openDialog({ kind: 'proof', proofId: booking.documentId! })}
          >
            Booking file
          </Button>
        )}
        {(item.type === 'flight' || item.type === 'stay') && !isBooked(booking) && (
          <Button
            size="sm"
            variant="soft"
            onClick={() => openDialog({ kind: 'book', itemId: item.id })}
          >
            Book
          </Button>
        )}
        <Button
          size="sm"
          variant="soft"
          icon={<Koper className="-ml-1 size-5" />}
          onClick={() => askKoper('', { dayId: item.dayId, itemId: item.id })}
        >
          Ask about this
        </Button>
        <Button
          size="sm"
          variant="soft"
          aria-pressed={item.locked}
          icon={item.locked ? <LockSimpleIcon weight="fill" /> : <LockSimpleOpenIcon />}
          onClick={() =>
            edit(
              [{ type: 'set_lock', itemId: item.id, locked: !item.locked }],
              `${item.locked ? 'Unlocked' : 'Locked'} ${item.label}`,
            )
          }
        >
          {item.locked ? 'Unlock' : 'Lock'}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_7.5rem_8rem]">
        <Labeled label="Name" className="max-sm:col-span-2">
          <Committed
            value={item.label}
            onCommit={(label) =>
              label.trim() && update({ label: label.trim() }, `Renamed ${item.label}`)
            }
          />
        </Labeled>
        <Labeled
          label={item.type === 'flight' ? 'Departs' : item.type === 'stay' ? 'Check-in' : 'Starts'}
        >
          <Committed
            type="time"
            value={item.startTime ?? ''}
            onCommit={(startTime) =>
              update({ startTime: startTime || null }, `Time of ${item.label}`)
            }
          />
        </Labeled>
        {item.type === 'flight' ? (
          <Labeled label="Arrives">
            <Committed
              type="time"
              value={item.endTime ?? ''}
              onCommit={(endTime) => update({ endTime: endTime || null }, `Time of ${item.label}`)}
            />
          </Labeled>
        ) : item.type === 'stay' ? (
          <Labeled label="Check-out">
            <Committed
              type="date"
              value={item.endDate ?? ''}
              min={item.startDate ?? undefined}
              onCommit={(endDate) =>
                update({ endDate: endDate || null }, `Check-out of ${item.label}`)
              }
            />
          </Labeled>
        ) : (
          <Labeled label="Takes">
            <Select
              value={duration ?? ''}
              onChange={(e) =>
                update(
                  // An end time would win over the new length.
                  { durationMin: Number(e.target.value) || null, endTime: null, endDate: null },
                  `Length of ${item.label}`,
                )
              }
            >
              <option value="">Not set</option>
              {[...new Set([...DURATIONS, ...(duration ? [duration] : [])])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <option key={m} value={m}>
                    {minutes(m)}
                  </option>
                ))}
            </Select>
          </Labeled>
        )}
      </div>

      {(visit || item.type === 'stay') && !item.placeId && <PlaceSearch item={item} />}
      {place?.displayName && (item.type !== 'stay' || place.displayName !== item.label) && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
          <p className="min-w-0">
            <span className="font-semibold">{place.displayName}</span>
            <span className="text-slate">
              {hours && item.type !== 'stay' && `. ${HOURS[hours]}`}
              {place.rating !== null && `. Rated ${place.rating.toFixed(1)}`}. From{' '}
              <span translate="no">Google Maps</span>
            </span>
          </p>
          <a
            href={placeMapsLink(doc, item, place.displayName)}
            target="_blank"
            rel="noreferrer"
            className="hit inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-signal hover:underline"
          >
            Open in Google Maps
            <ArrowSquareOutIcon aria-hidden />
          </a>
        </div>
      )}
      {children}
      {item.notes || noting ? (
        <Labeled label="Note">
          <Committed
            multiline
            autoFocus={noting}
            value={item.notes}
            placeholder={NOTE_HINT[item.type]}
            onCommit={(notes) => update({ notes }, `Note on ${item.label}`)}
          />
        </Labeled>
      ) : (
        <button
          type="button"
          onClick={() => setNoting(true)}
          className="hit flex items-center gap-1.5 self-start rounded-sm text-sm font-semibold text-signal hover:underline"
        >
          <PlusIcon weight="bold" aria-hidden />
          Add a note
        </button>
      )}
    </div>
  );
}

function Labeled({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label className={cx('flex min-w-0 flex-col gap-1 text-xs font-medium text-slate', className)}>
      {label}
      {children}
    </label>
  );
}

/** Saves on Enter or when you leave the field; Escape puts the old text back. */
function Committed({
  value,
  onCommit,
  multiline = false,
  ...rest
}: {
  value: string;
  onCommit: (value: string) => void;
  multiline?: boolean;
  type?: string;
  min?: string | undefined;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  const shared = {
    value: draft ?? value,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: commit,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Escape' && draft !== null && draft !== value) {
        e.preventDefault();
        setDraft(null);
      }
      if (e.key === 'Enter' && (!multiline || e.metaKey || e.ctrlKey)) commit();
    },
  };
  return multiline ? (
    <Textarea {...rest} {...shared} className="min-h-14 py-2 text-ink" />
  ) : (
    <Input {...rest} {...shared} className="h-9 px-2.5 text-ink" />
  );
}

function StopMenu({ item }: { item: Item }) {
  const trip = useTrip();
  const { doc } = trip;
  const move = useMove(item);
  return (
    <Menu
      trigger={
        <IconButton label={`More for ${item.label}`} size="sm">
          <DotsThreeIcon weight="bold" />
        </IconButton>
      }
    >
      {item.dayId !== null && (
        <>
          <MenuItem icon={<ArrowUpIcon />} disabled={!move.up} onSelect={() => move.up?.()}>
            Move up
          </MenuItem>
          <MenuItem icon={<ArrowDownIcon />} disabled={!move.down} onSelect={() => move.down?.()}>
            Move down
          </MenuItem>
        </>
      )}
      <MenuSub icon={<CalendarBlankIcon />} label="Move to day">
        {doc.days.map((d, i) => (
          <MenuItem key={d.id} disabled={d.id === item.dayId} onSelect={() => move.toDay(d.id)}>
            Day {i + 1}
            <span className="ml-auto pl-3 font-normal text-slate">
              {weekday(d.date)} {dayMonth(d.date)}
            </span>
          </MenuItem>
        ))}
        {item.dayId !== null && (
          <>
            <MenuRule />
            <MenuItem onSelect={() => move.toDay(null)}>Ideas, without a day</MenuItem>
          </>
        )}
      </MenuSub>
      <MenuRule />
      {item.type !== 'note' && (
        <MenuItem
          icon={<PaperclipIcon />}
          onSelect={() => openDialog({ kind: 'proof', itemId: item.id })}
        >
          Attach a booking
        </MenuItem>
      )}
      {/* Nobody takes the same flight twice. */}
      {item.type !== 'flight' && (
        <MenuItem icon={<CopyIcon />} onSelect={() => copyStop(trip, item)}>
          Duplicate
        </MenuItem>
      )}
      <MenuItem icon={<TrashIcon />} danger onSelect={() => removeStop(trip, item)}>
        Delete
      </MenuItem>
    </Menu>
  );
}

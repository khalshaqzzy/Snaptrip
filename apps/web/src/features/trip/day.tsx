import {
  closestCenter,
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import {
  bookingOf,
  itemsInDay,
  travelDay,
  slotInDay,
  type Item,
  type ModePreference,
  type TripDocument,
} from '@snaptrip/shared';
import {
  CaretRightIcon,
  CheckIcon,
  CircleNotchIcon,
  DotsThreeIcon,
  PlusIcon,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { dayMonthLong, formatIdr, minutes, weekdayLong } from '../../lib/format.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { DayStrip, Facts, type Fact } from '../../ui/day.js';
import { useFlip } from '../../ui/flip.js';
import { Koper } from '../../ui/koper.js';
import { Reveal, useGrowth } from '../../ui/motion.js';
import { Obj, objectFor, objectsForDays } from '../../ui/objects.js';
import { Menu, MenuItem, MenuLabel, MenuRule } from '../../ui/overlay.js';
import { askKoper } from './ask.js';
import { numbered, openDialog, stripDays, setDesk, useDesk, useTrip } from './context.js';
import { dayFindings, FindingIcon, FindingLine, rideFinding } from './findings.js';
import { moveStop } from './move.js';
import { PlannedSoon } from './opening.js';
import { RideLine } from './ride.js';
import { MODES } from '../../lib/modes.js';
import { ridesOfDay, roadTime, unsettled } from './rides.js';
import { Stop } from './stop.js';
import { whyFlying } from './when.js';

function DragStop({ item, number }: { item: Item; number: number | undefined }) {
  const { active, setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: item.id,
  });
  return (
    <div
      ref={setNodeRef}
      className={cx('relative', isDragging && 'opacity-0')}
      style={{
        transform: transform ? `translate3d(0, ${Math.round(transform.y)}px, 0)` : undefined,
        transition,
      }}
    >
      <Stop item={item} number={number} handle={listeners} quiet={active !== null} />
    </div>
  );
}

const dayAt = (x: number, y: number): number | null => {
  const target = document
    .elementsFromPoint(x, y)
    .map((el) => el.closest<HTMLElement>('[data-day]'))
    .find(Boolean);
  return target ? Number(target.dataset.day) : null;
};
function pointer(event: Pick<DragMoveEvent | DragEndEvent, 'activatorEvent' | 'delta'>): {
  x: number;
  y: number;
} {
  const start = event.activatorEvent;
  const at = 'touches' in start ? (start as TouchEvent).touches[0]! : (start as MouseEvent);
  return { x: at.clientX + event.delta.x, y: at.clientY + event.delta.y };
}

export function DayPanel() {
  const trip = useTrip();
  const { live, findings, checking, planning, settling } = trip;
  const chosen = useDesk((s) => s.day);
  const [dragged, setDragged] = useState<{ id: string; doc: TripDocument } | null>(null);
  const [dropDay, setDropDay] = useState<number | null>(null);
  /** Where on the row it was picked up. */
  const grab = useRef({ x: 0, y: 0 });
  // The list holds still under the finger, even while Koper is changing the trip.
  const doc = dragged?.doc ?? trip.doc;
  const parked = itemsInDay(doc, null);
  const number = chosen === 0 && parked.length === 0 ? 1 : Math.min(chosen, doc.days.length);
  const day = number ? doc.days[number - 1] : undefined;
  const dayId = day?.id ?? null;
  const stops = useMemo(() => numbered(doc, dayId), [doc, dayId]);
  const rides = useMemo(() => {
    const all = dayId ? ridesOfDay(doc, live, dayId, checking) : [];
    return settling ? all.map(unsettled) : all;
  }, [doc, live, dayId, checking, settling]);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );
  const road = roadTime(rides);
  const spend = stops.reduce((sum, { item }) => {
    const booking = item.type === 'flight' || item.type === 'stay' ? null : bookingOf(doc, item);
    return sum + (booking?.amountIdr ?? 0);
  }, 0);
  // Stops that Koper adds while the traveler is watching come in one after the other.
  const known = useRef<Map<string, number> | null>(null);
  known.current ??= new Map(Object.keys(doc.items).map((id) => [id, -1]));
  let arriving = 0;
  for (const { item } of stops) {
    if (!known.current.has(item.id)) known.current.set(item.id, planning.size ? arriving++ : -1);
  }
  const visits = stops.filter(({ item }) => item.type !== 'note' && item.type !== 'stay').length;
  // A flight can take the whole day, so there is nothing to fill.
  const flight = number > 0 && visits === 1 ? travelDay(doc, number - 1) : null;
  const flying = flight && whyFlying(flight, number === 1);
  const list = useFlip<HTMLOListElement>(
    dayId ?? 'ideas',
    stops.map((s) => s.item.id),
    dragged !== null,
  );
  // Another day comes in from the side it is on. Ideas stand after the last day.
  const [turned, setTurned] = useState({ number, way: 0 });
  if (turned.number !== number) {
    setTurned({ number, way: (number || Infinity) > (turned.number || Infinity) ? 1 : -1 });
  }
  // What is wrong with another day is there with it. Only news about the open day opens up.
  const shownDay = useRef<number | null>(null);
  useEffect(() => void (shownDay.current = number), [number]);
  const working = planning.has(number);
  const facts: Fact[] = [
    ...(rides.length && !settling
      ? [
          {
            label: 'on the road',
            value: road.complete
              ? minutes(road.minutes)
              : road.minutes
                ? `${minutes(road.minutes)}+`
                : checking
                  ? 'Checking'
                  : 'Not known',
          },
        ]
      : []),
    ...(spend
      ? [{ label: dayId ? 'food and tickets' : 'not in your budget', value: formatIdr(spend) }]
      : []),
  ];

  const finish = (event: DragEndEvent) => {
    const { x, y } = pointer(event);
    const target = dayAt(x, y);
    setDragged(null);
    setDropDay(null);
    const item = trip.doc.items[String(event.active.id)];
    if (!item) return;
    if (target !== null && target !== number) {
      const to = target ? trip.doc.days[target - 1]?.id : null;
      if (to !== undefined) {
        moveStop(trip, item, to, to === null ? undefined : slotInDay(trip.doc, item.id, to));
      }
      return;
    }
    if (!event.over || event.over.id === item.id) return;
    const order = itemsInDay(trip.doc, dayId).map((i) => i.id);
    const from = order.indexOf(item.id);
    const over = order.indexOf(String(event.over.id));
    const rest = order.filter((id) => id !== item.id);
    const after =
      over > from ? String(event.over.id) : (rest[rest.indexOf(String(event.over.id)) - 1] ?? null);
    moveStop(trip, item, dayId, after);
  };
  const active = dragged ? doc.items[dragged.id] : undefined;
  const from = rides.find((r) => r.leg.kind === 'from_stay');
  const back = rides.find((r) => r.leg.kind === 'to_stay');
  const line = (ride: (typeof rides)[number] | undefined) =>
    ride && (
      <div className={cx('transition-opacity duration-150', dragged && 'opacity-30')}>
        <RideLine
          ride={ride}
          finding={rideFinding(findings, ride.leg.from.id, ride.leg.to.id)}
          told={rides.find((r) => r.problem === ride.problem) !== ride}
        />
      </div>
    );

  // The days below make room in step while Koper fills this one.
  const growth = useGrowth(settling || working);
  const object = number ? dayObject(doc, number) : 'bag';
  return (
    <DndContext
      sensors={sensors}
      accessibility={{
        announcements: {
          onDragStart: ({ active }) => `Picked up ${doc.items[String(active.id)]?.label}`,
          onDragOver: ({ over }) =>
            over && dropDay === null ? `At ${doc.items[String(over.id)]?.label}` : undefined,
          // The page says where it went.
          onDragEnd: () => undefined,
          onDragCancel: ({ active }) => `${doc.items[String(active.id)]?.label} stays where it was`,
        },
      }}
      collisionDetection={closestCenter}
      onDragStart={(e) => {
        const box = e.active.rect.current.initial;
        const row = document.getElementById(`stop-${String(e.active.id)}`)?.getBoundingClientRect();
        const { x, y } = pointer({ ...e, delta: { x: 0, y: 0 } });
        grab.current = { x: x - (row?.left ?? box?.left ?? 0), y: y - (row?.top ?? box?.top ?? 0) };
        setDragged({ id: String(e.active.id), doc: trip.doc });
        setDesk({ open: null, hint: null });
      }}
      onDragMove={(e) => {
        const { x, y } = pointer(e);
        const target = dayAt(x, y);
        setDropDay(target === number ? null : target);
      }}
      onDragEnd={finish}
      onDragCancel={() => {
        setDragged(null);
        setDropDay(null);
      }}
    >
      <section
        aria-label={number ? `Day ${number}` : 'Ideas'}
        className={cx(dayClass(number), 'tinted relative rounded-2xl p-2.5 text-deep sm:p-3')}
      >
        <div className="flex items-start gap-2 pb-2.5 pl-1">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2.5 text-sm font-medium">
              {number ? `Day ${number}` : 'Stops without a day'}
              {settling && !working && (
                <span role="status" className="flex animate-fade items-center gap-1.5 opacity-85">
                  <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden />
                  Checking travel times
                </span>
              )}
            </p>
            <h2 className="display text-xl sm:text-2xl">
              {day ? `${weekdayLong(day.date)}, ${dayMonthLong(day.date)}` : 'Ideas'}
            </h2>
          </div>
          {object && (
            <Obj key={number} name={object} className="-my-1 size-13 shrink-0 animate-land" />
          )}
          {day && <DayMenu dayId={day.id} number={number} />}
        </div>
        {(doc.days.length > 1 || itemsInDay(doc, null).length > 0) && (
          <DayStrip
            // Right under the header, whose edge is a pixel of its own.
            className="sticky top-[3.3125rem] z-20 rounded-lg bg-tint shadow-[0_1px_0_rgb(22_24_29/0.06)] md:top-[3.8125rem]"
            value={number}
            target={dropDay}
            onChange={(day) => setDesk({ day, open: null })}
            days={stripDays(doc, planning, findings)}
          />
        )}
        {day &&
          dayFindings(findings, day.id)
            .filter((d) => d.severity !== 'info')
            .map((d) => (
              <Reveal key={d.id} open appear={shownDay.current === number}>
                <FindingLine finding={d} className="mt-1.5 text-ink" />
              </Reveal>
            ))}
        <div ref={growth} className="flow-root">
          <div
            key={number}
            className={cx(
              'mt-1.5 text-ink',
              turned.way > 0 && 'animate-from-end',
              turned.way < 0 && 'animate-from-start',
            )}
          >
            {line(from)}
            <SortableContext
              items={stops.map((s) => s.item.id)}
              // Over another day the list holds still, so there is one place it can land.
              strategy={dropDay === null ? verticalListSortingStrategy : () => null}
            >
              <ol ref={list} className={cx('flex flex-col', !number && 'gap-1')}>
                {stops.map(({ item, number: n }) => {
                  const next = rides.find(
                    (r) => r.leg.kind === 'stop' && r.leg.from.id === item.id,
                  );
                  const order = known.current!.get(item.id) ?? -1;
                  return (
                    <li
                      key={item.id}
                      className={cx('relative', order >= 0 && 'animate-rise')}
                      style={order > 0 ? { animationDelay: `${order * 80}ms` } : undefined}
                      // It arrives once. A row that changes place would play it again.
                      onAnimationEnd={() => known.current!.set(item.id, -1)}
                    >
                      <DragStop item={item} number={n} />
                      {line(next) ?? (number ? <span className="block h-1" /> : null)}
                    </li>
                  );
                })}
              </ol>
            </SortableContext>
            {line(back)}
            {working && (
              <div
                role="status"
                aria-label={`Planning Day ${number}`}
                className="flex flex-col gap-1"
              >
                {[0, 1, 2].slice(Math.min(2, stops.length)).map((i) => (
                  <PlannedSoon key={i} />
                ))}
              </div>
            )}
            {(flying || (visits === 0 && !settling)) && number > 0 && !working && (
              <p className="px-1 pt-1 pb-2.5 font-medium text-deep">
                {flying
                  ? `${flying}, so this day stays free.`
                  : 'Nothing planned yet. Add a stop, or ask Koper to fill the day.'}
              </p>
            )}
          </div>
          <div className="mt-1.5 flex items-center gap-2 pl-0.5">
            {!working && (
              <Button
                variant="day"
                size="sm"
                icon={<PlusIcon weight="bold" />}
                data-add-stop=""
                onClick={() => openDialog({ kind: 'add', dayId })}
              >
                Add a stop
              </Button>
            )}
            {number > 0 && visits < 2 && !flying && !settling && !working && (
              <Button
                size="sm"
                variant="secondary"
                icon={<Koper className="-ml-1 size-5" />}
                onClick={() =>
                  askKoper(`Fill Day ${number} with stops that fit the trip`, { dayId, send: true })
                }
              >
                Fill this day
              </Button>
            )}
            {facts.length > 0 && visits >= 2 && (
              <Facts facts={facts} className="ml-auto pr-1 text-right" />
            )}
          </div>
        </div>
      </section>
      <div className="mt-2 flex flex-col gap-1.5">
        {/* What comes next follows the open day, and the days before it come after a word. */}
        {[...doc.days.keys()].slice(number).map((i) => (
          // A large screen has room for the whole trip. A phone shows the day that follows.
          <NextDay
            key={doc.days[i]!.id}
            number={i}
            className={cx(i !== number && 'max-lg:hidden')}
          />
        ))}
        {number > 1 && (
          <h3
            className={cx(
              'mt-1.5 pl-1 text-sm font-medium text-slate',
              number !== doc.days.length && 'max-lg:hidden',
            )}
          >
            Earlier
          </h3>
        )}
        {[...doc.days.keys()].slice(0, Math.max(0, number - 1)).map((i) => (
          <NextDay
            key={doc.days[i]!.id}
            number={i}
            className={cx(!(number === doc.days.length && i === number - 2) && 'max-lg:hidden')}
          />
        ))}
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2,0.8,0.2,1)' }}>
        {active && (
          <div className={dayClass(number)}>
            {dropDay === null ? (
              <Stop item={active} lifted />
            ) : (
              // Over the days it shrinks to a tag next to the pointer, so every day stays in view.
              <span
                className="flex w-max max-w-60 animate-fade items-center gap-2 rounded-lg bg-paper py-1.5 pr-3 pl-1.5 text-sm font-semibold shadow-lift"
                style={{
                  transform: `translate(${grab.current.x + 10}px, ${grab.current.y + 14}px)`,
                }}
              >
                <Obj name={objectFor(active.label, active.type)} className="size-6 shrink-0" />
                <span className="truncate">{active.label}</span>
              </span>
            )}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}

const dayObject = (doc: TripDocument, number: number) =>
  objectsForDays(doc.days.slice(0, number).map((d) => ({ stops: itemsInDay(doc, d.id) }))).at(-1);

/** Another day in short, so reading on is one press. */
function NextDay({ number, className }: { number: number; className: string }) {
  const { doc, findings, planning, settling } = useTrip();
  const day = doc.days[number];
  if (!day) return null;
  const check = findings.find((f) => f.dayId === day.id && f.severity !== 'info');
  const stops = itemsInDay(doc, day.id).filter((i) => i.type !== 'note' && i.type !== 'stay');
  const coming = planning.has(number + 1) || settling;
  const object = dayObject(doc, number + 1);
  return (
    <button
      type="button"
      onClick={() => {
        setDesk({ day: number + 1, open: null });
        document.getElementById('main')?.scrollIntoView();
      }}
      className={cx(
        dayClass(number + 1),
        className,
        'group flex w-full items-center gap-2.5 rounded-xl py-2 pr-3 pl-3.5 text-left text-deep transition-[transform,box-shadow] duration-180 ease-settle hover:-translate-y-0.5 hover:shadow-raised active:scale-[0.99]',
        // A free day is a gap in the plan, so it looks like one.
        stops.length || coming ? 'tinted' : 'border-[1.5px] border-dashed border-line/60 bg-paper',
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">
          Day {number + 1}, {weekdayLong(day.date)}
        </span>
        <span className="block truncate text-sm">
          {stops.map((i) => i.label).join(', ') ||
            (coming ? 'Koper is planning this day' : 'Nothing planned yet')}
        </span>
        {check && (
          <span className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-ink">
            <FindingIcon finding={check} />
            <span className="truncate">{check.message}</span>
          </span>
        )}
      </span>
      {object && <Obj name={object} className="size-9 shrink-0" />}
      <CaretRightIcon
        weight="bold"
        className="size-4 shrink-0 transition-transform duration-180 ease-settle group-hover:translate-x-0.5"
        aria-hidden
      />
    </button>
  );
}

function DayMenu({ dayId, number }: { dayId: string; number: number }) {
  const { doc, edit } = useTrip();
  const day = doc.days.find((d) => d.id === dayId)!;
  const options = ['AUTO', 'DRIVE', 'TRANSIT', 'TWO_WHEELER', 'WALK', 'BICYCLE'] as const;
  const current: ModePreference | null = day.transportMode;
  return (
    <Menu
      trigger={
        <IconButton label={`More for Day ${number}`} size="sm" className="hover:bg-white/50">
          <DotsThreeIcon weight="bold" />
        </IconButton>
      }
    >
      <MenuItem icon={<Koper className="size-5!" />} onSelect={() => askKoper('', { dayId })}>
        Ask about this day
      </MenuItem>
      <MenuRule />
      <MenuLabel>Getting around on Day {number}</MenuLabel>
      {[null, ...options].map((mode) => (
        <MenuItem
          key={mode ?? 'trip'}
          onSelect={() =>
            edit(
              [{ type: 'set_mode', target: { scope: 'day', dayId, mode } }],
              `Getting around on Day ${number}`,
            )
          }
        >
          {mode === null
            ? 'Same as the trip'
            : mode === 'AUTO'
              ? 'Best for each ride'
              : MODES[mode].label}
          {current === mode && <CheckIcon weight="bold" className="ml-auto" />}
        </MenuItem>
      ))}
    </Menu>
  );
}

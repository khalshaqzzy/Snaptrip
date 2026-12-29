import { CaretUpIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { dateSpan } from '../../lib/format.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { Reveal, Swap } from '../../ui/motion.js';
import { Obj } from '../../ui/objects.js';
import { focusHome } from '../../ui/overlay.js';
import { Rolling } from '../../ui/rolling.js';
import { askKoper } from './ask.js';
import { openDialog, useTrip, type Trip } from './context.js';
import { keepSettled, tasksOf, type Task } from './left.js';
import { dayNumber } from './when.js';

/** What each trip's list showed last, for when the panel was closed in between. */
const seen = new Map<string, Task[]>();

/** What is left before the trip can start, over the message box. It ticks itself off. */
export function LeftBar({ shown }: { shown: boolean }) {
  const trip = useTrip();
  const { doc, settling } = trip;
  const before = useRef<Task[]>(seen.get(trip.id) ?? []);
  const tasks = keepSettled(before.current, tasksOf(doc), doc);
  useEffect(() => {
    // The days of a first draft were never the traveler's to fill.
    before.current = settling ? [] : tasks;
    seen.set(trip.id, before.current);
  });
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [scrollable, setScrollable] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLUListElement>(null);
  const inside = useRef(false);
  const done = tasks.filter((t) => t.done).length;
  const next = tasks.find((t) => !t.done);
  // Nothing to celebrate about a trip that was finished before.
  const [begun, setBegun] = useState(false);
  if (next && !settling && !begun) setBegun(true);
  if (next && dismissed) setDismissed(false);
  // A button that did its work is gone, so the keyboard goes on with what is next.
  useEffect(() => {
    if (!inside.current || document.activeElement !== document.body) return;
    focusHome(bar.current);
  }, [done]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !open) return;
    const check = () => setScrollable(el.scrollHeight > el.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, tasks.length]);
  // While Koper works it steps aside, but it remembers what was open to see it settled.
  if (!shown || settling || !begun || !tasks.length || (!next && dismissed)) return null;
  return (
    <section
      ref={bar}
      data-home
      aria-label="Left for you"
      className="shrink-0 border-t border-rule bg-mist/60"
      onFocus={() => (inside.current = true)}
      onBlur={(e) => e.relatedTarget && (inside.current = false)}
    >
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cx(
            'flex min-h-10 min-w-0 flex-1 items-center gap-2 pl-3 text-left text-sm transition-colors hover:bg-well/60 focus-visible:-outline-offset-2 md:pl-4',
            next ? 'pr-3 md:pr-4' : 'pr-2',
          )}
        >
          <Ring part={done / tasks.length} />
          <span className={cx('shrink-0 font-semibold', !next && 'text-ok')}>
            {next ? 'Left for you' : 'All set'}
          </span>
          <span className="min-w-0 flex-1 truncate text-slate">
            {!open && <Swap>{next ? next.label : 'Everything is booked'}</Swap>}
          </span>
          <span className="shrink-0 text-slate">
            <Rolling>{`${done} of ${tasks.length}`}</Rolling>
          </span>
          <CaretUpIcon
            weight="bold"
            aria-hidden
            className={cx(
              'size-3 shrink-0 text-slate transition-transform duration-180',
              open && 'rotate-180',
            )}
          />
        </button>
        {!next && (
          <IconButton
            size="sm"
            label="Dismiss checklist"
            className="mr-1.5 text-slate hover:text-ink md:mr-2.5"
            onClick={() => setDismissed(true)}
          >
            <XIcon weight="bold" />
          </IconButton>
        )}
      </div>
      <Reveal open={open}>
        <ul
          ref={scroller}
          role={scrollable ? 'region' : undefined}
          aria-label={scrollable ? 'Tasks left for you' : undefined}
          tabIndex={scrollable ? 0 : undefined}
          className="max-h-[40dvh] overflow-y-auto px-2 pb-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink md:px-3"
        >
          {tasks.map((t) => (
            <Row key={t.id} task={t} next={t === next} trip={trip} />
          ))}
        </ul>
      </Reveal>
    </section>
  );
}

function Row({ task, next, trip }: { task: Task; next: boolean; trip: Trip }) {
  const { at, done } = task;
  const { doc } = trip;
  const main = {
    size: 'sm',
    variant: next ? 'primary' : 'soft',
    'data-home-first': next ? '' : undefined,
  } as const;
  const dates = doc.brief.dates.value;
  const fillDay = at.kind === 'fill' ? dayNumber(doc, at.dayId) : 0;
  return (
    <li className="flex min-h-10 items-center gap-2 rounded-lg px-1 text-sm">
      <Check done={done} />
      {fillDay > 0 ? (
        <span
          className={cx(
            dayClass(fillDay),
            'grid size-6 shrink-0 place-items-center rounded-xs bg-tint transition-opacity duration-280',
            done && 'opacity-45',
          )}
        >
          <Obj name={task.object} className="size-4.5" />
        </span>
      ) : (
        <Obj
          name={task.object}
          className={cx('size-6 shrink-0 transition-opacity duration-280', done && 'opacity-45')}
        />
      )}
      <span className="min-w-0 flex-1 leading-4.5">
        <span className={cx('font-medium transition-colors duration-280', done && 'text-slate')}>
          {done ? task.settled : task.label}
        </span>
        {at.kind === 'dates' && !done && dates && (
          <span className="block text-xs text-slate">
            {dateSpan(dates.startDate, dates.endDate)}
          </span>
        )}
      </span>
      {!done && at.kind === 'dates' && dates && (
        <span className="flex gap-1.5">
          <Button size="sm" variant="soft" onClick={() => openDialog({ kind: 'brief' })}>
            Change<span className="sr-only"> the dates</span>
          </Button>
          <Button
            {...main}
            onClick={() =>
              trip.edit([{ type: 'set_meta', patch: { dates: { value: dates } } }], 'Dates')
            }
          >
            Keep<span className="sr-only"> these dates</span>
          </Button>
        </span>
      )}
      {!done && at.kind === 'book' && (
        <Button {...main} onClick={() => openDialog({ kind: 'book', itemId: at.itemId })}>
          Book<span className="sr-only">{task.label.slice(4)}</span>
        </Button>
      )}
      {!done && at.kind === 'fill' && (
        <Button
          {...main}
          onClick={() =>
            askKoper(`Fill ${task.label.slice(5)} with stops that fit the trip`, {
              dayId: at.dayId,
              send: true,
            })
          }
        >
          Fill it<span className="sr-only">, {task.label.slice(5)}</span>
        </Button>
      )}
    </li>
  );
}

/** How far along, as a ring that closes. */
function Ring({ part }: { part: number }) {
  return (
    <svg viewBox="0 0 18 18" className="size-4.5 shrink-0 -rotate-90 fill-none" aria-hidden>
      <circle cx="9" cy="9" r="7" className="stroke-ink/12" strokeWidth="2.5" />
      <circle
        cx="9"
        cy="9"
        r="7"
        pathLength="1"
        strokeDasharray="1"
        strokeDashoffset={1 - part}
        strokeWidth="2.5"
        strokeLinecap="round"
        className={cx(
          'stroke-ok transition-[stroke-dashoffset] duration-420 ease-settle',
          part === 0 && 'opacity-0',
        )}
      />
    </svg>
  );
}

/** An empty circle that fills, with a check written into it. */
function Check({ done }: { done: boolean }) {
  return (
    <span
      className={cx(
        'grid size-4.5 shrink-0 place-items-center rounded-full ring-[1.5px] transition-[background-color,box-shadow] duration-180 ring-inset',
        done ? 'bg-ok ring-ok' : 'ring-edge',
      )}
    >
      {done && (
        <>
          <span className="sr-only">Done: </span>
          <svg viewBox="0 0 14 14" className="size-3 fill-none stroke-white" aria-hidden>
            <path
              d="m3 7.4 2.8 2.8L11.2 4"
              pathLength="1"
              strokeDasharray="1"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-draw"
            />
          </svg>
        </>
      )}
    </span>
  );
}

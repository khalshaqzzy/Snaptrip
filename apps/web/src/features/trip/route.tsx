import { bookingOf, itemsInDay, type TripDocument } from '@snaptrip/shared';
import { MinusIcon, WarningIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { plural, shortIdr } from '../../lib/format.js';
import { cx, dayClass } from '../../ui/cx.js';
import { Swap } from '../../ui/motion.js';
import { Obj, objectFor, objectsForDays, type ObjectName } from '../../ui/objects.js';
import { Rolling } from '../../ui/rolling.js';
import { useTrip } from './context.js';
import { routeOf, type RouteRow, type StepState, type Turn } from './turns.js';

/** Seconds since a run began, for as long as it goes on. */
export function Elapsed({ since }: { since: string }) {
  const began = Date.parse(since);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.floor((now - began) / 1000));
  // A computer that woke up an hour later would only show a strange number.
  if (seconds > 3599) return null;
  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <span aria-hidden className="shrink-0 text-sm font-medium text-slate">
      <Rolling>{text}</Rolling>
    </span>
  );
}

const QUIET_MS = 8000;
/** True after a while without news, so waiting does not look like a page that hangs. */
export function useQuiet(turn: Turn, working: boolean): boolean {
  const [quiet, setQuiet] = useState(false);
  const { steps, tools, text, version, offers } = turn;
  useEffect(() => {
    setQuiet(false);
    if (!working) return;
    const timer = setTimeout(() => setQuiet(true), QUIET_MS);
    return () => clearTimeout(timer);
    // A heartbeat only says that the connection is alive.
  }, [steps, tools, text, version, offers, working]);
  return quiet;
}

const STEP_OBJECTS: [RegExp, ObjectName][] = [
  [/brief|detail/i, 'notes'],
  [/flight/i, 'plane'],
  [/stay|hotel/i, 'bed'],
  [/budget|cost|price/i, 'wallet'],
  [/timing|route|travel|hour/i, 'map'],
];
const objectOf = (row: RouteRow, days: readonly (ObjectName | undefined)[]): ObjectName =>
  row.days
    ? (days[row.days[0] - 1] ?? 'map')
    : (STEP_OBJECTS.find(([is]) => is.test(row.label))?.[1] ?? objectFor(row.label));

/** What a planned day came to, from the plan itself. */
function dayText(doc: TripDocument, [from, to]: [number, number], working: boolean): string | null {
  const stops = doc.days
    .slice(from - 1, to)
    .flatMap((d) => itemsInDay(doc, d.id))
    .filter((i) => i.type !== 'note');
  // While Koper works, the step can be done before the trip with its stops has arrived.
  if (!stops.length) return working ? null : 'Free';
  const cost = stops.reduce(
    (sum, i) => sum + (i.type === 'flight' ? 0 : (bookingOf(doc, i)?.amountIdr ?? 0)),
    0,
  );
  return [plural(stops.length, 'stop'), cost > 0 && shortIdr(cost)].filter(Boolean).join(', ');
}

/** The colour of a step on the way: grey before the days, then the colour of each day. */
export const pathColor = ({ days }: RouteRow) =>
  days ? `var(--path-${((days[1] - 1) % 7) + 1})` : 'var(--path-0)';

/**
 * Koper's way through the plan. The line fills as it goes, in grey for the preparations and in the
 * colour of each day after that, up to the white dot where it is now.
 */
export function Route({ turn, working }: { turn: Turn; working: boolean }) {
  const { doc } = useTrip();
  const list = useRef<HTMLOListElement>(null);
  const rows = routeOf(turn);
  const objects = objectsForDays(doc.days.map((d) => ({ stops: itemsInDay(doc, d.id) })));
  const now = rows.findIndex((r) => ['active', 'stopped', 'failed'].includes(r.state));
  const done = rows.every((r) => r.state === 'done');
  const at =
    now >= 0 ? now : done ? rows.length - 1 : rows.findLastIndex((r) => r.state === 'done');

  // Rows grow with what they say, so the line follows what is on screen.
  const [marks, setMarks] = useState<{ top: number; height: number }[]>([]);
  useLayoutEffect(() => {
    const measure = () => {
      const next = [...(list.current?.children ?? [])].map((el) => ({
        top: (el as HTMLElement).offsetTop,
        height: (el as HTMLElement).offsetHeight,
      }));
      setMarks((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (list.current) {
      observer.observe(list.current);
      for (const row of list.current.children) observer.observe(row);
    }
    return () => observer.disconnect();
  }, [rows.length]);
  const middle = (i: number) => (marks[i] ? marks[i].top + 18 : 0);
  const end =
    done && !working ? (marks.at(-1)?.top ?? 0) + (marks.at(-1)?.height ?? 0) : middle(at);
  const active = marks[at];

  return (
    <div className="relative isolate rounded-xl bg-mist p-1.5">
      {/* The step under way stands on a card of its own, which moves along. */}
      <span
        aria-hidden
        className={cx(
          'absolute inset-x-1.5 top-1.5 -z-1 rounded-lg bg-paper shadow-card transition-[transform,height,opacity] duration-320 ease-settle',
          (!working || !active) && 'opacity-0',
        )}
        style={active && { height: active.height, transform: `translateY(${active.top}px)` }}
      />
      <span
        aria-hidden
        className="absolute top-3 bottom-3 left-4 w-2.5 overflow-hidden rounded-full bg-ink/8"
      />
      <span
        aria-hidden
        className="absolute top-3 left-4 w-2.5 overflow-hidden rounded-full transition-[height] duration-320 ease-settle"
        // The line starts 6 px below the list.
        style={{ height: Math.max(10, end - 6 + (done && !working ? -6 : 5)) }}
      >
        <span
          className="absolute inset-x-0 top-0"
          style={{
            height: (marks.at(-1)?.top ?? 0) + 24,
            background: `linear-gradient(${rows
              .map(
                (r, i) =>
                  `${i === rows.length - 1 ? 'var(--path-end)' : pathColor(r)} ${middle(i) - 6}px`,
              )
              .join(', ')})`,
          }}
        />
        {(working || !done) && (
          <span
            className={cx(
              'absolute bottom-0.5 left-0.5 size-1.5 rounded-full bg-white shadow-[0_0_0_1px_rgb(22_24_29/0.12)]',
              working && 'animate-beat',
            )}
          />
        )}
      </span>
      <ol ref={list} className="relative flex flex-col pl-8.5">
        {rows.map((row) => (
          <Row
            key={row.id}
            row={row}
            object={objectOf(row, objects)}
            detail={row.days && row.state === 'done' ? dayText(doc, row.days, working) : null}
          />
        ))}
      </ol>
    </div>
  );
}

const SPOKEN: Record<StepState, string> = {
  done: 'done',
  active: 'in progress',
  pending: 'to come',
  skipped: 'not planned',
  stopped: 'stopped',
  failed: 'failed',
};

function Row({
  row,
  object,
  detail,
}: {
  row: RouteRow;
  object: ObjectName;
  detail: string | null;
}) {
  const { state, tools } = row;
  const active = state === 'active';
  // What came out of the step, in the words of its last lookup.
  const said =
    detail ??
    (state === 'done' ? tools.findLast((t) => t.state !== 'running')?.text : null) ??
    (state === 'skipped' ? 'Not planned' : null) ??
    (state === 'stopped' ? 'Stopped here' : null) ??
    (state === 'failed' ? 'Did not finish' : null);
  return (
    <li
      className={cx(
        row.days && dayClass(row.days[0]),
        'flex min-h-9 items-start gap-2 py-1.5 pr-2.5 text-sm leading-6 transition-colors duration-180',
      )}
    >
      <Mark state={state} object={object} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span
            className={cx(
              'shrink-0 transition-colors duration-180',
              active ? 'font-semibold' : 'font-medium',
              state === 'pending' || state === 'skipped' ? 'text-slate' : 'text-ink',
            )}
          >
            {row.label}
            <span className="sr-only">, {SPOKEN[state]}</span>
          </span>
          {said && !active && (
            <Swap className="text-xs text-slate" key={said}>
              {said}
            </Swap>
          )}
        </p>
        {active && (
          <ul className="flex flex-col pb-0.5 text-xs leading-5 text-slate">
            {tools.length ? (
              tools.slice(-3).map((t) => (
                <li key={t.id} className="flex items-center gap-1.5">
                  <ToolDot state={t.state} />
                  <Swap className="truncate">{t.text}</Swap>
                </li>
              ))
            ) : (
              <li>{row.days ? 'Choosing stops that fit together' : 'Working on it'}</li>
            )}
          </ul>
        )}
      </div>
    </li>
  );
}

/** Empty, then a ring that turns, then the thing itself. */
function Mark({ state, object }: { state: StepState; object: ObjectName }) {
  const on = state === 'active' || state === 'done';
  return (
    <span aria-hidden className="relative grid size-6 shrink-0 place-items-center">
      <svg
        viewBox="0 0 24 24"
        className={cx(
          'absolute inset-0 fill-none stroke-edge transition-opacity duration-180',
          state !== 'pending' && 'opacity-0',
        )}
      >
        <circle cx="12" cy="12" r="6.25" strokeWidth="1.5" strokeDasharray="2.6 2.3" />
      </svg>
      <svg
        viewBox="0 0 24 24"
        className={cx(
          'absolute inset-0 fill-none transition-opacity duration-180',
          state === 'active' ? 'animate-spin' : 'opacity-0',
        )}
      >
        <circle cx="12" cy="12" r="11" className="stroke-ink/12" strokeWidth="1.75" />
        <path
          d="M12 1a11 11 0 0 1 11 11"
          className="stroke-ink"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </svg>
      {on && (
        <Obj
          name={object}
          className={cx(
            'animate-pop-center transition-[width,height] duration-180 ease-settle',
            state === 'active' ? 'size-4' : 'size-5.5',
          )}
        />
      )}
      {state === 'skipped' && <MinusIcon weight="bold" className="size-3 text-edge" />}
      {state === 'stopped' && <MinusIcon weight="bold" className="size-3.5 text-slate" />}
      {state === 'failed' && <WarningIcon weight="fill" className="size-4 text-stop" />}
    </span>
  );
}

/** A lookup under a step: a ring while it runs, then a check that draws itself. */
export function ToolDot({ state }: { state: 'running' | 'ok' | 'degraded' | 'failed' }) {
  const box = 'size-3.5 shrink-0';
  if (state === 'running') {
    return (
      <svg viewBox="0 0 14 14" className={cx(box, 'animate-spin fill-none')} aria-hidden>
        <circle cx="7" cy="7" r="5.25" className="stroke-ink/15" strokeWidth="1.5" />
        <path
          d="M7 1.75A5.25 5.25 0 0 1 12.25 7"
          className="stroke-ink"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (state === 'ok') {
    return (
      <svg viewBox="0 0 14 14" className={cx(box, 'fill-none')} aria-hidden>
        <path
          d="m3 7.4 2.8 2.8L11.2 4"
          pathLength="1"
          className="animate-draw stroke-ok"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="1"
        />
      </svg>
    );
  }
  return state === 'failed' ? (
    <XIcon weight="bold" className={cx(box, 'text-stop')} aria-hidden />
  ) : (
    <WarningIcon weight="fill" className={cx(box, 'text-warn')} aria-hidden />
  );
}

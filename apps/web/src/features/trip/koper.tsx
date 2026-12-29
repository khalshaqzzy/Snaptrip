import type { Approval, Diagnostic, RunScope } from '@snaptrip/shared';
import { bookingOf, isBooked, itemsInDay, previewOps, type TripDocument } from '@snaptrip/shared';
import {
  ArrowCounterClockwiseIcon,
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CaretDownIcon,
  CheckIcon,
  CircleNotchIcon,
  LockSimpleIcon,
  MinusIcon,
  PaperclipIcon,
  StopIcon,
  WarningIcon,
  XIcon,
} from '@phosphor-icons/react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { data, errorSentence, errorText, persist, queryClient } from '../../lib/data/client.js';
import { useSessionEnded } from '../../app/session.js';
import { useMediaQuery } from '../../lib/hooks.js';
import { formatIdr, minutes, plural, shortIdr, signedIdr, dateSpan } from '../../lib/format.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { LoadFailed, Skeleton } from '../../ui/feedback.js';
import { Input } from '../../ui/fields.js';
import { Koper, type KoperMood } from '../../ui/koper.js';
import { Reveal, Swap } from '../../ui/motion.js';
import { Obj, objectFor, ObjTile, type ObjectName } from '../../ui/objects.js';
import { Tag } from '../../ui/tag.js';
import { toast } from '../../ui/toast.js';
import { useCompose } from './ask.js';
import {
  ACTION,
  approvalTitle,
  approvedTitle,
  countText,
  dateEffects,
  differences,
  newDates,
  outcomeText,
  plannedText,
  tellingChanges,
  valueText,
} from './changes.js';
import { SignedOut } from '../account/gate.js';
import { openDialog, setDesk, showItem, useDesk, useTrip, type Trip } from './context.js';
import { DayDot } from './daydot.js';
import { clashesWith, fixRequest, FixButton } from './findings.js';
import { acceptTrip, rememberEdit, savedVersion, undo } from './edits.js';
import {
  adaptApproval,
  clearProblem,
  type Koper as KoperState,
  loadEarlier,
  markSeen,
  patchTurn,
  reconnect,
  resumeRun,
  sendMessage,
  stopRun,
  toUndo,
  asksToUndo,
  catchUp,
  changedElsewhere,
  undoTurn,
} from './runs.js';
import { LeftBar } from './leftbar.js';
import { isClear, replyIn } from './reply.js';
import { Elapsed, Route, ToolDot, useQuiet } from './route.js';
import { Answer } from './answer.js';
import { QuestionCard } from './questions.js';
import { ThoughtPanel } from './thought.js';
import { activity, askedOf, daysIn, isWorking, type Turn } from './turns.js';
import { dayNumber, daysToFill } from './when.js';

export function useApprovals() {
  const { id, doc } = useTrip();
  // Edits can make a proposal outdated, so it is read again for every version.
  return useQuery({
    queryKey: ['approvals', id, doc.version],
    queryFn: () => data().approvals.list({ tripId: id }),
    refetchOnWindowFocus: 'always',
    placeholderData: keepPreviousData,
  });
}
/** The proposal of a turn that still waits for the traveler. */
export const waiting = (turn: Turn | undefined, approvals: readonly Approval[] | undefined) =>
  approvals?.find((a) => a.status === 'pending' && turn?.approvals.some((t) => t.id === a.id));
/** The newest turn with a proposal that is still open, even when others came after it. */
export const openTurn = (turns: readonly Turn[], approvals: readonly Approval[] | undefined) =>
  turns.findLast((t) => waiting(t, approvals));

export function moodOf(koper: KoperState, asks: boolean): KoperMood {
  const last = koper.turns.at(-1);
  if (koper.lost) return 'worried';
  if (koper.active || koper.sending) return 'busy';
  if (asks) return 'asking';
  if (last?.end?.status === 'failed') return 'worried';
  return 'ready';
}

/** Koper beside the plan on wide screens, over it on smaller ones. */
export function KoperPanel({ koper }: { koper: KoperState }) {
  const trip = useTrip();
  const shown = useDesk((s) => s.koper);
  const { turns, active, sending } = koper;
  const last = turns.at(-1);
  const approvals = useApprovals().data;
  const open = openTurn(turns, approvals);
  const asks = Boolean(last?.question || open);

  const list = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const loadMore = async () => {
    if (loadingEarlier) return;
    const el = list.current;
    const prevHeight = el?.scrollHeight ?? 0;
    setLoadingEarlier(true);
    try {
      await loadEarlier(trip.id);
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - prevHeight;
      });
    } finally {
      setLoadingEarlier(false);
    }
  };
  // A reminder of what is on screen anyway would only repeat it.
  const [openInView, setOpenInView] = useState(true);
  const openId = open && open !== last ? open.run.id : null;
  useEffect(() => {
    const card = openId && document.getElementById(`turn-${openId}`);
    if (!card || !shown) return;
    const observer = new IntersectionObserver(([e]) => setOpenInView(e!.isIntersecting), {
      root: list.current,
      rootMargin: '-48px 0px',
    });
    observer.observe(card);
    return () => observer.disconnect();
  }, [openId, shown]);
  const toEnd = (behavior: ScrollBehavior = 'smooth') =>
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior });
  // New lines keep the end in view, unless the traveler is reading further up.
  useLayoutEffect(() => {
    if (shown && atEnd) toEnd('instant');
  }, [shown, atEnd, turns, sending]);
  // Cards that wait for data grow after they appear, and their buttons have to stay in view.
  const lines = useRef<HTMLOListElement>(null);
  const stay = useRef(atEnd);
  useEffect(() => {
    stay.current = atEnd;
  });
  const talked = turns.length > 0;
  useEffect(() => {
    if (!lines.current || !shown || !talked) return;
    const observer = new ResizeObserver(() => stay.current && toEnd('instant'));
    observer.observe(lines.current);
    return () => observer.disconnect();
  }, [shown, talked]);
  useEffect(() => {
    if (shown && last?.end) markSeen(trip.id, last.run.id);
  }, [shown, last, trip.id]);

  // Where the panel covers the page, messages stand over its message box and list.
  const foot = useRef<HTMLDivElement>(null);
  const over = useMediaQuery('(max-width: 63.99rem)') && shown;
  useEffect(() => {
    if (!foot.current || !over) return;
    const { style } = document.documentElement;
    const before = style.getPropertyValue('--dock');
    const observer = new ResizeObserver(([e]) =>
      style.setProperty('--dock', `${Math.round(e!.target.getBoundingClientRect().height)}px`),
    );
    observer.observe(foot.current);
    return () => {
      observer.disconnect();
      style.setProperty('--dock', before);
    };
  }, [over]);

  // A new exchange is what matters now, wherever the traveler was reading.
  const newest = last?.run.id;
  useEffect(() => {
    toEnd('instant');
    setAtEnd(true);
  }, [newest]);

  // Closing gives the focus back to whatever opened the panel.
  const opener = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (shown && !wasOpen.current) {
      opener.current = document.activeElement as HTMLElement | null;
    }
    if (shown && !matchMedia('(pointer: fine)').matches)
      panel.current?.focus({ preventScroll: true });
    if (!shown && wasOpen.current) {
      const usable = (e: HTMLElement | null | undefined) =>
        e && e !== document.body && e.isConnected && e.offsetParent ? e : undefined;
      // It opened by itself, or what opened it is gone. Then its button takes over.
      const back =
        usable(opener.current) ??
        [...document.querySelectorAll<HTMLElement>('[data-opens-koper]')].find(usable);
      back?.focus({ preventScroll: true });
    }
    wasOpen.current = shown;
  }, [shown]);

  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label="Koper"
      className="flex h-full focus:outline-none flex-col bg-paper"
      onKeyDown={(e) => e.key === 'Escape' && !e.defaultPrevented && setDesk({ koper: false })}
    >
      <header className="flex h-13 shrink-0 items-center gap-2 border-b border-rule pr-2 pl-3 md:h-15 md:pl-4">
        <Koper mood={moodOf(koper, asks)} className="size-7" />
        <h2 className="display text-lg">Koper</h2>
        <div className="min-w-0 flex-1">
          {!atEnd && (active || asks) && (
            <button
              type="button"
              onClick={() => toEnd()}
              className="hit block max-w-full truncate rounded-sm text-left text-sm text-slate transition-colors hover:text-ink"
            >
              {active ? activity(active) : 'Waiting for you'}
            </button>
          )}
        </div>
        <IconButton
          label="Close Koper"
          title="Close Koper (Esc)"
          onClick={() => setDesk({ koper: false })}
        >
          <XIcon weight="bold" />
        </IconButton>
      </header>
      <div className="relative min-h-0 flex-1">
        <div
          ref={list}
          onScroll={(e) => {
            const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
            setAtEnd(scrollHeight - scrollTop - clientHeight < 48);
          }}
          className="h-full overflow-y-auto overscroll-contain px-3 pt-3 pb-4 md:px-4"
        >
          {koper.loading ? (
            <div role="status" aria-label="Loading the conversation" className="space-y-2.5">
              <Skeleton className="ml-auto h-9 w-3/5 rounded-xl" />
              <Skeleton className="h-24 rounded-xl" />
            </div>
          ) : koper.failed ? (
            <LoadFailed
              what="The conversation"
              message={errorSentence(koper.failed)}
              onRetry={koper.retryLoad}
            />
          ) : (
            <>
              {koper.earlier > 0 && (
                <Button
                  size="sm"
                  variant="soft"
                  busy={loadingEarlier}
                  className="mx-auto mb-3 flex"
                  onClick={() => void loadMore()}
                >
                  Earlier messages
                </Button>
              )}
              {turns.length === 0 && !sending && <Start />}
              <ol
                ref={lines}
                className="flex flex-col gap-5 [&>li+li]:border-t [&>li+li]:border-rule/70 [&>li+li]:pt-5"
              >
                {turns.map((t) => (
                  <TurnView
                    key={t.run.id}
                    turn={t}
                    last={t === last && (!sending || active !== null)}
                    koper={koper}
                  />
                ))}
                {sending && (
                  <li className="flex flex-col gap-3">
                    <Said>{sending.prompt}</Said>
                    {/* Koper takes it in while it works, or stops first. */}
                    {!active && <Headline mood="busy">Thinking</Headline>}
                  </li>
                )}
              </ol>
            </>
          )}
        </div>
        {!atEnd && turns.length > 0 && (
          <Button
            size="sm"
            variant="secondary"
            icon={<ArrowDownIcon weight="bold" />}
            className="absolute! bottom-3 left-1/2 -translate-x-1/2 animate-fade shadow-float"
            onClick={() => toEnd()}
          >
            Latest
            {(active || asks) && (
              <span
                aria-hidden
                className={cx(
                  'size-1.5 rounded-full',
                  active ? 'animate-breathe bg-koper motion-reduce:animate-none' : 'bg-warn-mark',
                )}
              />
            )}
          </Button>
        )}
      </div>
      {open && open !== last && !sending && !openInView && (
        <StillOpen approval={waiting(open, approvals)!} runId={open.run.id} />
      )}
      <div ref={foot} className="shrink-0">
        {/* Once the plan has what the last run did, so the list goes on from there. */}
        <LeftBar
          shown={
            !active &&
            !sending &&
            !asks &&
            trip.doc.version >= (last?.version ?? 0) &&
            Object.keys(trip.doc.items).length > 0
          }
        />
        <Composer koper={koper} />
      </div>
      <Announcer turn={last} asks={asks} />
    </aside>
  );
}

/** A proposal further up that still waits, so a later message cannot bury it. */
function StillOpen({ approval, runId }: { approval: Approval; runId: string }) {
  const { doc } = useTrip();
  return (
    <div className="flex shrink-0 animate-fade items-center gap-2 border-t border-rule bg-warn-wash py-1.5 pr-2 pl-3 text-sm md:pr-3 md:pl-4">
      <WarningIcon weight="fill" className="size-4 shrink-0 text-warn" aria-hidden />
      <p className="min-w-0 flex-1 truncate">
        Still open: <span className="font-semibold">{approvalTitle(doc, approval)}</span>
      </p>
      <Button
        size="sm"
        variant="secondary"
        onClick={() =>
          document.getElementById(`turn-${runId}`)?.scrollIntoView({ behavior: 'smooth' })
        }
      >
        Show
      </Button>
    </div>
  );
}

/** Reads progress out once per step instead of word by word. */
function Announcer({ turn, asks }: { turn: Turn | undefined; asks: boolean }) {
  const questions = turn?.question?.questions ?? [];
  const [only] = questions;
  const pick = questions.length === 1 && only!.choices.find((c) => c.id === only!.suggestedId);
  const text = !turn
    ? ''
    : isWorking(turn)
      ? turn.retry
        ? retryText(turn.retry)
        : `Koper: ${activity(turn)}`
      : asks
        ? `Koper is waiting for you. ${askedOf(turn) ?? turn.end?.message ?? ''}${pick ? ` Koper’s pick is ${pick.label}.` : ''}`
        : (turn.end?.message ?? '');
  return (
    <p role="status" className="sr-only">
      {text}
    </p>
  );
}

// --- opening ---------------------------------------------------------------------------------------

interface Idea {
  icon: ObjectName;
  text: string;
  /** What is sent, when the scope already names the stop. */
  send?: string;
  scope?: RunScope;
  /** Day number when the idea targets a specific day of the plan. */
  day?: number;
}
/** Stops that rain would spoil, going by their names. */
const OUTDOORS =
  /walk|beach|terrace|temple|spring|garden|ridge|waterfall|sunset|sunrise|park|hill/i;

function ideas({ doc, findings, ledger }: Trip): Idea[] {
  if (!Object.keys(doc.items).length) {
    const place = doc.brief.destinations.value[0];
    if (place) {
      const days = doc.days.length ? plural(doc.days.length, 'day') : '4 days';
      const { value: party, provenance } = doc.brief.travelers;
      const people = party.adults + party.children + party.infants;
      const who = provenance === 'assumed' ? '' : ` for ${plural(people, 'person', 'people')}`;
      return [
        { icon: 'gate', text: `Plan ${days} in ${place}${who}` },
        { icon: 'cup', text: `${days} in ${place} with local food and an easy pace` },
        { icon: 'camera', text: `The best of ${place} in ${days}, with one free afternoon` },
      ];
    }
    return [
      { icon: 'gate', text: '4 days in Bali for 2 from Jakarta, budget 8jt, temples and coffee' },
      { icon: 'candi', text: 'A long weekend in Yogyakarta with street food, budget 3jt' },
      { icon: 'torii', text: '6 days in Tokyo for 2, small neighbourhoods, no early mornings' },
    ];
  }
  const late = findings.find((f) => f.severity !== 'info' && f.dayId);
  const budget = doc.brief.targetBudgetIdr.value;
  const over = budget !== null && ledger.projectedIdr > budget;
  const wet = doc.days
    .flatMap((d) => itemsInDay(doc, d.id))
    .find((i) => i.type === 'activity' && !i.locked && OUTDOORS.test(i.label));
  const light = doc.days
    .map((d, i) => ({ id: d.id, number: i + 1, stops: itemsInDay(doc, d.id).length }))
    .sort((a, b) => a.stops - b.stops)[0];
  return [
    ...(late
      ? [
          {
            icon: 'map' as const,
            text: fixRequest(doc, late),
            day: dayNumber(doc, late.dayId),
          },
        ]
      : []),
    ...(over
      ? [{ icon: 'wallet' as const, text: 'Make it cheaper, it is over budget' }]
      : openStay(doc)
        ? [{ icon: 'bed' as const, text: 'Compare stays' }]
        : []),
    ...(light
      ? [
          {
            icon: 'cup' as const,
            text: `Add a coffee stop on Day ${light.number}`,
            scope: { dayId: light.id, itemId: null },
            day: light.number,
          },
        ]
      : []),
    ...(wet
      ? [
          {
            icon: 'building' as const,
            text: `Find something indoors instead of ${wet.label}`,
            send: 'Find something indoors instead',
            scope: { dayId: wet.dayId, itemId: wet.id },
            day: dayNumber(doc, wet.dayId),
          },
        ]
      : []),
  ];
}

/** The first stay that can still be exchanged. */
const openStay = (doc: TripDocument) =>
  Object.values(doc.items).find(
    (i) => i.type === 'stay' && !i.locked && !isBooked(bookingOf(doc, i)),
  );

function Start() {
  const trip = useTrip();
  const empty = !Object.keys(trip.doc.items).length;
  const place = trip.doc.brief.destinations.value[0];
  return (
    <div className="pt-1">
      <p className="display text-xl">
        {!empty
          ? 'What should change?'
          : place
            ? `What should ${place} be like?`
            : 'Where are you going?'}
      </p>
      <p className="mt-1 text-slate">
        {empty
          ? 'Say it in one message. I set up the days, rides and costs, and you change what you like.'
          : 'I change the plan for you. Locked and booked stops stay unless you agree.'}
      </p>
      <ul className="mt-3 flex flex-col gap-1.5">
        {ideas(trip).map((idea) => (
          <li key={idea.text}>
            <button
              type="button"
              onClick={() => followUp(trip, idea.send ?? idea.text, idea.scope)}
              className="flex w-full items-center gap-2.5 rounded-lg bg-mist py-2 pr-3 pl-2.5 text-left font-medium transition-[background-color,scale] duration-150 ease-settle hover:bg-well active:scale-[0.99] pointer-coarse:min-h-11"
            >
              {idea.day ? (
                <span className={dayClass(idea.day)}>
                  <ObjTile name={idea.icon} tone="bg-tint" className="size-7 rounded-sm" />
                </span>
              ) : (
                <Obj name={idea.icon} className="size-6 shrink-0" />
              )}
              {idea.text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// --- one exchange ----------------------------------------------------------------------------------

function Said({ children, about }: { children: ReactNode; about?: string | null }) {
  return (
    <div className="ml-auto max-w-[86%] rounded-xl rounded-br-xs bg-well px-3 py-2">
      {about && <p className="text-xs text-slate">About {about}</p>}
      <p className="whitespace-pre-wrap">{children}</p>
    </div>
  );
}
function Headline({
  mood,
  children,
  since,
}: {
  mood: KoperMood;
  children: string;
  /** When the work began that these words are about. */
  since?: string | null;
}) {
  return (
    <div className="flex items-start gap-2">
      <Koper mood={mood} className="-mt-0.5 size-6 shrink-0" />
      <p className="min-w-0 flex-1 font-semibold">
        <Swap className={cx(mood === 'busy' && 'shimmer')}>{children}</Swap>
      </p>
      {since && <Elapsed since={since} />}
    </div>
  );
}

/** More than a tenth over the budget is not something to smile about. */
const wayOver = ({ doc, ledger }: Trip) => {
  const budget = doc.brief.targetBudgetIdr.value;
  return budget !== null && ledger.projectedIdr > budget * 1.1;
};

/** "Planning 4 days in Bali", once it is known where to. */
const planning = ({ brief, days }: TripDocument) =>
  brief.destinations.value[0] && days.length
    ? `Planning ${plural(days.length, 'day')} in ${brief.destinations.value[0]}`
    : 'Planning your trip';

function scopeName({ doc }: Trip, scope: RunScope | null): string | null {
  if (!scope) return null;
  if (scope.itemId) return doc.items[scope.itemId]?.label ?? 'a deleted stop';
  const day = dayNumber(doc, scope.dayId);
  return day ? `Day ${day}` : null;
}

function TurnView({
  turn,
  last,
  koper,
}: {
  turn: Turn;
  last: boolean;
  /** The next message picked one of the choices of this one. */
  koper: KoperState;
}) {
  const trip = useTrip();
  const { run, end } = turn;
  const working = isWorking(turn);
  const approvals = useApprovals().data;
  const pending = waiting(turn, approvals);
  // Its card says what became of it, so the headline keeps naming what it was about.
  const answered = approvals?.find((a) => a.id === turn.approvals[0]?.id);
  const asks = (last && turn.question !== null) || pending !== undefined;
  // While a proposal waits, it is the only question on the table.
  const ends = !pending && end?.status === 'completed' && !turn.undone ? looseEnds(trip, turn) : [];
  const loose = last ? ends : [];
  const mood: KoperMood = working
    ? 'busy'
    : asks
      ? 'asking'
      : end?.status === 'failed' || ends.some((d) => d.severity === 'error')
        ? 'worried'
        : last && end?.status === 'completed'
          ? wayOver(trip)
            ? 'worried'
            : turn.receipt?.changes.length
              ? 'happy'
              : 'ready'
          : 'ready';
  const again = () => void sendMessage(trip.id, run.prompt, run.scope);
  // Seen as it happens, the answer is written out first and its results follow it.
  const [live] = useState(working);
  const [told, setTold] = useState(!working);
  const spoken = turn.text !== '' && answered?.status !== 'rejected';
  const ready = !working && (told || !spoken);
  // A first plan that was stopped halfway goes on with the days that are still empty.
  const rest = end?.status === 'stopped' && daysIn(turn) ? daysToFill(trip.doc) : [];
  const resume = rest.length > 0 && Object.keys(trip.doc.items).length > 0;
  // It stays the first thing to do, whatever was asked in between.
  const open =
    last &&
    !turn.question &&
    end?.status === 'completed' &&
    koper.turns.some((t) => t.end?.status === 'stopped' && daysIn(t))
      ? daysToFill(trip.doc)
      : [];
  // Stopped after the last day, only the check is left to do.
  const unchecked = end?.status === 'stopped' && daysIn(turn) && !rest.length;
  // When ThoughtPanel is live right below with no active tool/step, keep Headline calm as "Thinking"
  // so the two lines do not repeat the same thought heading back-to-back.
  const thinkingOnly =
    working &&
    turn.thoughts.length > 0 &&
    !turn.text &&
    !turn.tools.some((t) => t.state === 'running') &&
    !turn.steps.some((s) => s.status === 'active');
  const liveHeadline = working
    ? (turn.headline ??
      (turn.steps.some((s) => s.status !== 'done')
        ? planning(trip.doc)
        : thinkingOnly
          ? 'Thinking'
          : activity(turn)))
    : null;
  return (
    <li id={`turn-${run.id}`} className="flex scroll-mt-3 flex-col gap-3">
      <Said about={scopeName(trip, run.scope)}>{run.prompt}</Said>
      {/* What was added belongs to the request, so the answer comes after all of it. */}
      {turn.joined.map((message) => (
        <div key={message.id} className="flex animate-rise flex-col items-end gap-1">
          <Said>{message.prompt}</Said>
          {working && (
            <p className="px-1 text-xs text-slate">
              <Swap>
                {message.read ? 'Koper has read this' : 'Koper reads this at the next step'}
              </Swap>
            </p>
          )}
        </div>
      ))}
      <div className="flex flex-col gap-2.5">
        <Headline mood={mood} since={working ? run.createdAt : null}>
          {liveHeadline ??
            askedOf(turn) ??
            (pending
              ? approvalTitle(trip.doc, pending)
              : answered
                ? answered.status === 'approved' && !turn.undone
                  ? approvedTitle(trip.doc, answered)
                  : answered.status === 'rejected' || turn.undone
                    ? `Your plan ${turn.undone ? 'is' : 'stays'} as it was`
                    : approvalTitle(trip.doc, answered).replace(/\?$/, '')
                : (end?.message ?? 'Done'))}
        </Headline>
        {/* Afterwards it folds away with the steps it was said between. */}
        {working && !turn.text && turn.notes.length > 0 && (
          <Answer
            key={turn.notes.length}
            turn={turn}
            text={turn.notes.at(-1)!.text}
            live={live}
            last={last}
          />
        )}
        <div className={cx('flex flex-col empty:hidden', working ? 'gap-2' : 'gap-1')}>
          <ThoughtPanel
            turn={turn}
            working={working}
            headline={liveHeadline}
            compact={turn.steps.length > 0}
          />
          <Work turn={turn} working={working} last={last} />
        </div>
        {/* What Koper said about a proposal is over once the traveler declined it. */}
        {spoken && (
          <Answer
            turn={turn}
            text={turn.text}
            last={last}
            live={live}
            wait={turn.steps.length || turn.thoughts.length ? 220 : 0}
            onShown={() => setTold(true)}
          />
        )}
        {turn.text !== '' && !spoken && (
          <details className="group text-sm text-slate">
            <summary className="hit w-fit cursor-pointer rounded-sm font-medium hover:text-ink">
              What Koper said about it
            </summary>
            <div className="mt-1.5">
              <Answer turn={turn} text={turn.text} live={false} last={false} />
            </div>
          </details>
        )}
        {turn.question?.intro && (
          <Answer turn={turn} text={turn.question.intro} live={live} last={last} />
        )}
        {turn.question && last && <QuestionCard turn={turn} />}
        {koper.lost && working && (
          <EndNote
            text="The connection was lost. Koper may be done by now."
            action="Connect again"
            onAction={() => reconnect(trip.id)}
          />
        )}
        {ready && (
          <div className={cx('flex flex-col gap-2.5 empty:hidden', live && 'animate-rise')}>
            {turn.offers && <OffersCard offers={turn.offers} />}
            {turn.research && <Research research={turn.research} />}
            {turn.receipt && !onlyBegun(turn) && tellingChanges(turn.receipt).length > 0 && (
              <Receipt turn={turn} />
            )}
            {turn.approvals.map((a) => (
              <ApprovalCard
                key={a.id}
                turn={turn}
                approval={approvals?.find((x) => x.id === a.id)}
                asked={a}
                last={last}
                onAgain={again}
              />
            ))}
            {loose.length > 0 && <LooseEnds findings={loose} />}
            {last && end && end.status !== 'completed' && end.retry !== false && (
              <div>
                {end.status === 'interrupted' ? (
                  <Button size="sm" onClick={() => void resumeRun(trip.id, run)}>
                    Continue
                  </Button>
                ) : resume ? (
                  <PlanRest days={rest} />
                ) : unchecked ? (
                  <Button size="sm" onClick={() => void sendMessage(trip.id, CHECK)}>
                    {CHECK}
                  </Button>
                ) : (
                  <Button size="sm" variant="soft" onClick={again}>
                    {end.status === 'failed' ? 'Try again' : 'Start again'}
                  </Button>
                )}
              </div>
            )}
            {last &&
              !pending &&
              !turn.undone &&
              answered?.status !== 'rejected' &&
              end &&
              end.suggestions.length + open.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {open.length > 0 && <PlanRest days={open} />}
                  {end.suggestions
                    .filter((s) => !(open.length && /^(fill|isi) /i.test(s)))
                    .slice(0, open.length ? 1 : 2)
                    .filter(
                      (s) => possible(trip, s) && !(turn.offers && /^compare flights/i.test(s)),
                    )
                    .map((s) => (
                      <Button
                        key={s}
                        size="sm"
                        variant="soft"
                        className="h-auto min-h-8 rounded-xl! py-1.5 text-left leading-4.5 whitespace-normal!"
                        onClick={() => followUp(trip, s)}
                      >
                        {s}
                      </Button>
                    ))}
                </div>
              )}
          </div>
        )}
      </div>
    </li>
  );
}

/** Goes on with the days that are still empty. */
function PlanRest({ days }: { days: readonly string[] }) {
  const { id, doc } = useTrip();
  const many = days.length === doc.days.length ? 'all' : 'the other';
  return (
    <Button size="sm" onClick={() => void sendMessage(id, `Fill ${NAMES.format(days)}`)}>
      {days.length === 1 ? `Plan ${days[0]}` : `Plan ${many} ${days.length} days`}
    </Button>
  );
}

const CHECK = 'Check times and budget';
const CONTINUE = 'Continue the rest';

/** What still does not fit on the days a turn changed. */
function looseEnds({ doc, findings }: Trip, turn: Turn): Diagnostic[] {
  // An approved proposal counts too: it was applied after the run had ended.
  const changes = [turn.receipt, ...turn.approvals.map((a) => a.receipt)].flatMap(
    (r) => r?.changes ?? [],
  );
  const touched = new Set(
    changes.map((c) => (c.entity === 'item' ? doc.items[c.id]?.dayId : null)),
  );
  const nights = findings.filter((d) => d.code === 'NO_LODGING_NIGHT');
  // A stay that waits to be rebooked is no reason to book a second one.
  const rebook = itemsInDay(doc, null).some(
    (i) => i.type === 'stay' && isBooked(bookingOf(doc, i)),
  );
  return findings
    .filter((d) => d.severity !== 'info' && d.dayId && touched.has(d.dayId))
    .flatMap((d) => {
      if (d.code !== 'NO_LODGING_NIGHT') return [d];
      if (rebook) return [];
      if (nights.length < 2) return [d];
      // Several nights without a bed are one thing to solve.
      return d.id === nights[0]!.id
        ? [{ ...d, message: `No stay for ${nights.length} nights` }]
        : [];
    })
    .flatMap((d) => {
      // So are several clashes on one day. The plan shows each of them at its stop.
      const alike = clashesWith(d, findings);
      if (alike.length < 2) return [d];
      return d.id === alike[0]!.id
        ? [{ ...d, itemIds: [], message: `${alike.length} clashes` }]
        : [];
    })
    .sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error'))
    .slice(0, 3);
}
function LooseEnds({ findings }: { findings: Diagnostic[] }) {
  const { doc } = useTrip();
  return (
    <section aria-label="Still to solve">
      <ul className="flex flex-col gap-1.5">
        {findings.map((d) => {
          const item = doc.items[d.itemIds.at(-1) ?? ''];
          return (
            <li
              key={d.id}
              className={cx(
                'flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-lg py-1.5 pr-1.5 pl-2.5 text-sm',
                d.severity === 'error' ? 'bg-stop-wash' : 'bg-warn-wash',
              )}
            >
              <DayDot doc={doc} dayId={item?.dayId ?? d.dayId} />
              <button
                type="button"
                disabled={!item}
                onClick={() => item && showItem(doc, item.id)}
                className="min-w-40 flex-1 rounded-xs text-left enabled:hover:underline"
              >
                {d.message}
              </button>
              <FixButton finding={d} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const STAYS = /^((compare (the )?|find a cheaper )stays?|bandingkan (penginapan|hotel))$/i;
/** Another look at the fares for this trip. With more words, such as other hours, it is for Koper. */
const FARES =
  /^(compare (the )?(flights|fares)|bandingkan (penerbangan|tiket)|(search|find|check|look for) (the )?(flights|fares)( again| now)?|(cek|cari) (tiket|penerbangan|pesawat|tiket pesawat)( lagi)?)$/i;
const BOOK = /^(book the (stay|flights)|pesan (penginapan|hotel|penerbangan|tiket pesawat))$/i;
/** Whether a suggestion still has something to work on. */
const possible = ({ doc }: Trip, text: string) => !STAYS.test(text) || openStay(doc) !== undefined;

/** A suggestion the page can do itself opens that place; anything else is the next message. */
function followUp(trip: Trip, text: string, scope: RunScope | null = null): void {
  const place = placeOf(trip.doc, text);
  if (place) openDialog(place);
  else if (/^(review changes|lihat perubahan)/i.test(text)) openDialog({ kind: 'remix' });
  else void sendMessage(trip.id, text, scope);
}
/** The window that does what these words ask for. */
function placeOf(doc: TripDocument, said: string): Parameters<typeof openDialog>[0] | null {
  // “Compare stays in Bali” says nothing new on a trip to Bali. Any other word is a wish.
  const text = doc.brief.destinations.value
    .reduce(
      (rest, city) =>
        rest.toLowerCase().endsWith(` ${city.toLowerCase()}`) ? rest.slice(0, -city.length) : rest,
      said.trim().replace(/[.!?]+$/, ''),
    )
    .replace(/\s+(?:in|to|for|di|ke|untuk)\s*$/i, '');
  if (FARES.test(text)) return { kind: 'flights' };
  const stay = openStay(doc);
  if (stay && STAYS.test(text)) return { kind: 'stays', itemId: stay.id };
  if (!BOOK.test(text)) return null;
  const type = /stay|penginapan|hotel/i.test(text) ? 'stay' : 'flight';
  const item = Object.values(doc.items).find((i) => i.type === type);
  return item ? { kind: 'book', itemId: item.id } : null;
}

function EndNote({
  text,
  action,
  onAction,
}: {
  text: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-warn-wash py-2 pr-2 pl-3 text-sm">
      <span className="flex-1">{text}</span>
      <Button size="sm" variant="secondary" onClick={onAction}>
        {action}
      </Button>
    </div>
  );
}

const CHECKED: Record<string, string> = {
  search_flights: 'flights',
  search_places: 'places',
  web_research: 'local advice',
  compute_routes: 'travel times',
  check_rides: 'travel times',
  get_place_details: 'opening hours',
  edit_trip: 'other options',
  look_back: 'an earlier plan',
  keep_in_mind: 'your wishes',
};

/** Koper reads the plan before every answer. That is no check of anything. */
const READING = 'read_trip';

/** How long a run took, unless that says nothing: it waited for a computer that was asleep. */
function secondsOf(from: string, to: string | null): number | null {
  const seconds = to ? Math.round((Date.parse(to) - Date.parse(from)) / 1000) : 0;
  return seconds > 0 && seconds < 3600 ? seconds : null;
}

export const retryText = ({ attempt, of }: NonNullable<Turn['retry']>) =>
  `Koper is busy right now. Trying again, ${attempt} of ${of}.`;

/** What is being done while it happens; one line about it afterwards. */
function Work({ turn, working, last }: { turn: Turn; working: boolean; last: boolean }) {
  const { steps, tools, notes, end } = turn;
  // A run that ended early keeps its steps in view, because they say how far it came.
  const early = last && end !== null && end.status !== 'completed' && steps.length > 0;
  // Once the answer is being written, the way there makes room for it.
  const busy =
    working &&
    !(
      turn.text &&
      steps.every((s) => s.status === 'done') &&
      tools.every((t) => t.state !== 'running')
    );
  const [open, setOpen] = useState(busy || early);
  // The same after a reload, when the run itself says when it ended.
  const [seen, setSeen] = useState<string | null>(null);
  const took = secondsOf(turn.run.createdAt, turn.run.endedAt ?? seen);
  const watched = useRef(working);
  const quiet = useQuiet(turn, working);
  useEffect(() => {
    if (working || !watched.current) return;
    watched.current = false;
    setSeen(new Date().toISOString());
    if (!early) setOpen(false);
  }, [working, early]);
  const waiting = working && (turn.retry !== null || quiet) && (
    <p className="mt-2 animate-fade text-sm text-slate">
      {turn.retry
        ? retryText(turn.retry)
        : 'Still working. You can leave this page, and the plan will be here.'}
    </p>
  );
  // One thing at a time is already in the headline.
  // A stopped lookup came to nothing, so there is nothing to tell about it.
  const cut = end !== null && end.status !== 'completed' && !steps.length;
  const listed = steps.length > 0 || (!cut && tools.length > (busy ? 1 : 0));
  if (!listed) return waiting || null;
  // What did not answer was not checked. The answer says so itself.
  const answered = tools.filter((t) => t.state === 'ok');
  if (end?.status === 'completed' && !answered.length && !steps.length) return waiting || null;
  if (!steps.length && !notes.length && tools.every((t) => t.tool === READING)) {
    return waiting || null;
  }
  const all = [
    ...new Set(answered.filter((t) => t.tool !== READING).map((t) => CHECKED[t.tool] ?? 'details')),
  ];
  // Four things do not fit on one line, and the advice is the least of them.
  const names = all.length > 3 ? all.filter((n) => n !== CHECKED.web_research) : all;
  const checked = names.length
    ? `Checked ${NAMES.format(names)}`
    : ((early ? null : tools.at(-1)?.text) ?? plural(steps.length, 'step'));
  return (
    <div>
      {!busy && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="hit flex animate-swap items-center gap-1.5 rounded-sm text-left text-sm text-slate transition-colors hover:text-ink"
        >
          {end?.status === 'failed' ? (
            <WarningIcon weight="fill" aria-hidden className="size-3.5 shrink-0 text-stop" />
          ) : end?.status === 'stopped' || end?.status === 'interrupted' ? (
            <MinusIcon weight="bold" aria-hidden className="size-3.5 shrink-0 text-slate" />
          ) : (
            <CheckIcon weight="bold" aria-hidden className="size-3.5 shrink-0 text-ok" />
          )}
          <span>
            {checked}
            {took !== null &&
              names.length > 0 &&
              ` in ${took < 60 ? `${took}\u00a0s` : minutes(took / 60)}`}
          </span>
          <CaretDownIcon
            weight="bold"
            aria-hidden
            className={cx(
              'size-3 shrink-0 transition-transform duration-180',
              open && 'rotate-180',
            )}
          />
        </button>
      )}
      <Reveal open={open || busy}>
        <div className={cx(!busy && 'pt-2')}>
          {steps.length > 0 ? (
            <>
              {!busy && notes.length > 0 && (
                <ul className="mb-2 flex flex-col gap-2 rounded-lg bg-mist px-3 py-2.5 text-sm">
                  {notes.map((n, i) => (
                    <li key={i}>
                      <Answer turn={turn} text={n.text} live={false} last={false} />
                    </li>
                  ))}
                </ul>
              )}
              <Route turn={turn} working={busy} />
            </>
          ) : (
            <Lookups turn={turn} busy={busy} />
          )}
        </div>
      </Reveal>
      {waiting}
    </div>
  );
}

/** Of long work, only the last lookups are news. All of them are there afterwards. */
const RECENT = 5;

/** What was looked up, with what Koper said in between. */
function Lookups({ turn, busy }: { turn: Turn; busy: boolean }) {
  const { tools, notes } = turn;
  const from = busy ? Math.max(0, tools.length - RECENT) : 0;
  const said = (after: number) =>
    busy
      ? null
      : notes
          .filter((n) => n.after === after)
          .map((n) => (
            <li key={n.text} className="py-1 text-ink">
              <Answer turn={turn} text={n.text} live={false} last={false} />
            </li>
          ));
  return (
    <ul className="flex flex-col gap-1 rounded-lg bg-mist px-3 py-2.5 text-sm text-slate">
      {from > 0 && <li className="text-xs">{plural(from, 'step')} before this</li>}
      {tools.slice(from).map((t, i) => (
        <Fragment key={t.id}>
          {said(from + i)}
          <li className="flex animate-fade items-start gap-2">
            <span className="mt-0.5">
              <ToolDot state={t.state} />
            </span>
            <Swap>{t.text}</Swap>
          </li>
        </Fragment>
      ))}
      {said(tools.length)}
    </ul>
  );
}

/** Before there is a plan, the page itself asks what is missing. */
export function FirstQuestion({ turn }: { turn: Turn }) {
  const { id } = useTrip();
  const [text, setText] = useState('');
  useEffect(() => markSeen(id, turn.run.id), [id, turn.run.id]);
  return (
    <section aria-labelledby="first-question" className="mx-auto mt-4 max-w-md md:mt-10">
      <h2 id="first-question" className="display flex items-center gap-2.5 text-2xl">
        <Koper mood="asking" className="size-8 shrink-0" />
        {askedOf(turn)}
      </h2>
      <p className="mt-1 mb-4 text-slate">You said: {turn.run.prompt}</p>
      {turn.question!.intro && (
        <div className="mb-4">
          <Answer turn={turn} text={turn.question!.intro} live={false} last />
        </div>
      )}
      <QuestionCard turn={turn} onPage />
      <form
        className="mt-2 flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void sendMessage(id, text.trim());
        }}
      >
        <Input
          aria-label="Your answer"
          placeholder="Something else, in your own words"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-w-0 flex-1"
        />
        <Button type="submit" disabled={!text.trim()} className="h-10">
          Send
        </Button>
      </form>
    </section>
  );
}

/** The same page while Koper reads a request without a place, so the question lands in its frame. */
export function ReadingRequest({ words }: { words: string }) {
  return (
    <section role="status" className="mx-auto mt-4 max-w-md md:mt-10">
      <p className="display flex items-center gap-2.5 text-2xl">
        <Koper mood="busy" className="size-8 shrink-0" />
        <span className="shimmer">Reading your request</span>
      </p>
      <p className="mt-1 mb-4 text-slate">You said: {words}</p>
      <div aria-hidden className="flex flex-col gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-14.5 rounded-lg" />
        ))}
        <Skeleton className="mt-0.5 h-10 rounded-md" />
      </div>
    </section>
  );
}

/** A first draft that was cut off before its first stop has nothing to show but its own guesses. */
const onlyBegun = (turn: Turn) =>
  daysIn(turn) &&
  turn.end !== null &&
  turn.end.status !== 'completed' &&
  !!turn.receipt?.changes.every((c) => c.entity === 'brief');

function OffersCard({ offers: { offers, source } }: { offers: NonNullable<Turn['offers']> }) {
  const { doc } = useTrip();
  const flights = Object.values(doc.items).filter((i) => i.type === 'flight');
  const booked = flights.some((i) => isBooked(bookingOf(doc, i)));
  const best = [...offers].sort((a, b) => a.amountIdr - b.amountIdr)[0];
  return (
    <div className="flex items-center gap-2.5 rounded-lg bg-mist py-2 pr-2 pl-2.5">
      <Obj name="plane" className="size-7 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {best
            ? `${plural(offers.length, 'flight')} from ${shortIdr(best.amountIdr)}`
            : 'No live fare this time'}
        </p>
        {best && (
          <p className="text-sm text-slate">
            For {plural(best.travelers, 'traveler')}
            {source === 'cached' && ', from an earlier check'}
          </p>
        )}
        {!best && flights.length > 0 && (
          <p className="text-sm text-slate">
            {booked ? 'Your booked flight stays as it is' : 'Your plan keeps its estimate'}
          </p>
        )}
      </div>
      <Button size="sm" variant="secondary" onClick={() => openDialog({ kind: 'flights' })}>
        {best ? 'Compare' : 'Check again'}
      </Button>
    </div>
  );
}

const SOURCES_SHOWN = 3;

const GROUNDING_REDIRECT_HOST = 'vertexaisearch.cloud.google.com';

function safeHost(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** Page titles are written for search engines, so each gets one line and its site stays readable. */
function Research({ research }: { research: NonNullable<Turn['research']> }) {
  const [all, setAll] = useState(false);
  const { citations, searchSuggestions } = research;
  if (!citations.length && !searchSuggestions.length) return null;
  const more = citations.length - SOURCES_SHOWN;
  return (
    <div className="flex flex-col gap-2">
      {citations.length > 0 && (
        <div className="rounded-lg bg-mist px-3 py-2.5 text-sm">
          <p className="flex items-baseline gap-1.5 font-medium">
            Sources
            <span className="text-xs font-normal text-slate">{citations.length}</span>
          </p>
          <ul className="mt-1 divide-y divide-ink/5">
            {(all || more <= 1 ? citations : citations.slice(0, SOURCES_SHOWN)).map((c) => {
              const host = safeHost(c.url);
              const titleHost = c.title
                .trim()
                .toLowerCase()
                .replace(/^www\./, '');
              const showHost =
                host !== null &&
                host !== GROUNDING_REDIRECT_HOST &&
                host.toLowerCase() !== titleHost;
              return (
                <li key={c.url}>
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    title={c.title}
                    className="group flex min-h-7 min-w-0 items-center gap-1.5 py-1 pointer-coarse:min-h-11"
                  >
                    <span className="min-w-0 truncate text-signal group-hover:underline">
                      {c.title}
                    </span>
                    {showHost && (
                      <span className="max-w-[45%] shrink-0 truncate text-slate">{host}</span>
                    )}
                  </a>
                </li>
              );
            })}
          </ul>
          {more > 1 && (
            <button
              type="button"
              aria-expanded={all}
              onClick={() => setAll(!all)}
              className="hit mt-1 font-medium text-slate transition-colors hover:text-ink"
            >
              {all ? 'Show fewer' : `Show ${more} more`}
            </button>
          )}
        </div>
      )}
      {searchSuggestions.map((html, i) => (
        // Google asks for this markup unchanged. The sandbox keeps it from touching the page.
        <iframe
          key={i}
          title={
            searchSuggestions.length > 1
              ? `Google Search suggestions ${i + 1}`
              : 'Google Search suggestions'
          }
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcDoc={html}
          className="h-18 min-h-18 w-full border-0 bg-transparent"
        />
      ))}
    </div>
  );
}

/** "8.500.000 → 5.000.000", read aloud as two values. */
function FromTo({ row, className }: { row: ChangeRowData; className?: string }) {
  const value = valueText(row);
  if (!value) return null;
  return (
    <span className={className}>
      <span className="sr-only">from </span>
      <span className="whitespace-nowrap text-slate">{value.was}</span>
      <ArrowRightIcon className="mx-1 inline size-3 text-slate" aria-hidden />
      <span className="sr-only"> to </span>
      <span className="font-semibold whitespace-nowrap">{value.is}</span>
    </span>
  );
}

/**
 * One changed stop, looking like the stop in the plan and leading to it. It shows the stop as it was
 * right after this answer. What happened to it later is said next to it.
 */
function ChangeRow({
  row,
  action,
  version,
}: {
  row: ChangeRowData;
  action: string | null;
  /** The version of the trip that has the change. */
  version: number;
}) {
  const { doc } = useTrip();
  const item = row.entity === 'item' ? doc.items[row.id] : undefined;
  const { stop } = row;
  if (!stop) {
    return (
      <li className="flex min-h-8 items-center gap-3 px-1 text-sm">
        <span className="min-w-0 flex-1 truncate">{row.label}</span>
        {row.value ? (
          <FromTo row={row} className="shrink-0" />
        ) : (
          action && <span className="shrink-0 text-xs text-slate">{action}</span>
        )}
      </li>
    );
  }
  const gone = row.action === 'removed';
  // The answer can be here before the trip it is about.
  const since =
    gone || doc.version < version
      ? null
      : !item
        ? 'Removed since'
        : item.label !== row.label
          ? 'Replaced since'
          : dayNumber(doc, item.dayId) !== stop.day || item.startTime !== stop.startTime
            ? 'Moved since'
            : null;
  const place = (at: { day: number; startTime: string | null }) =>
    at.day ? [`Day ${at.day}`, at.startTime].filter(Boolean).join(', ') : 'Ideas';
  // "Day 1, 07:50 → 15:00", and only the day when that is what changed.
  const from = row.from && (row.from.day === stop.day ? row.from.startTime : place(row.from));
  const when = place(from && row.from?.day === stop.day ? { ...stop, startTime: null } : stop);
  // "3 → 4 nights" says more than "Changed".
  const note = since ?? (row.value ? null : action);
  const look = 'flex min-h-11 w-full items-center gap-2 rounded-md py-1 pr-2.5 pl-1 text-left';
  const inside = (
    <>
      <ObjTile
        name={objectFor(row.label, stop.type)}
        tone="bg-tint"
        className={cx('size-9 rounded-sm', gone && 'opacity-50')}
      />
      <span className="min-w-0 flex-1">
        <span
          className={cx(
            'block truncate text-sm font-medium',
            gone && 'text-slate line-through decoration-slate/60',
          )}
        >
          {row.label}
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-slate">
          {from ? (
            <span className="whitespace-nowrap">
              {row.from?.day === stop.day && `${when}, `}
              <span className="sr-only">from </span>
              {from}
              <ArrowRightIcon className="mx-1 inline size-3" aria-hidden />
              <span className="sr-only"> to </span>
              <span className="font-semibold text-ink">
                {row.from?.day === stop.day ? (stop.startTime ?? 'no time') : when}
              </span>
            </span>
          ) : (
            <span className="whitespace-nowrap">{when}</span>
          )}
          {row.value && <FromTo row={row} />}
          {row.was && (
            <span className="truncate">
              <span className="sr-only">instead of </span>
              <span className="line-through decoration-ink/40">{row.was}</span>
            </span>
          )}
        </span>
      </span>
      {note && (
        <span className={cx('shrink-0 text-xs font-medium', gone ? 'text-stop' : 'text-slate')}>
          {note}
        </span>
      )}
    </>
  );
  return (
    <li className={dayClass(stop.day)}>
      {item && !gone ? (
        <button
          type="button"
          onClick={() => showItem(doc, item.id)}
          className={cx(
            look,
            'bg-paper shadow-card transition-[box-shadow,scale] duration-150 ease-settle hover:shadow-raised active:scale-[0.99]',
          )}
        >
          {inside}
        </button>
      ) : (
        <div className={cx(look, 'bg-paper/60')}>{inside}</div>
      )}
    </li>
  );
}

/** The days of a new plan, each one a way into it. */
function DayButtons({
  stopsPerDay,
  none,
}: {
  stopsPerDay: number[];
  /** What a day without a stop is called. */
  none: string;
}) {
  const { doc } = useTrip();
  const count = stopsPerDay.length;
  return (
    <div
      className="mt-2 grid gap-1 max-[23.5rem]:has-[>:nth-child(5)]:grid-cols-4!"
      // One row up to five days, then two even ones.
      style={{
        gridTemplateColumns: `repeat(${count <= 5 ? Math.max(3, count) : count <= 10 ? Math.ceil(count / 2) : 5}, minmax(0, 1fr))`,
      }}
    >
      {stopsPerDay.map((stops, i) => {
        return (
          <button
            key={i}
            type="button"
            // The trip may have become shorter since.
            disabled={i >= doc.days.length}
            onClick={() =>
              setDesk((s) => ({
                view: 'plan',
                day: i + 1,
                open: null,
                koper: s.koper && matchMedia('(min-width: 64rem)').matches,
              }))
            }
            className={cx(
              dayClass(i + 1),
              'flex min-h-11 flex-col justify-center rounded-sm px-2 text-left whitespace-nowrap text-deep transition-[filter] enabled:hover:brightness-96',
              stops ? 'bg-tint' : 'border-[1.5px] border-dashed border-tint bg-paper',
            )}
          >
            <span className="text-sm leading-4.5 font-semibold">Day {i + 1}</span>
            <span className="text-2xs">{stops ? plural(stops, 'stop') : none}</span>
          </button>
        );
      })}
    </div>
  );
}

const SHORT = 4;
type ChangeRowData = ReturnType<typeof tellingChanges>[number];

/** What the turn changed, what it left alone, and the way back. */
function Receipt({ turn }: { turn: Turn }) {
  const trip = useTrip();
  const { id, doc } = trip;
  const [all, setAll] = useState(false);
  const [sure, setSure] = useState(false);
  const stopsPerDay =
    turn.receipt!.stopsPerDay ??
    doc.days.map((d) => itemsInDay(doc, d.id).filter((s) => s.type !== 'note').length);
  const undoing = useMutation({ mutationFn: () => undoTurn(id, turn, true) });
  const receipt = turn.receipt!;
  const rows = tellingChanges(receipt);
  const kept = receipt.protectedIds.length;
  const common = rows[0]?.action;
  // Notes are no stops, in the days below neither.
  const isStop = (r: ChangeRowData) => r.entity === 'item' && r.stop?.type !== 'note';
  const added = rows.filter((r) => isStop(r) && r.action === 'added').length;
  // A whole new plan reads as its days. Its stops are on the page already.
  const draft =
    added > SHORT &&
    (daysIn(turn) || receipt.changes.some((c) => c.entity === 'brief')) &&
    added === rows.filter(isStop).length;
  const about = rows.find((r) => r.entity === 'brief');
  // More people or nights change prices too, but the traveler asked for one thing.
  const details =
    about !== undefined && rows.every((r) => r.entity === 'brief' || r.entity === 'booking');
  const prices = rows.filter((r) => r.entity === 'booking').length;
  const cleanSavings =
    receipt.projectedDeltaIdr < 0 && !looseEnds(trip, turn).some((d) => d.severity === 'error');
  if (turn.undone) {
    const { reverted, kept: stayed } = turn.undone;
    return (
      <p className="flex items-center gap-2 rounded-lg bg-mist px-3 py-2.5 text-sm font-medium">
        <ArrowCounterClockwiseIcon className="size-4 shrink-0 text-slate" aria-hidden />
        <span>
          {!reverted
            ? 'Nothing left to undo'
            : stayed
              ? 'Taken back, apart from what you changed since'
              : 'Taken back. Your plan is as it was'}
        </span>
      </p>
    );
  }
  const facts = details
    ? receipt.changes.filter((c) => c.entity === 'brief' && c.value !== undefined)
    : [];
  // A changed fact is one line: what it was, what it is, and the way back.
  if (facts.length > 0) {
    return (
      <section
        aria-label="What changed"
        className="flex items-center gap-3 rounded-lg bg-mist py-2 pr-2 pl-3"
      >
        <dl className="grid min-w-0 flex-1 gap-1 text-sm">
          {facts.map((row) => (
            <div key={row.id} className="flex flex-wrap items-baseline gap-x-2">
              <dt className="font-medium">{row.label}</dt>
              <dd>
                <FromTo row={row} />
              </dd>
            </div>
          ))}
          {prices > 0 && receipt.projectedDeltaIdr !== 0 && (
            <div className="flex flex-wrap items-baseline gap-x-2">
              <dt className="font-medium">{plural(prices, 'estimate')}</dt>
              <dd className="font-semibold">{signedIdr(receipt.projectedDeltaIdr)}</dd>
            </div>
          )}
        </dl>
        <Button
          size="sm"
          variant="secondary"
          busy={undoing.isPending}
          onClick={() => undoing.mutate()}
        >
          Undo
        </Button>
      </section>
    );
  }
  // Under a whole plan that was worked on since, one press would leave stops without a trip around them.
  const much = draft && doc.version > (turn.end?.version ?? Infinity);
  const undo = sure ? (
    <span className="flex gap-1.5">
      <Button
        size="sm"
        variant="secondary"
        disabled={undoing.isPending}
        onClick={() => setSure(false)}
      >
        Keep it
      </Button>
      <Button size="sm" variant="danger" busy={undoing.isPending} onClick={() => undoing.mutate()}>
        Take back the plan
      </Button>
    </span>
  ) : (
    <Button
      size="sm"
      variant="secondary"
      busy={undoing.isPending}
      onClick={() => (much ? setSure(true) : undoing.mutate())}
    >
      Undo
    </Button>
  );
  // One change needs no line of its own for the way back.
  const single = rows.length === 1 && !draft && !details;
  return (
    <section
      aria-label="What changed"
      className={cx('rounded-lg bg-mist', single ? 'py-2 pr-2 pl-3' : 'px-3 py-2.5')}
    >
      <header
        className={cx('flex justify-between gap-3', single ? 'items-center' : 'items-baseline')}
      >
        <h3 className={cx('font-semibold', single && 'mr-auto')}>
          {details
            ? prices
              ? `${about.label} and ${plural(prices, 'estimate')} changed`
              : about.label === 'Trip details'
                ? 'Trip details filled in'
                : `${about.label} changed`
            : draft
              ? // Days that were there before are not this answer's work.
                stopsPerDay.reduce((sum, n) => sum + n, 0) > added
                ? `${plural(added, 'stop')} added`
                : `${plural(added, 'stop')} over ${plural(stopsPerDay.length, 'day')}`
              : sentence(countText(rows))}
        </h3>
        {receipt.projectedDeltaIdr !== 0 && (
          <span
            className={cx('text-sm font-semibold whitespace-nowrap', cleanSavings && 'text-ok')}
          >
            {receipt.projectedIdr === receipt.projectedDeltaIdr
              ? `${formatIdr(receipt.projectedDeltaIdr)} in all`
              : signedIdr(receipt.projectedDeltaIdr)}
          </span>
        )}
        {single && undo}
      </header>
      {draft && (
        <DayButtons
          stopsPerDay={stopsPerDay}
          none={turn.end?.status === 'completed' ? 'Free' : 'Not planned'}
        />
      )}
      {!details && (!draft || all) && (
        <ul className={cx('flex flex-col gap-1', single ? 'mt-1.5 -ml-1' : 'mt-2')}>
          {(all ? rows : rows.slice(0, SHORT)).map((row) => (
            <ChangeRow
              key={`${row.entity}-${row.id}`}
              row={row}
              version={turn.version}
              // Most rows say the same, so only the odd one out says what happened to it.
              action={row.action === common && row.action !== 'removed' ? null : ACTION[row.action]}
            />
          ))}
        </ul>
      )}
      {!single && (
        <footer className="mt-2 flex min-h-8 flex-wrap items-center gap-2 border-t border-ink/8 pt-2 text-sm">
          {rows.length > SHORT && !details && (
            <button
              type="button"
              aria-expanded={all}
              onClick={() => setAll(!all)}
              className="hit mr-auto shrink-0 rounded-sm font-semibold text-signal hover:underline"
            >
              {all ? 'Show fewer' : draft ? 'Show every stop' : 'Show all changes'}
            </button>
          )}
          <span
            className={cx(
              'flex flex-1 items-center gap-1.5 text-slate',
              // Two texts and a button need a line more in a narrow panel.
              kept > 0 && rows.length > SHORT && !details && 'order-first basis-full',
            )}
          >
            {kept > 0 && (
              <>
                <LockSimpleIcon weight="fill" className="size-3.5" aria-hidden />
                {plural(kept, 'locked or booked stop')} untouched
              </>
            )}
          </span>
          {undo}
        </footer>
      )}
    </section>
  );
}
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const NAMES = new Intl.ListFormat('en-GB');

/** What stayed because the traveler said no. True as well when another way was found since. */
function keptText(doc: TripDocument, approval: Approval): string {
  const { ops } = approval;
  const dates = newDates(approval) && doc.brief.dates.value;
  if (dates) return `Your trip stays ${dateSpan(dates.startDate, dates.endDate)}`;
  const kept = ops.flatMap((op) => ('itemId' in op ? (doc.items[op.itemId] ?? []) : []));
  const [first] = kept;
  if (!first || kept.some((i) => i.id !== first.id)) return 'You kept your plan as it was';
  return first.startTime && first.dayId
    ? `${first.label} stays at ${first.startTime}`
    : `${first.label} stays as it is`;
}

/** Answers a proposal, by its button or in words. */
async function decideOn(tripId: string, turn: Turn, approvalId: string, how: 'approve' | 'reject') {
  await savedVersion(tripId);
  const { approval, trip } = await persist(() => data().approvals[how]({ approvalId }));
  const asked = turn.approvals.find((a) => a.id === approvalId);
  // The answer and the changed plan arrive together, or the card would show the plan of afterwards as
  // a proposal without any change.
  queryClient.setQueryData<Approval[]>(
    ['approvals', tripId, trip.version],
    queryClient
      .getQueriesData<Approval[]>({ queryKey: ['approvals', tripId] })
      .at(-1)?.[1]
      ?.map((a) => (a.id === approvalId ? approval : a)),
  );
  acceptTrip(trip);
  if (approval.status === 'approved') {
    // An answer that was taken back before has something to take back again.
    patchTurn(tripId, turn.run.id, (t) => ({ ...t, undone: null }));
    // The same way back as on the card, so both say the same afterwards.
    rememberEdit(tripId, turn.run.turnId, outcomeText(trip, approval, asked?.receipt), () =>
      undoTurn(tripId, turn),
    );
  }
  // Answered the other way in another window, which counts.
  if (how === 'reject' && approval.status === 'approved') {
    toast({
      message: 'You approved this in another window already. Undo takes it back',
      tone: 'info',
      key: 'trip',
    });
  } else if (how === 'approve' && approval.status === 'rejected') {
    toast({
      message: 'You kept your plan in another window already. Ask again to change it',
      tone: 'info',
      key: 'trip',
    });
  }
  void queryClient.invalidateQueries({ queryKey: ['approvals', tripId] });
}

/** A change Koper may not make alone, with everything that would follow from it. */
function ApprovalCard({
  turn,
  approval,
  asked,
  last,
  onAgain,
}: {
  turn: Turn;
  approval: Approval | undefined;
  /** Nothing was said after it. */
  last: boolean;
  asked: Turn['approvals'][number];
  onAgain: () => void;
}) {
  const { id, doc, live } = useTrip();
  const approvals = useApprovals().data;
  // Asked again for the same thing, in other words.
  const newer =
    approval !== undefined &&
    (approvals?.some(
      (a) =>
        a.createdAt > approval.createdAt &&
        a.targets.some((t) => approval.targets.some((o) => o.id === t.id && o.group === t.group)),
    ) ??
      false);
  const decide = useMutation({
    mutationFn: (how: 'approve' | 'reject') => decideOn(id, turn, asked.id, how),
  });
  // Next to the buttons, which a message over the page would cover on a phone.
  const failed = decide.isError && (
    <p role="alert" className="mt-2 text-sm font-medium text-stop">
      {errorSentence(decide.error)}
    </p>
  );
  const undoing = useMutation({ mutationFn: () => undoTurn(id, turn, true) });
  if (!approval) return <Skeleton className="h-28 rounded-lg bg-warn-wash/50" />;
  if (approval.status !== 'pending') {
    const outdated = approval.status === 'stale' || approval.status === 'expired';
    const approved = approval.status === 'approved';
    const replaced = approval.status === 'stale' && newer;
    const flown = approval.ops.some((op) => {
      const item = 'itemId' in op ? doc.items[op.itemId] : undefined;
      return item?.type === 'flight' && isBooked(bookingOf(doc, item));
    });
    const parked = newDates(approval)
      ? itemsInDay(doc, null).filter((i) => isBooked(bookingOf(doc, i)))
      : [];
    // Days that came with the new dates have no plan yet.
    const empty = newDates(approval) ? daysToFill(doc).slice(0, 2) : [];
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-mist py-2 pr-2 pl-3 text-sm">
        <span className="min-w-40 flex-1">
          <span className="block font-semibold">
            {approved
              ? turn.undone
                ? 'Taken back'
                : outcomeText(doc, approval, asked.receipt)
              : approval.status === 'rejected'
                ? keptText(doc, approval)
                : replaced
                  ? 'A newer proposal took its place'
                  : approval.status === 'stale'
                    ? 'Your plan changed since, so this no longer fits'
                    : 'This proposal has expired'}
          </span>
          {approved && !turn.undone && (parked.length > 0 || flown) && (
            <span className="block text-slate">
              {parked.length > 0
                ? `${plural(parked.length, 'booking')} ${parked.length === 1 ? 'waits' : 'wait'} in Ideas until you rebook and add the new file.`
                : 'Your ticket has not changed. Change it with the airline, then add the new file.'}
            </span>
          )}
          {!approved && turn.approvals[0]?.id !== asked.id && (
            <span className="text-slate">{approvalTitle(doc, approval).replace(/\?$/, '')}</span>
          )}
        </span>
        {approved && !turn.undone && empty.length > 0 && !parked.length && (
          <Button size="sm" onClick={() => void sendMessage(id, `Fill ${empty.join(' and ')}`)}>
            Fill {empty.join(' and ')}
          </Button>
        )}
        {approved && !turn.undone && approval.workRemaining && last && (
          <Button size="sm" onClick={() => void sendMessage(id, CONTINUE)}>
            {CONTINUE}
          </Button>
        )}
        {approved && !turn.undone && (
          <Button
            size="sm"
            variant="secondary"
            busy={undoing.isPending}
            onClick={() => undoing.mutate()}
          >
            Undo
          </Button>
        )}
        {outdated && !replaced && (
          <Button size="sm" variant="secondary" onClick={onAgain}>
            Ask again
          </Button>
        )}
      </div>
    );
  }
  const preview = previewOps(
    doc,
    approval.ops,
    { actor: 'agent', turnId: approval.turnId, baseVersion: doc.version, now: live.now },
    live,
  );
  const ok = preview.status === 'ok' ? preview : null;
  const receipt = ok?.receipt.stored ?? asked.receipt;
  const effects = ok?.receipt.live;
  const rows = tellingChanges(receipt);
  const clashes = effects?.introduced.filter((d) => d.severity !== 'info') ?? [];
  const nights = clashes.filter((d) => d.code === 'NO_LODGING_NIGHT');
  // One cause can push many stops. They are named together instead of explained one by one.
  const pushed = [
    ...new Set(clashes.flatMap((d) => doc.items[d.itemIds.at(-1) ?? '']?.label ?? [])),
  ];
  const warnings =
    pushed.length > 1
      ? [`${pushed.length} stops would no longer fit: ${NAMES.format(pushed)}`]
      : [
          ...clashes.filter((d) => nights.length < 2 || !nights.includes(d)).map((d) => d.message),
          ...(nights.length > 1 ? [`No stay for ${nights.length} nights`] : []),
        ];
  const dates = newDates(approval) !== undefined;
  const effect = dates && ok ? dateEffects(doc, ok.doc) : null;
  // New dates are what the traveler asked for, unless something booked cannot come along.
  const risky = effect ? effect.booked.length > 0 || effect.stranded !== null : clashes.length > 0;
  const ticket = rows
    .map((row) => doc.items[row.id])
    .find((i) => i && i.type === 'flight' && isBooked(bookingOf(doc, i)));
  // Nothing stands in for a stop that goes, nor for new dates, so there is no way around them.
  const evadable = !dates && !approval.ops.every((op) => op.type === 'remove_item');
  const approve = (
    <Button
      size="sm"
      variant={risky ? 'secondary' : 'primary'}
      busy={decide.isPending && decide.variables === 'approve'}
      onClick={() => !decide.isPending && decide.mutate('approve')}
    >
      {risky ? 'Approve anyway' : 'Approve'}
    </Button>
  );
  const keep = (
    <Button
      size="sm"
      variant={!evadable && risky ? 'primary' : 'secondary'}
      busy={decide.isPending && decide.variables === 'reject'}
      onClick={() => !decide.isPending && decide.mutate('reject')}
    >
      Keep my plan
    </Button>
  );
  const around = evadable && (
    <Button
      size="sm"
      variant={risky ? 'primary' : 'secondary'}
      onClick={() => void adaptApproval(id, asked.id)}
    >
      Work around it
    </Button>
  );
  if (effect) {
    const change = receipt.changes.find((c) => c.entity === 'brief' && c.id === 'dates');
    const follows = [
      effect.along > 0 &&
        `${plural(effect.along, 'stop')} ${effect.along === 1 ? 'moves' : 'move'} along`,
      effect.ideas > 0 &&
        `${plural(effect.ideas, 'stop')} ${effect.ideas === 1 ? 'goes' : 'go'} to Ideas`,
    ].filter((x) => x !== false);
    return (
      <section
        aria-label="Needs your approval"
        className="rounded-lg bg-warn-wash p-3 text-sm ring-1 ring-warn/20 ring-inset"
      >
        {change && (
          <p className="text-base leading-6">
            <FromTo row={change} />
          </p>
        )}
        {(follows.length > 0 || receipt.projectedDeltaIdr !== 0) && (
          <p className="mt-0.5">
            {[...follows, receipt.projectedDeltaIdr !== 0 && signedIdr(receipt.projectedDeltaIdr)]
              .filter(Boolean)
              .join(', ')}
          </p>
        )}
        {effect.stranded && (
          <p className="mt-2.5 flex items-start gap-1.5 font-medium">
            <WarningIcon weight="fill" className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden />
            {effect.stranded}
          </p>
        )}
        {effect.booked.length > 0 && (
          <>
            <p className="mt-2.5 flex items-start gap-1.5 font-medium">
              <WarningIcon
                weight="fill"
                className="mt-0.5 size-3.5 shrink-0 text-warn"
                aria-hidden
              />
              Booked for the old dates. These wait in Ideas until you rebook them:
            </p>
            <ul className="mt-1.5 flex flex-col gap-1">
              {effect.booked.map((i) => (
                <li
                  key={i.id}
                  className="flex min-h-9 items-center gap-2 rounded-md bg-paper py-0.5 pr-2.5 pl-1"
                >
                  <Obj name={objectFor(i.label, i.type)} className="size-6 shrink-0" />
                  <span className="min-w-0 flex-1 truncate font-medium">{i.label}</span>
                  <span className="shrink-0 text-xs text-slate">
                    {bookingOf(doc, i)?.paymentStatus === 'paid' ? 'Paid' : 'Pay later'}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {failed}
        <div className="mt-3 flex flex-wrap gap-1.5">
          {risky ? keep : approve}
          {risky ? approve : keep}
        </div>
      </section>
    );
  }
  return (
    <section
      aria-label="Needs your approval"
      className="rounded-lg bg-warn-wash p-3 ring-1 ring-warn/20 ring-inset"
    >
      <ul className="flex flex-col gap-1.5 text-sm">
        {rows.slice(0, 6).map((row) => {
          const item = row.entity === 'item' ? doc.items[row.id] : undefined;
          const nextItem = row.entity === 'item' ? ok?.doc.items[row.id] : undefined;
          const shown = item ?? nextItem;
          const booking =
            (item
              ? bookingOf(doc, item)
              : row.entity === 'booking'
                ? doc.bookings[row.id]
                : null) ?? null;
          const booked = isBooked(booking);
          const userPrice = booking?.priceSource === 'user_edited';
          const diffs = ok ? differences(doc, ok.doc, row) : [];
          return (
            <li
              key={`${row.entity}-${row.id}`}
              className="flex items-start gap-2 rounded-md bg-paper/90 px-2.5 py-2 shadow-card"
            >
              {shown && (
                <Obj name={objectFor(shown.label, shown.type)} className="mt-0.5 size-6 shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {item?.dayId && <DayDot doc={doc} dayId={item.dayId} />}
                  <span className="font-semibold text-ink">{item?.label ?? row.label}</span>
                  {item?.locked && (
                    <LockSimpleIcon
                      weight="fill"
                      className="size-3.5 shrink-0 text-slate"
                      role="img"
                      aria-label="Locked"
                    />
                  )}
                  {booked && (
                    <span className="text-xs font-medium text-slate">
                      {booking?.paymentStatus === 'paid' ? 'Paid' : 'Booked'}
                    </span>
                  )}
                  {!booked && userPrice && (
                    <span className="text-xs font-medium text-slate">Your price</span>
                  )}
                </div>
                {diffs.map(({ was, is }) => (
                  <span key={`${was}-${is}`} className="mt-0.5 block leading-snug">
                    <span className="text-slate line-through decoration-slate/50">
                      <span className="sr-only">Now </span>
                      {was}
                    </span>
                    <ArrowRightIcon className="mx-1 inline size-3 text-slate" aria-hidden />
                    <span className="inline-block font-semibold text-ink">
                      <span className="sr-only">becomes </span>
                      {is}
                    </span>
                  </span>
                ))}
                {!diffs.length && (
                  <span className="mt-0.5 block text-slate">
                    {plannedText(doc, ok?.doc ?? null, row)}
                  </span>
                )}
              </div>
            </li>
          );
        })}
        {rows.length > 6 && <li className="px-1 text-ink/80">and {rows.length - 6} more</li>}
      </ul>
      <div className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
        {receipt.projectedDeltaIdr !== 0 && (
          <Tag tone="paper">{signedIdr(receipt.projectedDeltaIdr)}</Tag>
        )}
        {effects?.travelDeltaMin != null && effects.travelDeltaMin !== 0 && (
          <Tag tone="paper">
            {effects.travelDeltaMin > 0 ? '+' : '−'}
            {minutes(Math.abs(effects.travelDeltaMin))} on the road
          </Tag>
        )}
      </div>
      {warnings.map((text) => (
        <p key={text} className="mt-1.5 flex items-start gap-1.5 text-sm">
          <WarningIcon weight="fill" className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden />
          {text}
        </p>
      ))}
      {ticket && (
        <p className="mt-2 text-sm">
          Your ticket stays the same. Change the flight with the airline first.
        </p>
      )}
      {failed}
      {/* The best way out takes a row of its own when three do not fit in one. */}
      <div
        className={cx(
          'mt-3 gap-1.5',
          risky && around ? 'grid grid-cols-2 *:first:col-span-2' : 'flex flex-wrap',
        )}
      >
        {risky ? around : approve}
        {keep}
        {risky ? approve : around}
      </div>
    </section>
  );
}

/** With more words there is a wish in them, and that is for Koper. */
const FEW_WORDS = 4;

// --- writing ---------------------------------------------------------------------------------------

function Composer({ koper }: { koper: KoperState }) {
  const trip = useTrip();
  const { text, scope, send } = useCompose();
  const open = useDesk((s) => s.koper);
  const box = useRef<HTMLTextAreaElement>(null);
  const approvals = useApprovals().data;
  const { active, sending, problem } = koper;
  const [stopping, setStopping] = useState<string | null>(null);
  const ended = useSessionEnded();
  // On wide screens the page beside it says so, but it can be scrolled away from there.
  const [refused, setRefused] = useState(false);
  const about = scopeName(trip, scope);
  const scopeItem = scope?.itemId ? trip.doc.items[scope.itemId] : undefined;
  const scopeDayId = scope?.dayId ?? scopeItem?.dayId ?? null;
  const hasScopeDay = scopeDayId !== null && dayNumber(trip.doc, scopeDayId) > 0;

  /** During a run the message joins it, unless `stop` says that it comes instead. */
  const submit = async ({ stop = false } = {}) => {
    const message = text.trim();
    if (!message || sending) return;
    // What came before decides what a short answer is about, so it waits for that.
    if (koper.loading) return useCompose.setState({ send: true });
    useCompose.setState({ text: '', scope: null, send: false });
    // In a window that was left open, the last change on screen may not be the last one.
    if (asksToUndo(message) && (await catchUp(trip.id))) {
      useCompose.setState({ text: message, scope });
      toast({
        message: 'There is a newer answer from another window. Send again to undo that one',
        tone: 'info',
        key: 'trip',
      });
      return;
    }
    const last = koper.turns.at(-1);
    // "Yes" answers a proposal, also after a question in between. A bare "ok" only right below it.
    const open = openTurn(koper.turns, approvals);
    const proposal = waiting(open, approvals);
    const reply = proposal && replyIn(message);
    // "Undo that" is the Undo button of the last change, said in words. Right below a proposal,
    // "cancel that" is about the proposal.
    const back = reply === 'reject' && open === last ? null : toUndo(trip.id, message, approvals);
    if (back && (await changedElsewhere(trip.id))) {
      useCompose.setState({ text: message, scope });
      toast({
        message:
          'The last change was made by hand, and not from this page. Change it back in the plan',
        tone: 'info',
        key: 'trip',
      });
      return;
    }
    // While Koper works, "Only day 2" is about the work.
    const place = !active && message.split(/\s+/).length <= FEW_WORDS && placeOf(trip.doc, message);
    if (place) return openDialog(place);
    if (back === 'by hand') return undo(trip.id);
    if (back?.whole) {
      // Every stop would go, and two words are too few to be sure of that.
      document.getElementById(`turn-${back.turn.run.id}`)?.scrollIntoView({ block: 'end' });
      toast({
        message: 'Undo below the plan takes all of it back',
        tone: 'info',
        key: 'trip',
      });
      return;
    }
    // Further up, its card is out of sight, so a message says what happened.
    if (back) return undoTurn(trip.id, back.turn, back.turn === last);
    if (
      open &&
      reply &&
      (open === last ||
        (isClear(message) && !last?.question) ||
        /approve|my (?:plan|dates)|around/i.test(message)) &&
      !(reply === 'adapt' && newDates(proposal))
    ) {
      if (reply === 'adapt') return void adaptApproval(trip.id, proposal.id);
      try {
        await decideOn(trip.id, open, proposal.id, reply);
        document.getElementById(`turn-${open.run.id}`)?.scrollIntoView({ block: 'nearest' });
      } catch (error) {
        toast({ message: errorText(error), tone: 'problem' });
      }
      return;
    }
    // Whatever goes wrong, the words come back.
    const sent = await sendMessage(trip.id, message, scope, { stop });
    setRefused(!sent);
    if (!sent && !useCompose.getState().text) useCompose.setState({ text: message, scope });
  };
  // A button elsewhere already said everything. During a run it waits for the traveler's word.
  useEffect(() => {
    if (!send || koper.loading) return;
    useCompose.setState({ send: false });
    if (!active) void submit();
  });
  useEffect(() => {
    if (!open || send || !matchMedia('(pointer: fine)').matches) return;
    // The panel is still hidden in the frame that opens it, and hidden things take no focus.
    const frame = requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
    // Asking about another stop while the panel is open moves the cursor there too.
  }, [open, scope, send]);

  // The button that was pressed is gone or off a moment later, and the next thing to do is here. On
  // touch screens the keyboard would come up with it.
  const keepFocus = () => {
    const fine = matchMedia('(pointer: fine)').matches;
    (fine ? box.current : box.current?.closest('aside'))?.focus({ preventScroll: true });
  };
  const busy = sending !== null || active !== null;
  const both = active !== null && text.trim().length > 0;
  useEffect(() => {
    if (open && busy && document.activeElement === document.body) keepFocus();
  }, [open, busy]);
  // Safari and Firefox do not support CSS `field-sizing: content` yet; grow the box smoothly there.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || (typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content'))) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [text, open]);

  return (
    <form
      className="pb-safe shrink-0 border-t border-rule px-3 pt-2.5 md:px-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (active && !text.trim()) {
          const { id } = active.run;
          setStopping(id);
          // When the request is lost, the button has to be there for another try.
          void stopRun(id).then((sent) => !sent && setStopping((now) => (now === id ? null : now)));
          keepFocus();
        } else void submit();
      }}
    >
      {ended && (
        <SignedOut className={cx('mb-2', !refused && 'lg:hidden')}>
          Sign in to talk to Koper. Your message is kept.
        </SignedOut>
      )}
      {problem && !ended && (
        <div
          role="alert"
          className="mb-2 flex items-start gap-2 rounded-md bg-stop-wash py-2 pr-1.5 pl-3 text-sm"
        >
          <span className="flex-1">{problem}</span>
          <button
            type="button"
            aria-label="Dismiss"
            className="hit grid size-5 place-items-center rounded-full"
            onClick={() => clearProblem(trip.id)}
          >
            <XIcon />
          </button>
        </div>
      )}
      <div className="rounded-xl bg-paper p-1.5 shadow-card ring-1 ring-edge/45 transition-[box-shadow] duration-180 ring-inset focus-within:shadow-raised focus-within:ring-ink/75">
        {(about || text.length > 3500) && (
          <div className="mb-1 flex items-center gap-2">
            {about && (
              <span className="ml-1 inline-flex h-6.5 max-w-full animate-fade items-center gap-1.5 rounded-full bg-well pr-1 pl-1.5 text-xs font-medium">
                {hasScopeDay && <DayDot doc={trip.doc} dayId={scopeDayId} />}
                {scopeItem && (
                  <Obj
                    name={objectFor(scopeItem.label, scopeItem.type)}
                    className="size-4 shrink-0"
                  />
                )}
                <span className="truncate">About {about}</span>
                <button
                  type="button"
                  aria-label={`Not only about ${about}`}
                  className="hit grid size-4.5 shrink-0 place-items-center rounded-full hover:bg-rule"
                  onClick={() => useCompose.setState({ scope: null })}
                >
                  <XIcon weight="bold" className="size-2.5" />
                </button>
              </span>
            )}
            {text.length > 3500 && (
              <span className="ml-auto pr-1.5 text-2xs text-slate">{text.length} / 4000</span>
            )}
          </div>
        )}
        <div className="flex items-end gap-1.5">
          <IconButton
            size="sm"
            label="Attach booking file"
            className={cx('text-slate hover:text-ink', both && 'max-sm:hidden')}
            onClick={() =>
              openDialog({ kind: 'proof', ...(scope?.itemId ? { itemId: scope.itemId } : {}) })
            }
          >
            <PaperclipIcon weight="bold" />
          </IconButton>
          <textarea
            ref={box}
            rows={1}
            value={text}
            maxLength={4000}
            enterKeyHint="send"
            data-composer
            aria-label="Message to Koper"
            placeholder={
              about
                ? `Ask about ${about}`
                : active
                  ? 'Add something while Koper works'
                  : koper.turns.at(-1)?.question
                    ? 'Write your answer'
                    : Object.keys(trip.doc.items).length
                      ? 'Ask for a change'
                      : 'Describe your trip'
            }
            onChange={(e) => useCompose.setState({ text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              void submit();
            }}
            className={cx(
              'field-sizing-content max-h-36 min-h-8 min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 placeholder:text-slate focus:outline-none',
              both && 'max-sm:px-1.5',
            )}
          />
          {both && (
            <Button
              size="sm"
              variant="quiet"
              className="animate-fade"
              disabled={sending !== null}
              onClick={() => void submit({ stop: true })}
            >
              Stop and send
            </Button>
          )}
          <SendButton
            mode={active && !text.trim() ? 'stop' : 'send'}
            busy={
              sending !== null ||
              (send && koper.loading) ||
              (active !== null && stopping === active.run.id)
            }
            disabled={!active && !text.trim()}
          />
        </div>
      </div>
    </form>
  );
}

const SEND_LABEL = { send: 'Send', stop: 'Stop' } as const;

/** One button that turns into what it does now. */
function SendButton({
  mode,
  busy,
  disabled,
}: {
  mode: keyof typeof SEND_LABEL;
  busy: boolean;
  disabled: boolean;
}) {
  const icon = 'absolute size-4 transition-[opacity,scale] duration-180 ease-settle';
  const gone = 'scale-50 opacity-0';
  return (
    <button
      type="submit"
      aria-label={SEND_LABEL[mode]}
      title={SEND_LABEL[mode]}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      className={cx(
        'hit flex h-8 shrink-0 items-center rounded-full bg-ink text-sm font-semibold text-white transition-[background-color,opacity,scale] duration-150 hover:bg-ink-soft active:scale-[0.96]',
        disabled && !busy && 'opacity-30',
      )}
    >
      <span aria-hidden className="relative grid size-8 place-items-center">
        <CircleNotchIcon className={cx(icon, busy ? 'animate-spin' : gone)} />
        <ArrowUpIcon weight="bold" className={cx(icon, (busy || mode === 'stop') && gone)} />
        <StopIcon weight="fill" className={cx(icon, (busy || mode !== 'stop') && gone)} />
      </span>
    </button>
  );
}

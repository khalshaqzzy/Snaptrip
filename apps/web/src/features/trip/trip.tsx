import { itemsInDay, parseTripPrompt, type Approval, type TripDocument } from '@snaptrip/shared';
import {
  ArrowCounterClockwiseIcon,
  ArrowLeftIcon,
  CalendarDotsIcon,
  CheckIcon,
  CircleNotchIcon,
  DotsThreeIcon,
  MapTrifoldIcon,
  PlusIcon,
  ShareNetworkIcon,
  SlidersHorizontalIcon,
  SparkleIcon,
  WalletIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useViewTransitionState } from 'react-router';
import { AccountMenu, dockItem, TabDock } from '../../app/shell.js';
import { useMediaQuery, useOnline, useTitle } from '../../lib/hooks.js';
import { GoogleMark, useSessionEnded, useSignIn } from '../../app/session.js';
import { useClosedByBack } from '../../ui/back.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { EmptyState, Notice, Offline } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { MoneyStrip } from '../../ui/money.js';
import { leaving, Swap } from '../../ui/motion.js';
import { Obj, objectsForDays } from '../../ui/objects.js';
import { Menu, MenuItem } from '../../ui/overlay.js';
import { Segmented } from '../../ui/segmented.js';
import { errorCode } from '../../lib/data/client.js';
import { mediaUrl } from '../../lib/data/media.js';
import { plural } from '../../lib/format.js';
import { usePlacePhoto } from '../explore/queries.js';
import { SignedInOnly, SignedOut } from '../account/gate.js';
import { AddDialog } from './add.js';
import { askKoper } from './ask.js';
import { BriefLine, BriefDialog, PACES } from './brief.js';
import { approvalTitle } from './changes.js';
import { BudgetView, moneyOf, unpricedStops } from './budget.js';
import { wrongFare } from './price.js';
import {
  openDialog,
  setDesk,
  TripContext,
  useDesk,
  useTrip,
  useTripModel,
  type View,
} from './context.js';
import { BookDialog, BookedDialog, ReturnCheck, useReturnCheck } from './book.js';
import { useProofs } from './files.js';
import { FlightsDialog } from './flights.js';
import { StaysDialog } from './stays.js';
import { DayPanel } from './day.js';
import { clashView } from './clash.js';
import {
  retrySaving,
  settleClash,
  undo,
  useEdits,
  useShownTrip,
  useTripQuery,
  withClash,
} from './edits.js';
import {
  FirstQuestion,
  KoperPanel,
  moodOf,
  openTurn,
  ReadingRequest,
  useApprovals,
  retryText,
  waiting,
} from './koper.js';
import { MapSoon, TripMap } from './map.js';
import { COLUMNS, keepLook, lookFor, opened, PlannedSoon, TripSkeleton, wasAt } from './opening.js';
import { ProofDialog } from './proof.js';
import { RemixDialog, useIsCopy } from './remix.js';
import { RideDialog } from './ride.js';
import { pathColor, ToolDot } from './route.js';
import {
  markSeen,
  reconnect,
  resumeRun,
  useConversationRead,
  useKoper,
  type Koper as KoperState,
} from './runs.js';
import {
  activity,
  daysIn,
  daysToPlan,
  isWorking,
  latestThoughtHeading,
  routeOf,
  type Turn,
} from './turns.js';
import { dayNumber } from './when.js';
import { TripForGuests, TripUnavailable } from './unavailable.js';

export default function TripPage() {
  const { tripId = '' } = useParams();
  return (
    <SignedInOnly
      title="Sign in to open this trip"
      text="Trips are private. Only the person who made one can open it."
      keep
      loading={<TripSkeleton />}
      guest={TripForGuests}
    >
      <Loaded key={tripId} tripId={tripId} />
    </SignedInOnly>
  );
}

const MOST_WAIT_MS = 3000;
function Loaded({ tripId }: { tripId: string }) {
  const query = useTripQuery(tripId);
  const [again] = useState(opened.again);
  const [was] = useState(() => wasAt(tripId));
  useEffect(() => void (opened.again = false), []);
  // What Koper says stands above the plan, so after a reload both come at once.
  const talked = useConversationRead(tripId);
  // The plan is not kept waiting for long when what was said cannot be read.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), MOST_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  const doc = useShownTrip(tripId, query.data);
  // A trip opens where a trip starts, not where the last one was left.
  useState(() =>
    setDesk({
      view: was?.view ?? 'plan',
      day: was?.day ?? 1,
      open: null,
      hint: null,
      fresh: [],
      // Koper stood next to the outline of a new trip already.
      koper:
        was?.koper ??
        (lookFor(tripId)?.tripId === null && matchMedia('(min-width: 64rem)').matches),
      dialog: null,
    }),
  );
  // Deleted in another tab, so what is still in memory is no trip any more.
  if (errorCode(query.error) === 'NOT_FOUND')
    return <TripUnavailable error={query.error} onRetry={() => void query.refetch()} />;
  if (doc && query.data && (talked || waited || !again))
    return (
      <Desk tripId={tripId} doc={doc} version={query.data.version} scroll={was?.scroll ?? 0} />
    );
  if (query.isError)
    return <TripUnavailable error={query.error} onRetry={() => void query.refetch()} />;
  return <TripSkeleton />;
}

function Desk({
  tripId,
  doc,
  version,
  scroll,
}: {
  tripId: string;
  doc: TripDocument;
  version: number;
  /** Where the page was before a reload. */
  scroll: number;
}) {
  const koper = useKoper(tripId);
  const blank = Object.keys(doc.items).length === 0;
  // The days of a new trip are known before Koper has said which one it starts with.
  const opening =
    blank && (koper.loading || koper.sending !== null || koper.active?.steps.length === 0);
  const planning = useMemo(
    () => (opening ? new Set(doc.days.map((_, i) => i + 1)) : daysToPlan(koper.active)),
    [opening, doc.days, koper.active],
  );
  // A copy is fitted to its new dates in one go. Later requests leave the other days as they are.
  const copied = useIsCopy(tripId);
  // After a lost connection the answer can be here before the plan it is about.
  const last = koper.turns.at(-1);
  const behind = last !== undefined && daysIn(last) && last.version > version;
  // Until a first plan is finished, its gaps and clashes are still being worked on.
  const settling =
    opening ||
    behind ||
    (koper.active !== null &&
      (daysIn(koper.active) || (copied && koper.active.run.id === koper.turns[0]?.run.id)));
  const trip = useTripModel(tripId, doc, version, planning, settling);
  const chosen = useDesk((s) => s.view);
  const empty = doc.days.length === 0 && Object.keys(doc.items).length === 0;
  // With nothing planned, Koper's question is the page, and a panel would only repeat it.
  const question =
    empty && !koper.active && !koper.sending && koper.turns.at(-1)?.question
      ? koper.turns.at(-1)
      : null;
  // What the traveler asked for stays in view until there is a day to show.
  const said = koper.sending?.prompt ?? koper.active?.run.prompt ?? null;
  // The page that led here knows the words before the conversation has been read.
  const from = (useLocation().state as { prompt?: string } | null)?.prompt;
  const known = doc.brief.destinations.value.length > 0;
  // Without a place Koper asks for one first, so no plan is announced that does not come.
  const heard = said ?? (koper.loading ? from : undefined);
  const reading =
    empty && !known && heard !== undefined && parseTripPrompt(heard).destination === null
      ? heard
      : null;
  const talking = useDesk((s) => s.koper) && !question && reading === null;
  // Plan, map and Koper need a large screen to stand side by side. On a laptop the map steps back.
  const wide = useMediaQuery(talking ? '(min-width: 90rem)' : '(min-width: 64rem)');
  // Below this width it lies over the page, which cannot be used then.
  const small = useMediaQuery('(max-width: 63.99rem)');
  const covered = small && talking;
  useBackAfterReload(doc, talking, scroll);
  const dialog = useDesk((s) => s.dialog);
  // The map stands beside the plan on wide screens, so it has no view of its own there.
  const view: View = wide && chosen === 'map' ? 'plan' : chosen;
  // On a phone these are pages of their own, so going back leads to the plan first.
  useClosedByBack(small && view !== 'plan', () => setDesk({ view: 'plan' }));
  useClosedByBack(covered, () => setDesk({ koper: false }));
  useTitle(doc.brief.title.value);
  useShortcuts(tripId);
  useKeptScroll(view);
  useEffect(() => {
    document.documentElement.style.setProperty('--dock', '4.25rem');
    return () => void document.documentElement.style.removeProperty('--dock');
  }, []);

  // Messages stand under the map, so they never cover the stop that is being edited.
  useEffect(() => {
    const { style } = document.documentElement;
    if (wide) style.setProperty('--toast-left', talking ? '36vw' : 'calc(50vw + 0.75rem)');
    return () => void style.removeProperty('--toast-left');
  }, [wide, talking]);

  // Google counts every new map, so it is created once and then only hidden.
  const [mapped, setMapped] = useState(false);
  const onMap = wide ? view === 'plan' : view === 'map';
  if (onMap && !mapped) setMapped(true);
  // A trip that is being planned opens with Koper next to it, where there is room for both.
  // A trip without a stop is being planned, so the page has its final shape from the first frame.
  const greet = koper.loading ? (blank ? true : null) : koper.active !== null;
  const greeted = useRef(false);
  useLayoutEffect(() => {
    if (greet === null || greeted.current) return;
    greeted.current = true;
    if (greet && matchMedia('(min-width: 64rem)').matches) setDesk({ koper: true });
  }, [greet]);
  useFresh(koper, doc);
  const asking = koper.turns.findLast((t) => t.question && t !== koper.active);
  const wish = said ? (asking?.run.prompt ?? said) : koper.loading ? (from ?? null) : null;
  const coming = empty && (koper.loading || wish !== null);
  // The name is on the photo first, and in the bar once that has scrolled away.
  const [onPhoto, setOnPhoto] = useState(true);
  const planned = !empty || coming;
  const headline =
    onPhoto &&
    !question &&
    (!coming || known) &&
    planned &&
    (wide ? view !== 'budget' : view === 'plan');

  return (
    <TripContext value={trip}>
      <div
        className={cx(
          'min-h-dvh lg:transition-[padding-right] lg:duration-260 lg:ease-settle',
          talking && 'lg:pr-100',
        )}
      >
        <Bar
          tripId={tripId}
          view={view}
          wide={wide}
          koper={koper}
          inert={covered}
          bare={question != null || (coming && !known)}
          coming={coming}
          named={!headline}
        />
        <main
          id="main"
          inert={covered}
          className={cx(
            'page pt-2.5 md:pt-3.5',
            // The map takes what the bar, the head and the tabs leave, so its whole edge is in view.
            onMap && !wide
              ? 'flex min-h-[calc(100dvh-3.3125rem)] flex-col pb-[calc(4rem+max(0.75rem,env(safe-area-inset-bottom)))] md:min-h-[calc(100dvh-3.8125rem)] md:pb-3.5'
              : // Room below the last stop, so a message in the corner never lies on it for good.
                'pb-28 md:pb-20',
            // Beside Koper the plan keeps its width instead of pulling names and prices apart.
            talking && !wide && view === 'plan' && 'lg:max-w-184',
          )}
        >
          <h1 className="sr-only">{doc.brief.title.value}</h1>
          {!question && (!coming || known) && (
            <TripHead
              wide={wide}
              cost={view !== 'budget' && planned}
              slim={view === 'map'}
              news={koper.unseen !== null && !talking}
              onTitle={setOnPhoto}
            />
          )}
          {coming && !known && reading === null && <RequestHead wish={wish} wide={wide} />}
          {!question && reading === null && <Attention tripId={tripId} koper={koper} />}
          {empty || coming ? (
            reading !== null ? (
              <ReadingRequest words={asking?.run.prompt ?? reading} />
            ) : coming ? (
              <PlanComing wide={wide} />
            ) : question ? (
              <FirstQuestion turn={question} />
            ) : (
              <NewTrip />
            )
          ) : (
            <>
              <div
                className={cx(
                  'mt-2.5 md:mt-3',
                  view === 'budget' && 'hidden',
                  onMap && !wide ? 'flex flex-1 flex-col' : 'grid items-start gap-3',
                  wide && COLUMNS,
                )}
              >
                <div className={cx('min-w-0', view === 'map' && 'hidden')}>
                  <DayPanel />
                </div>
                {(mapped || onMap) && (
                  <TripMap
                    full={!wide}
                    className={cx('lg:sticky lg:top-18', !onMap && 'hidden')}
                    size={wide ? 'h-[calc(100dvh-15rem)] max-h-240 min-h-100' : 'min-h-80 flex-1'}
                  />
                )}
              </div>
              {view === 'budget' && (
                <div className="mt-2.5 animate-view-in md:mt-3">
                  <BudgetView />
                </div>
              )}
            </>
          )}
        </main>
        {!question && (!coming || known) && <Dock view={view} koper={koper} />}
        <div
          aria-hidden
          className={cx(
            'fixed inset-0 z-40 bg-ink/25 backdrop-blur-[2px] transition-opacity duration-260 ease-settle max-md:hidden lg:hidden',
            talking ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
          onClick={() => setDesk({ koper: false })}
        />
        <div
          className={cx(
            'fixed inset-y-0 right-0 z-40 w-full bg-paper duration-260 ease-settle md:w-100 md:border-l md:border-ink/8',
            // Visible at once when it opens, so the message box can take the focus.
            talking
              ? 'max-lg:shadow-lift transition-transform'
              : 'invisible translate-x-full transition-[transform,visibility]',
          )}
        >
          <KoperPanel koper={koper} />
        </div>
      </div>
      <BriefDialog />
      <AddDialog />
      <FlightsDialog />
      <StaysDialog />
      <BookDialog />
      <BookedDialog />
      <ProofDialog />
      <RemixDialog working={koper.active !== null} />
      <RideDialog legId={dialog?.kind === 'ride' ? dialog.legId : null} />
    </TripContext>
  );
}

/** Shows what Koper changed: the day it is on, with the stops marked for a moment. */
function useFresh({ active, turns }: KoperState, doc: TripDocument): void {
  /** The run whose changes are still to be shown. */
  const was = useRef<string | null>(null);
  const last = turns.at(-1);
  // The run can end before the trip with its changes has arrived.
  const arrived = doc.version >= (last?.version ?? 0);
  useEffect(() => {
    if (active) {
      was.current = active.run.id;
      return;
    }
    if (!was.current || !arrived) return;
    const ended = was.current;
    was.current = null;
    if (last?.run.id !== ended) return;
    const changes = last.receipt?.changes ?? [];
    const changed = changes.flatMap((c) =>
      c.entity === 'item' && c.action !== 'removed' ? (doc.items[c.id] ?? []) : [],
    );
    // A whole new plan was watched as it came in.
    if (!changed.length || changed.length > 6) return;
    const days = changed.map((i) => dayNumber(doc, i.dayId)).sort((a, b) => a - b);
    // Stops that only went to Ideas are no reason to leave the day they came from.
    const left = changes.find((c) => c.action === 'parked')?.from?.day;
    const to = days.find(Boolean) ?? left;
    setDesk((s) => ({
      fresh: changed.map((i) => i.id),
      ...(to && !days.includes(s.day) && { day: to, open: null }),
    }));
    const timer = setTimeout(() => setDesk({ fresh: [] }), 2200);
    return () => clearTimeout(timer);
    // Only the end of a run counts, not later edits to the same trip.
  }, [active, last, arrived]);
}

/** A reload comes back to the same day at the same place, and looks like it while it loads. */
function useBackAfterReload(doc: TripDocument, talking: boolean, scroll: number) {
  const photo = usePlacePhoto(doc.brief.destinations.value[0]);
  useLayoutEffect(() => {
    if (scroll) scrollTo({ top: scroll });
  }, []);
  useEffect(() => {
    const keep = () => {
      const { view, day } = useDesk.getState();
      keepLook({
        tripId: doc.id,
        title: doc.brief.title.value,
        place: doc.brief.destinations.value[0] ?? '',
        photo: photo ?? null,
        head: document.getElementById('trip-head')?.offsetHeight ?? null,
        at: {
          view,
          day,
          scroll: scrollY,
          koper: talking,
          strip: document.getElementById('koper-strip') !== null,
        },
      });
    };
    addEventListener('pagehide', keep);
    return () => removeEventListener('pagehide', keep);
  }, [doc, talking, photo]);
}

/** Each view keeps its own place on the page. */
function useKeptScroll(view: View) {
  const places = useRef<Partial<Record<View, number>>>({});
  const current = useRef(view);
  useEffect(() => {
    const keep = () => void (places.current[current.current] = scrollY);
    addEventListener('scroll', keep, { passive: true });
    return () => removeEventListener('scroll', keep);
  }, []);
  useLayoutEffect(() => {
    if (current.current === view) return;
    current.current = view;
    scrollTo({ top: places.current[view] ?? 0 });
  }, [view]);
}

function useShortcuts(tripId: string) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [role=dialog]');
      if (e.key === 'z' && !typing) {
        e.preventDefault();
        void undo(tripId);
      }
      if (e.key === 'k') {
        e.preventDefault();
        askKoper('');
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [tripId]);
}

function Bar({
  tripId,
  view,
  wide,
  koper: state,
  inert,
  bare,
  coming,
  named: titled,
}: {
  tripId: string;
  view: View;
  wide: boolean;
  koper: KoperState;
  inert: boolean;
  /** Koper's first question is the page, and there is nothing to act on yet. */
  bare: boolean;
  /** The days are on their way, and what acts on them has its place already. */
  coming: boolean;
  /** Says the name of the trip, unless the page does so right below. */
  named: boolean;
}) {
  const { doc, settling } = useTrip();
  const named = doc.days.length > 0 || doc.brief.title.provenance !== 'assumed';
  const dated = doc.days.length > 0 || coming;
  const { history, queue, undoing } = useEdits(tripId);
  const koper = useDesk((s) => s.koper);
  const navigate = useNavigate();
  const last = queue.at(-1) ?? history.at(-1);
  const undoLabel = last ? `Undo: ${last.label}` : 'Nothing to undo';
  const mod =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
  return (
    <header
      inert={inert}
      className="sticky top-0 z-30 border-b border-ink/6 bg-mist/90 backdrop-blur-lg"
    >
      <div className="page flex h-13 items-center gap-1 md:h-15 md:gap-2">
        <Link
          to="/trips"
          viewTransition
          aria-label="My trips"
          title="My trips"
          className="hit -ml-2.5 grid size-9.5 shrink-0 place-items-center rounded-full hover:bg-ink/6"
        >
          <ArrowLeftIcon weight="bold" className="size-4.5" />
        </Link>
        <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
          <button
            type="button"
            title="Trip details"
            onClick={() => openDialog({ kind: 'brief' })}
            inert={!titled}
            aria-hidden={!titled}
            className={cx(
              'display -my-2 min-w-0 truncate rounded-sm py-2 text-lg transition-[opacity,transform] duration-220 ease-settle hover:underline hover:decoration-ink/30 hover:underline-offset-4 md:text-xl',
              titled
                ? 'translate-y-0 opacity-100'
                : 'pointer-events-none max-w-0 -translate-y-1 opacity-0',
            )}
          >
            {named ? doc.brief.title.value : 'New trip'}
          </button>
          {!bare && <SaveState tripId={tripId} titled={titled} quiet={koper} />}
        </div>
        <Segmented<View>
          label="View"
          className={cx('max-md:hidden', (bare || !dated) && 'hidden!')}
          value={view}
          onChange={(next) => setDesk({ view: next })}
          options={[
            { value: 'plan', label: 'Plan' },
            ...(wide ? [] : [{ value: 'map' as const, label: 'Map' }]),
            { value: 'budget', label: 'Budget' },
          ]}
        />
        <div className="flex items-center gap-1.5 md:ml-1">
          <IconButton
            label={undoLabel}
            title={last ? `${undoLabel} (${mod}Z)` : undoLabel}
            className={cx(bare && 'hidden!')}
            idle={!last || undoing}
            onClick={() => void undo(tripId)}
          >
            <ArrowCounterClockwiseIcon weight="bold" />
          </IconButton>
          {dated &&
            !bare &&
            (settling || coming ? (
              // Half a plan is nothing to show to others.
              <Button variant="secondary" disabled className="max-md:hidden">
                Publish
              </Button>
            ) : (
              <Button asChild variant="secondary" className="max-md:hidden">
                <Link to={`/trip/${tripId}/publish`} viewTransition>
                  Publish
                </Link>
              </Button>
            ))}
          <Button
            // An open panel has its own way to close, and the title needs the room.
            className={cx('pl-2.5 max-md:hidden', (koper || bare) && 'hidden!')}
            title={`Ask Koper (${mod}K)`}
            aria-expanded={koper}
            data-opens-koper
            icon={<KoperFace koper={state} onInk />}
            onClick={() => askKoper('')}
          >
            Ask Koper
          </Button>
          <span className="md:hidden">
            <Menu
              trigger={
                <IconButton label="More for this trip">
                  <DotsThreeIcon weight="bold" />
                </IconButton>
              }
            >
              <MenuItem
                icon={<SlidersHorizontalIcon />}
                onSelect={() => openDialog({ kind: 'brief' })}
              >
                Trip details
              </MenuItem>
              {doc.days.length > 0 && (
                <MenuItem
                  icon={<ShareNetworkIcon />}
                  disabled={settling}
                  onSelect={() =>
                    void navigate(`/trip/${tripId}/publish`, { viewTransition: true })
                  }
                >
                  Publish
                </MenuItem>
              )}
            </Menu>
          </span>
          <span className="max-md:hidden">
            <AccountMenu />
          </span>
        </div>
      </div>
    </header>
  );
}

/** Whether what you see is also what is saved. */
function SaveState({
  tripId,
  titled,
  quiet,
}: {
  tripId: string;
  /** Next to the trip's name there is only room for the mark. */
  titled: boolean;
  quiet: boolean;
}) {
  const { queue, failure, clash, undoing } = useEdits(tripId);
  const waiting = queue.length > 0 || undoing;
  return (
    <span
      role="status"
      title={failure || clash || waiting ? undefined : 'Every change is saved'}
      className="flex shrink-0 items-center gap-1 text-xs whitespace-nowrap text-slate max-sm:self-center"
    >
      {failure || clash ? (
        <button
          type="button"
          className="hit flex items-center gap-1 rounded-sm font-medium text-stop"
          onClick={() => scrollTo({ top: 0, behavior: 'smooth' })}
        >
          <WarningCircleIcon weight="fill" className="size-3.5" aria-hidden />
          Not saved
        </button>
      ) : waiting ? (
        <>
          <CircleNotchIcon className="size-3.5 animate-spin" aria-hidden />
          <span className={cx(titled && 'max-sm:sr-only')}>Saving</span>
        </>
      ) : (
        <>
          <CheckIcon weight="bold" className="size-3 text-ok" aria-hidden />
          <span
            className={cx(titled && 'max-sm:sr-only', titled && quiet && 'max-[90rem]:sr-only')}
          >
            Saved
          </span>
        </>
      )}
    </span>
  );
}

/** Where the trip goes and what it costs, in one card over the plan. */
function TripHead({
  wide,
  cost,
  slim,
  news,
  onTitle,
}: {
  wide: boolean;
  cost: boolean;
  slim: boolean;
  news: boolean;
  /** Whether the name of the trip can be read here. */
  onTitle: (visible: boolean) => void;
}) {
  const { doc } = useTrip();
  const chosenDay = useDesk((s) => s.day);
  const activeDay = Math.min(Math.max(chosenDay, 1), Math.max(1, doc.days.length));
  const roomy = useMediaQuery('(min-width: 40rem)');
  // The photo of the card or the form that led here grows into this one, and back.
  const moving = useViewTransitionState(`/trip/${doc.id}`);
  const photo = usePlacePhoto(doc.brief.destinations.value[0]);
  // The large opening belongs to the plan. The map needs the height, the budget opens with its total.
  const opening = cost && (wide || !slim);
  const title = useRef<HTMLParagraphElement>(null);
  const accent = useMemo(
    () =>
      doc.days.length > 0
        ? (objectsForDays(
            doc.days.slice(0, activeDay).map((d) => ({ stops: itemsInDay(doc, d.id) })),
          ).at(-1) ?? 'map')
        : 'map',
    [doc, activeDay],
  );
  useEffect(() => {
    if (!opening || !title.current) return;
    const observer = new IntersectionObserver(([e]) => onTitle(e!.isIntersecting), {
      rootMargin: '-60px 0px 0px',
    });
    observer.observe(title.current);
    return () => observer.disconnect();
  }, [opening, onTitle]);
  if (!cost) return <BriefLine onPhoto={false} news={news} />;
  return (
    <div
      id="trip-head"
      className={cx('overflow-hidden rounded-xl', opening && wide && `grid gap-3 ${COLUMNS}`)}
    >
      <div
        className={cx(
          dayClass(activeDay),
          'relative isolate flex min-w-0 px-4 text-white [--color-focus:white]',
          photo ? !(moving && photo) && 'bg-ink' : 'trip-hero ring-1 ring-white/12 ring-inset',
          opening
            ? cx(
                'flex-col justify-between gap-2.5 overflow-hidden pt-3.5 pb-2.5',
                wide ? 'min-h-34 rounded-xl shadow-card' : 'min-h-28 sm:min-h-32',
              )
            : 'items-center overflow-hidden py-2.5 md:min-h-18',
        )}
      >
        {photo ? (
          <div
            style={moving ? { viewTransitionName: 'cover' } : undefined}
            data-cover={moving ? (wide ? 'wide' : 'head') : undefined}
            className="absolute inset-0 -z-10 bg-ink"
          >
            <img
              src={mediaUrl(photo.url)}
              alt=""
              className={cx(
                'size-full object-cover',
                // On the way through the sign-in it was here already.
                photo.url !== lookFor(doc.id)?.photo?.url && 'animate-fade',
              )}
            />
            {/* Dark where the words are, and the place itself where they end. */}
            <span
              aria-hidden
              className={cx(
                'absolute inset-0',
                opening
                  ? cx(
                      'bg-linear-to-t from-ink/90',
                      // On a phone the words take most of the height.
                      wide ? 'via-ink/55 via-52% to-ink/15' : 'via-ink/60 via-62% to-ink/15',
                    )
                  : 'bg-ink/55',
              )}
            />
          </div>
        ) : (
          <svg
            aria-hidden
            viewBox="0 0 320 140"
            fill="none"
            className="pointer-events-none absolute -top-6 -right-8 -z-10 h-44 w-80 opacity-[0.1]"
          >
            <circle cx="245" cy="64" r="36" stroke="currentColor" strokeWidth="1" />
            <circle cx="245" cy="64" r="64" stroke="currentColor" strokeWidth="1" />
            <circle cx="245" cy="64" r="94" stroke="currentColor" strokeWidth="1" />
            <circle cx="245" cy="64" r="126" stroke="currentColor" strokeWidth="1" />
          </svg>
        )}
        {opening && (
          <div
            style={moving ? leaving('words-trip-meta') : undefined}
            className="flex items-start justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {doc.days.length > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-2.5 py-1 text-xs font-medium text-white/95 ring-1 ring-white/15 backdrop-blur-xs">
                  <span aria-hidden className="flex items-center gap-0.5">
                    {doc.days.slice(0, 7).map((d, i) => (
                      <span
                        key={d.id}
                        className={cx(
                          dayClass(i + 1),
                          'h-1.5 rounded-full bg-tint transition-[width,opacity] duration-220 ease-settle',
                          i + 1 === activeDay ? 'w-3.5 opacity-100' : 'w-1.5 opacity-65',
                        )}
                      />
                    ))}
                  </span>
                  <span>{plural(doc.days.length, 'day')}</span>
                </span>
              )}
              <span className="inline-flex items-center rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white/85 ring-1 ring-white/12 backdrop-blur-xs">
                {PACES[doc.brief.pace.value]}
              </span>
            </div>
            {!photo && (
              <span
                aria-hidden
                className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 ring-1 ring-white/15 backdrop-blur-xs max-sm:hidden"
              >
                <Obj key={accent} name={accent} className="size-7 animate-land" />
              </span>
            )}
          </div>
        )}
        <div className="min-w-0">
          {opening && (
            <p
              ref={title}
              aria-hidden
              style={moving ? { viewTransitionName: 'cover-title' } : undefined}
              className={cx(
                'display w-fit max-w-full truncate text-shadow-photo',
                wide ? 'text-3xl leading-9' : 'text-2xl leading-7',
              )}
            >
              {doc.brief.title.value}
            </p>
          )}
          <div
            style={moving ? leaving('words-trip') : undefined}
            className={cx('min-w-0', opening ? 'mt-0.5 text-sm' : 'flex-1')}
          >
            <BriefLine onPhoto news={news} />
          </div>
        </div>
      </div>
      {cost && (
        <Cost
          ticks={roomy ? 84 : 48}
          flat={!wide}
          moving={moving}
          className={cx(slim && !wide && 'max-md:hidden')}
        />
      )}
    </div>
  );
}

function Cost({
  className,
  ticks,
  flat,
  moving = false,
}: {
  className?: string;
  ticks: number;
  /** Hangs under the photo, as one card with it. */
  flat: boolean;
  /** The photo is on its way here or away, and this comes after it. */
  moving?: boolean;
}) {
  const trip = useTrip();
  return (
    <button
      type="button"
      onClick={() => {
        setDesk({ view: 'budget' });
        // This card goes, and the total it leads to takes the focus.
        requestAnimationFrame(() =>
          document.getElementById('budget')?.focus({ preventScroll: true }),
        );
      }}
      className={cx(
        'group block w-full text-left',
        flat
          ? // Its ground comes with the page, so there is no hole under the photo on its way here.
            '-mt-px bg-ink focus-visible:-outline-offset-2 focus-visible:outline-white!'
          : 'rounded-xl transition-[transform,box-shadow] duration-180 ease-settle hover:-translate-y-0.5 hover:shadow-raised active:scale-[0.99]',
        className,
      )}
    >
      <span className="sr-only">Open the budget. Trip cost </span>
      <span className="block h-full" style={moving && flat ? leaving('words-cost') : undefined}>
        <MoneyStrip
          {...moneyOf(trip)}
          unpriced={unpricedStops(trip.doc).length}
          wrong={wrongFare(trip.doc)}
          pending={trip.planning.size > 0 || trip.settling}
          inside
          ticks={ticks}
          flush={flat}
          tall={!flat}
          className={cx(flat ? 'rounded-b-xl' : 'flex h-full flex-col justify-center')}
        />
      </span>
    </button>
  );
}

/** The one thing that needs the traveler now. More than one would compete. */
function Attention({ tripId, koper }: { tripId: string; koper: KoperState }) {
  const { doc, liveFailed } = useTrip();
  const talking = useDesk((s) => s.koper);
  const ended = useSessionEnded();
  const last = koper.turns.at(-1);
  // “Nothing is paid yet” is wrong once something is, so an answer from before a change is no news.
  const [opened] = useState(doc.version);
  // Runs of before the version was kept say nothing about the plan of now.
  const about = last?.end ? (last.end.version ?? 0) : Infinity;
  const approvals = useApprovals().data;
  // An open proposal comes before newer news.
  const open = koper.active ? undefined : openTurn(koper.turns, approvals);
  const pending = waiting(open, approvals);
  const back = useReturnCheck();
  const online = useOnline();
  const unread = useProofs(tripId).data?.find((p) => p.status === 'pending_confirmation');
  const { clash, failure, queue } = useEdits(tripId);
  const { signIn, busy } = useSignIn({
    title: 'Sign in to save your changes',
    next: 'Your changes are kept in this tab.',
  });
  if (failure) {
    return (
      <Notice
        tone="stop"
        role="alert"
        className="mt-2.5"
        title={
          failure.signIn ? 'Sign in again to save your changes' : 'Your changes are not saved yet'
        }
        action={
          failure.signIn ? (
            <Button size="sm" busy={busy} icon={<GoogleMark />} onClick={signIn}>
              Continue with Google
            </Button>
          ) : (
            <Button size="sm" onClick={() => retrySaving(tripId)}>
              Try again
            </Button>
          )
        }
      >
        {failure.signIn ? 'You were signed out.' : failure.reason} Your edits stay in this tab.
      </Notice>
    );
  }
  if (clash) {
    return <ClashNotice tripId={tripId} clash={clash} later={queue.length} />;
  }
  if (!online)
    return <Offline className="mt-2.5">What you change here is kept and saved then.</Offline>;
  if (ended) {
    return (
      <SignedOut className="mt-2.5">
        Sign in to carry on. What you write here stays in this tab.
      </SignedOut>
    );
  }
  // The strip has its place from the start, so the plan does not move down when it has news.
  const blank = !Object.keys(doc.items).length;
  if (!talking && (koper.sending ? !last || blank : koper.loading && !last && blank)) {
    return <KoperSoon />;
  }
  if (!talking && last) {
    const asks = pending !== undefined || (last.question !== null && koper.unseen !== null);
    const cut = last.end?.status === 'interrupted';
    // It changed nothing, so it has no version, and is still news.
    const failed = last.end?.status === 'failed';
    if (
      koper.active ||
      asks ||
      cut ||
      (koper.unseen && !back.check && (failed || opened <= about))
    ) {
      return (
        <KoperNews
          turn={open ?? last}
          first={koper.turns.length === 1}
          pending={pending}
          asks={asks}
          lost={koper.lost}
          old={!failed && doc.version > about}
          onDismiss={asks || cut || koper.active ? null : () => markSeen(tripId, last.run.id)}
        />
      );
    }
  }
  if (back.check) return <ReturnCheck check={back.check} onLater={back.later} />;
  if (unread) {
    return (
      <Notice
        className="mt-2.5"
        title={`${unread.fileName} is waiting for your check`}
        action={
          <Button size="sm" onClick={() => openDialog({ kind: 'proof', proofId: unread.id })}>
            Check it
          </Button>
        }
      >
        Nothing from it is in your plan yet.
      </Notice>
    );
  }
  if (liveFailed) {
    return (
      <Notice className="mt-2.5" title="Travel times could not be checked">
        The plan still works. Times return when Google Maps answers again.
      </Notice>
    );
  }
  return null;
}

/** The same thing was changed in two windows, and only the traveler knows which one counts. */
function ClashNotice({
  tripId,
  clash,
  later,
}: {
  tripId: string;
  clash: NonNullable<ReturnType<typeof useEdits>['clash']>;
  /** Changes made since, which wait for the choice. */
  later: number;
}) {
  const { doc } = useTrip();
  const { name, removed, values } = clashView(doc, withClash(doc, clash), clash.conflicts);
  return (
    <Notice
      tone="warn"
      role="alert"
      className="mt-2.5"
      title={`${name ?? 'This trip'} was ${removed ? 'removed' : 'also changed'} in another window`}
      action={
        removed ? (
          <Button size="sm" onClick={() => settleClash(tripId, 'theirs')}>
            OK
          </Button>
        ) : (
          <span className="flex gap-1.5">
            <Button size="sm" onClick={() => settleClash(tripId, 'mine')}>
              Use this change
            </Button>
            <Button size="sm" variant="secondary" onClick={() => settleClash(tripId, 'theirs')}>
              Keep the other
            </Button>
          </span>
        )
      }
    >
      {removed ? (
        `Your change here no longer applies: ${clash.edit.label}.`
      ) : values ? (
        <>
          <span className="block">This change: {values.mine}</span>
          <span className="block">The other: {values.other}</span>
        </>
      ) : (
        `Your change here: ${clash.edit.label}.`
      )}
      {later > 0 && (
        <span className="block">
          {plural(later, 'later change')} {later === 1 ? 'waits' : 'wait'} for your choice.
        </span>
      )}
    </Notice>
  );
}

/** The strip of a run that has just been asked for. */
function KoperSoon() {
  return (
    <div
      id="koper-strip"
      className="mt-2.5 flex min-h-15.5 items-center gap-x-2.5 rounded-xl bg-paper pr-2 pl-3 shadow-card"
    >
      <Koper mood="busy" className="size-7 shrink-0" />
      <p role="status" className="min-w-0 flex-1 font-medium">
        Thinking
      </p>
      <Button size="sm" variant="soft" data-opens-koper onClick={() => setDesk({ koper: true })}>
        Follow
      </Button>
    </div>
  );
}

/** Koper's latest word while its panel is closed. */
function KoperNews({
  turn,
  first,
  pending,
  asks,
  lost,
  old,
  onDismiss,
}: {
  turn: Turn;
  /** Its first piece of work on this trip. */
  first: boolean;
  pending: Approval | undefined;
  asks: boolean;
  /** The connection to it is gone, and it goes on by itself. */
  lost: boolean;
  /** The trip was changed after it. */
  old: boolean;
  onDismiss: (() => void) | null;
}) {
  const { doc } = useTrip();
  const working = isWorking(turn);
  const step = turn.steps.find((s) => s.status === 'active');
  const looking = turn.tools.findLast((t) => t.step === step?.id);
  const runningTool = turn.tools.findLast((t) => t.state === 'running');
  const thought = latestThoughtHeading(turn);
  const failed = turn.end?.status === 'failed';
  const cut = turn.end?.status === 'interrupted';
  const text = lost
    ? 'The connection was lost'
    : working
      ? // The lookup stands below it then.
        (step?.label ?? activity(turn))
      : asks
        ? (turn.question?.question ??
          (pending ? approvalTitle(doc, pending) : 'Koper has a question'))
        : old && /Rp/.test(turn.end?.message ?? '')
          ? 'Koper answered before your last change'
          : (turn.end?.message ?? 'Koper is done');
  const changed = turn.receipt !== null && turn.receipt.changes.length > 0;
  // A copied trip is measured against its original, not against an empty page.
  const compare = useIsCopy(doc.id) && first && !working && !asks && !failed && !cut;
  return (
    <div
      id="koper-strip"
      className={cx(
        // As high while Koper works as after it, so the plan below stays where it is.
        'relative mt-2.5 flex min-h-15.5 items-center gap-x-2.5 overflow-hidden rounded-xl pr-2 pl-3 shadow-card transition-colors duration-220',
        pending && !working ? 'bg-warn-wash/70 ring-1 ring-warn/25 ring-inset' : 'bg-paper',
        working && turn.steps.length > 0 ? 'pt-1 pb-3' : 'py-1 sm:py-1.5',
      )}
    >
      <Koper
        mood={
          lost
            ? 'worried'
            : working
              ? 'busy'
              : asks
                ? 'asking'
                : failed || cut
                  ? 'worried'
                  : 'happy'
        }
        className="size-7 shrink-0"
      />
      <p
        role="status"
        className={cx(
          'min-w-0 flex-1 font-medium',
          // An answer ends in its amount, which a phone would cut in half.
          !working && 'line-clamp-2 max-sm:line-clamp-3 max-sm:text-sm max-sm:leading-4.5',
        )}
      >
        {working ? (
          <>
            <span className="block truncate leading-5">{text}</span>
            {lost || turn.retry ? (
              <span className="block truncate text-xs leading-4.5 text-slate">
                {turn.retry && !lost ? retryText(turn.retry) : 'Koper may be done by now'}
              </span>
            ) : step ? (
              <span
                aria-hidden
                className="flex items-center gap-1.5 text-xs leading-4.5 text-slate"
              >
                {looking && <ToolDot state={looking.state} />}
                <Swap className="truncate">
                  {looking?.text ?? (/^day/i.test(step.label) ? 'Choosing stops' : 'Working on it')}
                </Swap>
              </span>
            ) : (
              (runningTool || (thought && thought.toLowerCase() !== text.toLowerCase())) && (
                <span
                  aria-hidden
                  className="flex items-center gap-1.5 text-xs leading-4.5 text-slate"
                >
                  {runningTool ? (
                    <ToolDot state={runningTool.state} />
                  ) : (
                    <SparkleIcon
                      weight="fill"
                      className="size-3 shrink-0 animate-breathe text-koper motion-reduce:animate-none"
                    />
                  )}
                  <Swap className="truncate">{runningTool ? runningTool.text : thought!}</Swap>
                </span>
              )
            )}
          </>
        ) : (
          text
        )}
      </p>
      <Button
        size="sm"
        data-opens-koper
        variant={asks ? 'primary' : 'soft'}
        onClick={() => {
          if (lost) return reconnect(doc.id);
          if (cut) void resumeRun(doc.id, turn.run);
          if (compare) openDialog({ kind: 'remix' });
          else setDesk({ koper: true });
        }}
      >
        {lost ? (
          'Connect again'
        ) : asks ? (
          'Answer'
        ) : cut ? (
          'Continue'
        ) : working ? (
          'Follow'
        ) : compare ? (
          <span>
            Compare<span className="max-sm:sr-only"> with the original</span>
          </span>
        ) : changed ? (
          // A first plan changed nothing yet.
          turn.receipt?.changes.some((c) => c.entity === 'item' && c.action !== 'added') ||
          !turn.steps.length ? (
            onDismiss ? (
              <span>
                <span className="max-sm:sr-only">See </span>
                <span className="max-sm:capitalize">changes</span>
              </span>
            ) : (
              'See changes'
            )
          ) : (
            'Details'
          )
        ) : (
          'Open'
        )}
      </Button>
      {onDismiss && (
        <IconButton label="Dismiss" size="sm" onClick={onDismiss}>
          <XIcon weight="bold" />
        </IconButton>
      )}
      {working && turn.steps.length > 0 && (
        <span aria-hidden className="absolute inset-x-3 bottom-1.5 flex gap-1">
          {routeOf(turn).map((row) => (
            <span key={row.id} className="h-1 flex-1 overflow-hidden rounded-full bg-ink/8">
              <span
                className={cx(
                  'block h-full origin-left rounded-full transition-transform duration-420 ease-settle',
                  row.state === 'active' && 'animate-breathe',
                )}
                style={{
                  background: pathColor(row),
                  transform: `scaleX(${row.state === 'done' ? 1 : row.state === 'active' ? 0.5 : 0})`,
                }}
              />
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

/** The first days are on their way. Nobody knows yet how many there are, or when. */
function PlanComing({ wide }: { wide: boolean }) {
  return (
    <div className={cx('mt-2.5 grid items-start gap-3 md:mt-3', wide && COLUMNS)}>
      <section
        role="status"
        aria-label="Setting up your trip"
        className="day-1 tinted rounded-2xl p-2.5 text-deep sm:p-3"
      >
        <p className="px-1 text-sm font-medium">Day 1</p>
        <h2 className="display px-1 pb-3 text-xl sm:text-2xl">Setting up your days</h2>
        <div className="flex flex-col gap-1.5">
          {[0, 1, 2, 3].map((i) => (
            <PlannedSoon key={i} />
          ))}
        </div>
      </section>
      {wide && (
        <div className="relative h-[calc(100dvh-15rem)] max-h-240 min-h-100 overflow-hidden rounded-2xl shadow-card">
          <MapSoon />
        </div>
      )}
    </div>
  );
}

/** While the name of the place is on its way, the request itself heads the page. */
function RequestHead({ wish, wide }: { wish: string | null; wide: boolean }) {
  return (
    <div className={cx('overflow-hidden rounded-xl', wide && `grid gap-3 ${COLUMNS}`)}>
      <div
        className={cx(
          'flex flex-col justify-end bg-ink bg-[radial-gradient(120%_120%_at_0%_0%,#2b2e37,#16181d_62%)] px-3.5 text-white',
          // As high as the head with its photo, so nothing moves when that one comes.
          wide ? 'min-h-34 rounded-xl py-3.5' : 'min-h-36 pt-4 pb-2.5',
        )}
      >
        <p className="text-sm text-white/75">You asked for</p>
        <p className={cx('display line-clamp-2', wide ? 'text-2xl' : 'text-xl')}>
          {wish ?? 'A new trip'}
        </p>
      </div>
      <Cost ticks={wide ? 84 : 48} flat={!wide} />
    </div>
  );
}

/** A trip without a plan yet. */
function NewTrip() {
  const { doc } = useTrip();
  const place = doc.brief.destinations.value[0];
  return (
    <EmptyState
      art={<Koper className="size-16" />}
      title="Nothing planned yet"
      action={
        <>
          <Button onClick={() => askKoper('')}>
            {place ? `Plan ${place}` : 'Describe your trip'}
          </Button>
          <Button
            variant="secondary"
            icon={<PlusIcon weight="bold" />}
            onClick={() => openDialog({ kind: 'brief' })}
          >
            Set the dates yourself
          </Button>
        </>
      }
    >
      {place
        ? `Tell Koper what you like, and it plans ${place} day by day. You can also fill in the details.`
        : 'Say where you want to go and for how long, or fill in the trip details.'}
    </EmptyState>
  );
}

const VIEWS = [
  { value: 'plan', label: 'Plan', icon: CalendarDotsIcon },
  { value: 'map', label: 'Map', icon: MapTrifoldIcon },
  { value: 'budget', label: 'Budget', icon: WalletIcon },
] as const;

/** Koper's face where its panel is opened: working, waiting for an answer, or with news. */
function KoperFace({ koper, onInk = false }: { koper: KoperState; onInk?: boolean }) {
  const approvals = useApprovals().data;
  const last = koper.turns.at(-1);
  const open = useDesk((s) => s.koper);
  const asks = Boolean(last?.question || openTurn(koper.turns, approvals));
  const news = !open && (koper.unseen !== null || (asks && !koper.active));
  return (
    <span className="relative">
      <Koper mood={moodOf(koper, asks)} className="size-6" />
      {news && (
        <span
          className={cx(
            'absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-signal ring-2',
            onInk ? 'ring-ink' : 'ring-paper',
          )}
        >
          <span className="sr-only">New message</span>
        </span>
      )}
    </span>
  );
}

function Dock({ view, koper }: { view: View; koper: KoperState }) {
  const open = useDesk((s) => s.koper);
  if (open) return null;
  return (
    <TabDock label="Views" active={view}>
      {VIEWS.map((v) => (
        <button
          key={v.value}
          type="button"
          aria-pressed={view === v.value}
          onClick={() => setDesk({ view: v.value })}
          className={dockItem(view === v.value)}
        >
          <v.icon weight={view === v.value ? 'fill' : 'regular'} className="size-5" aria-hidden />
          <span className="text-2xs">{v.label}</span>
        </button>
      ))}
      <button
        type="button"
        data-opens-koper
        onClick={() => askKoper('')}
        className={dockItem(false)}
      >
        {/* A little larger than the other icons, on the same line as them. */}
        <span className="-my-0.5 flex">
          <KoperFace koper={koper} />
        </span>
        <span className="text-2xs">Koper</span>
      </button>
    </TabDock>
  );
}

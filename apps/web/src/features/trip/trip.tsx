import type { Approval, TripDocument } from '@snaptrip/shared';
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
  WalletIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useViewTransitionState } from 'react-router';
import { AccountMenu, dockItem, TabDock } from '../../app/shell.js';
import { useMediaQuery, useTitle } from '../../lib/hooks.js';
import { GoogleMark, useSignIn } from '../../app/session.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { EmptyState, Notice, Skeleton } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { MoneyStrip } from '../../ui/money.js';
import { leaving, Swap } from '../../ui/motion.js';
import { Menu, MenuItem } from '../../ui/overlay.js';
import { Segmented } from '../../ui/segmented.js';
import { mediaUrl } from '../../lib/data/media.js';
import { usePlacePhoto } from '../explore/queries.js';
import { SignedInOnly } from '../account/gate.js';
import { AddDialog } from './add.js';
import { askKoper } from './ask.js';
import { BriefLine, BriefDialog } from './brief.js';
import { approvalTitle } from './changes.js';
import { BudgetView, moneyOf, unpricedStops } from './budget.js';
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
import { DayPanel, PlannedSoon } from './day.js';
import { retrySaving, settleClash, undo, useEdits, useShownTrip, useTripQuery } from './edits.js';
import { FirstQuestion, KoperPanel, moodOf, openTurn, useApprovals, waiting } from './koper.js';
import { MapSoon, TripMap } from './map.js';
import { ProofDialog } from './proof.js';
import { RemixDialog, useIsCopy } from './remix.js';
import { RideDialog } from './ride.js';
import { pathColor, ToolDot } from './route.js';
import {
  markSeen,
  resumeRun,
  useConversationRead,
  useKoper,
  type Koper as KoperState,
} from './runs.js';
import { activity, daysIn, daysToPlan, isWorking, routeOf, type Turn } from './turns.js';
import { dayNumber } from './when.js';
import { TripUnavailable } from './unavailable.js';

export default function TripPage() {
  const { tripId = '' } = useParams();
  return (
    <SignedInOnly
      title="Sign in to open this trip"
      text="Trips are private. Only the person who made one can open it."
      loading={<TripSkeleton />}
    >
      <Loaded key={tripId} tripId={tripId} />
    </SignedInOnly>
  );
}

/** A reload shows the same page again. Every other way in starts at the start. */
let reloading =
  (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)
    ?.type === 'reload';
const PANEL_KEY = 'koper-open';
const panelWasOpen = (tripId: string) => reloading && sessionStorage.getItem(PANEL_KEY) === tripId;

function Loaded({ tripId }: { tripId: string }) {
  const query = useTripQuery(tripId);
  const [again] = useState(reloading);
  const [beside] = useState(() => panelWasOpen(tripId));
  useEffect(() => void (reloading = false), []);
  // What Koper says stands above the plan, so after a reload both come at once.
  const talked = useConversationRead(tripId);
  const doc = useShownTrip(tripId, query.data);
  // A trip opens where a trip starts, not where the last one was left.
  useState(() =>
    setDesk({
      view: 'plan',
      day: 1,
      open: null,
      hint: null,
      fresh: [],
      koper: beside,
      dialog: null,
    }),
  );
  if (doc && query.data && (talked || !again))
    return <Desk tripId={tripId} doc={doc} version={query.data.version} />;
  if (query.isError)
    return <TripUnavailable error={query.error} onRetry={() => void query.refetch()} />;
  return <TripSkeleton />;
}

const COLUMNS = 'grid-cols-[minmax(0,1fr)_minmax(0,1.04fr)]';

function Desk({ tripId, doc, version }: { tripId: string; doc: TripDocument; version: number }) {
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
  // Until a first plan is finished, its gaps and clashes are still being worked on.
  const settling =
    opening ||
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
  const talking = useDesk((s) => s.koper) && !question;
  // Plan, map and Koper need a large screen to stand side by side. On a laptop the map steps back.
  const wide = useMediaQuery(talking ? '(min-width: 90rem)' : '(min-width: 64rem)');
  const covered = useMediaQuery('(max-width: 47.99rem)') && talking;
  useEffect(() => {
    if (talking) sessionStorage.setItem(PANEL_KEY, tripId);
    else sessionStorage.removeItem(PANEL_KEY);
  }, [talking, tripId]);
  const dialog = useDesk((s) => s.dialog);
  // The map stands beside the plan on wide screens, so it has no view of its own there.
  const view: View = wide && chosen === 'map' ? 'plan' : chosen;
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
  // The name is on the photo first, and in the bar once that has scrolled away.
  const [headline, setHeadline] = useState(false);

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
  // What the traveler asked for stays in view until there is a day to show.
  const said = koper.sending?.prompt ?? koper.active?.run.prompt ?? null;
  const asking = koper.turns.findLast((t) => t.question && t !== koper.active);
  // The page that led here knows the words before the conversation has been read.
  const from = (useLocation().state as { prompt?: string } | null)?.prompt;
  const wish = said ? (asking?.run.prompt ?? said) : koper.loading ? (from ?? null) : null;
  const coming = empty && (koper.loading || wish !== null);
  const known = doc.brief.destinations.value.length > 0;

  return (
    <TripContext value={trip}>
      <div className={cx('min-h-dvh', talking && 'lg:pr-100')}>
        <Bar
          tripId={tripId}
          view={view}
          wide={wide}
          koper={koper}
          inert={covered}
          bare={question != null || coming}
          named={!headline}
        />
        <main
          id="main"
          inert={covered}
          className={cx(
            // Room below the last stop, so a message in the corner never lies on it for good.
            'page pt-2.5 pb-28 md:pt-3.5 md:pb-20',
            // Beside Koper the plan keeps its width instead of pulling names and prices apart.
            talking && !wide && view === 'plan' && 'lg:max-w-184',
          )}
        >
          <h1 className="sr-only">{doc.brief.title.value}</h1>
          {!question && (!coming || known) && (
            <TripHead
              wide={wide}
              cost={view !== 'budget' && (!empty || coming)}
              slim={view === 'map'}
              news={koper.unseen !== null && !talking}
              onTitle={setHeadline}
            />
          )}
          {!question && !coming && <Attention tripId={tripId} koper={koper} />}
          {empty || coming ? (
            coming ? (
              <PlanComing wish={wish} wide={wide} known={known} />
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
                  'grid items-start gap-3',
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
                    size="max-lg:h-[calc(100dvh-13.5rem)] max-lg:min-h-80 max-md:h-[calc(100dvh-13.5rem-env(safe-area-inset-bottom))] lg:h-[calc(100dvh-15rem)] lg:max-h-240 lg:min-h-100"
                  />
                )}
              </div>
              {view === 'budget' && (
                <div className="mt-2.5 md:mt-3">
                  <BudgetView />
                </div>
              )}
            </>
          )}
        </main>
        {!question && !coming && <Dock view={view} koper={koper} />}
        {talking && (
          <div
            aria-hidden
            className="fixed inset-0 z-40 animate-fade bg-ink/25 max-md:hidden lg:hidden"
            onClick={() => setDesk({ koper: false })}
          />
        )}
        <div
          className={cx(
            'fixed inset-y-0 right-0 z-40 w-full border-l border-ink/8 bg-paper duration-260 ease-settle md:w-100',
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
    const changed = (last.receipt?.changes ?? []).flatMap((c) =>
      c.entity === 'item' && c.action !== 'removed' ? (doc.items[c.id] ?? []) : [],
    );
    // A whole new plan was watched as it came in.
    if (!changed.length || changed.length > 6) return;
    const days = changed.map((i) => dayNumber(doc, i.dayId)).sort((a, b) => a - b);
    // Stops that only went to Ideas are no reason to leave the day they came from.
    const to = days.find(Boolean);
    setDesk((s) => ({
      fresh: changed.map((i) => i.id),
      ...(to && !days.includes(s.day) && { day: to, open: null }),
    }));
    const timer = setTimeout(() => setDesk({ fresh: [] }), 2200);
    return () => clearTimeout(timer);
    // Only the end of a run counts, not later edits to the same trip.
  }, [active, last, arrived]);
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
  named: titled,
}: {
  tripId: string;
  view: View;
  wide: boolean;
  koper: KoperState;
  inert: boolean;
  /** Koper's first question is the page, and there is nothing to act on yet. */
  bare: boolean;
  /** Says the name of the trip, unless the page does so right below. */
  named: boolean;
}) {
  const { doc, settling } = useTrip();
  const named = doc.days.length > 0 || doc.brief.title.provenance !== 'assumed';
  const { history, queue, undoing } = useEdits(tripId);
  const koper = useDesk((s) => s.koper);
  const navigate = useNavigate();
  const last = queue.at(-1) ?? history.at(-1);
  const undoLabel = last ? `Undo: ${last.label}` : 'Nothing to undo';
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
            className={cx(
              'display -my-2 min-w-0 truncate rounded-sm py-2 text-lg transition-opacity duration-200 hover:underline hover:decoration-ink/30 hover:underline-offset-4 md:text-xl',
              !titled && 'hidden',
            )}
          >
            {named ? doc.brief.title.value : 'New trip'}
          </button>
          {!bare && <SaveState tripId={tripId} titled={titled} quiet={koper} />}
        </div>
        <Segmented<View>
          label="View"
          className={cx('max-md:hidden', (bare || !doc.days.length) && 'hidden!')}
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
            className={cx(bare && 'hidden!')}
            disabled={!last || undoing}
            onClick={() => void undo(tripId)}
          >
            <ArrowCounterClockwiseIcon weight="bold" />
          </IconButton>
          {doc.days.length > 0 &&
            (settling ? (
              // Half a plan is nothing to show to others.
              <Button variant="secondary" disabled className="max-md:hidden">
                Publish
              </Button>
            ) : (
              <Button asChild variant="secondary" className="max-md:hidden">
                <Link to={`/trip/${tripId}/publish`}>Publish</Link>
              </Button>
            ))}
          <Button
            // An open panel has its own way to close, and the title needs the room.
            className={cx('pl-2.5 max-md:hidden', (koper || bare) && 'hidden!')}
            aria-expanded={koper}
            icon={<KoperFace koper={state} />}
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
                  onSelect={() => void navigate(`/trip/${tripId}/publish`)}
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
  const { queue, failure } = useEdits(tripId);
  const waiting = queue.length > 0;
  return (
    <span
      role="status"
      title={failure || waiting ? undefined : 'Every change is saved'}
      className="flex shrink-0 items-center gap-1 text-xs whitespace-nowrap text-slate max-sm:self-center"
    >
      {failure ? (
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
  const roomy = useMediaQuery('(min-width: 40rem)');
  // The photo of the card or the form that led here grows into this one, and back.
  const moving = useViewTransitionState(`/trip/${doc.id}`);
  const photo = usePlacePhoto(doc.brief.destinations.value[0]);
  // Dark from the start, so the words do not change colour when the photo is here.
  const dark = photo !== null;
  // The large opening belongs to the plan. The map needs the height, the budget opens with its total.
  const opening = cost && (wide || !slim);
  const title = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!opening || !title.current) return;
    const observer = new IntersectionObserver(([e]) => onTitle(e!.isIntersecting), {
      rootMargin: '-60px 0px 0px',
    });
    observer.observe(title.current);
    return () => {
      observer.disconnect();
      onTitle(false);
    };
  }, [opening, onTitle]);
  if (!cost) return <BriefLine onPhoto={false} news={news} />;
  return (
    <div className={cx('overflow-hidden rounded-xl', opening && wide && `grid gap-3 ${COLUMNS}`)}>
      <div
        className={cx(
          'relative isolate flex min-w-0 px-3.5',
          dark ? 'bg-ink text-white [--color-focus:white]' : 'bg-paper',
          opening
            ? cx(
                'flex-col justify-end overflow-hidden pb-1.5',
                wide ? 'min-h-34 rounded-xl pt-6' : dark ? 'min-h-26 pt-8 sm:min-h-30' : 'pt-2.5',
              )
            : 'items-center overflow-hidden py-2.5 md:min-h-18',
        )}
      >
        {photo && (
          <div
            style={moving ? { viewTransitionName: 'cover' } : undefined}
            className="absolute inset-0 -z-10 bg-ink"
          >
            <img src={mediaUrl(photo.url)} alt="" className="size-full animate-fade object-cover" />
            {/* Dark where the words are, and the place itself where they end. */}
            <span
              aria-hidden
              className={cx(
                'absolute inset-0',
                opening
                  ? cx(
                      'bg-linear-to-t from-ink/88',
                      // On a phone the words take most of the height.
                      wide ? 'via-ink/55 via-50% to-ink/10' : 'via-ink/58 via-62% to-ink/10',
                    )
                  : 'bg-ink/50',
              )}
            />
          </div>
        )}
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
          className={cx('min-w-0', opening ? 'text-sm' : 'flex-1')}
        >
          <BriefLine onPhoto={dark} news={news} />
        </div>
      </div>
      {cost && (
        <Cost
          ticks={roomy ? 84 : 48}
          flat={!wide}
          className={cx(slim && !wide && 'max-md:hidden')}
        />
      )}
    </div>
  );
}

function Cost({ className, ticks, flat }: { className?: string; ticks: number; flat: boolean }) {
  const trip = useTrip();
  return (
    <button
      type="button"
      onClick={() => setDesk({ view: 'budget' })}
      className={cx(
        'group block w-full text-left',
        flat
          ? 'focus-visible:-outline-offset-2 focus-visible:outline-white!'
          : 'rounded-xl transition-transform duration-150 ease-settle active:scale-[0.99]',
        className,
      )}
    >
      <span className="sr-only">Open the budget. </span>
      <MoneyStrip
        {...moneyOf(trip)}
        unpriced={unpricedStops(trip.doc).length}
        pending={trip.planning.size > 0 || trip.settling}
        ticks={ticks}
        flush={flat}
        tall={!flat}
        className={cx(!flat && 'flex h-full flex-col justify-center')}
      />
    </button>
  );
}

/** The one thing that needs the traveler now. More than one would compete. */
function Attention({ tripId, koper }: { tripId: string; koper: KoperState }) {
  const { doc, liveFailed } = useTrip();
  const talking = useDesk((s) => s.koper);
  const last = koper.turns.at(-1);
  const approvals = useApprovals().data;
  // An open proposal comes before newer news.
  const open = koper.active ? undefined : openTurn(koper.turns, approvals);
  const pending = waiting(open, approvals);
  const back = useReturnCheck();
  const unread = useProofs(tripId).data?.find((p) => p.status === 'pending_confirmation');
  const { clash, failure } = useEdits(tripId);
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
    const name = doc.items[clash.conflicts[0]?.id ?? '']?.label;
    return (
      <Notice
        tone="warn"
        role="alert"
        className="mt-2.5"
        title={`${name ?? 'This trip'} was also changed in another tab`}
        action={
          <span className="flex gap-1.5">
            <Button size="sm" onClick={() => settleClash(tripId, 'mine')}>
              Use this change
            </Button>
            <Button size="sm" variant="secondary" onClick={() => settleClash(tripId, 'theirs')}>
              Keep the other
            </Button>
          </span>
        }
      >
        Your change here: {clash.edit.label}.
      </Notice>
    );
  }
  if (!talking && last) {
    const asks = pending !== undefined || (last.question !== null && koper.unseen !== null);
    const cut = last.end?.status === 'interrupted';
    if (koper.active || asks || cut || (koper.unseen && !back.check)) {
      return (
        <KoperNews
          turn={open ?? last}
          first={koper.turns.length === 1}
          pending={pending}
          asks={asks}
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

/** Koper's latest word while its panel is closed. */
function KoperNews({
  turn,
  first,
  pending,
  asks,
  onDismiss,
}: {
  turn: Turn;
  /** Its first piece of work on this trip. */
  first: boolean;
  pending: Approval | undefined;
  asks: boolean;
  onDismiss: (() => void) | null;
}) {
  const { doc } = useTrip();
  const working = isWorking(turn);
  const step = turn.steps.find((s) => s.status === 'active');
  const looking = turn.tools.findLast((t) => t.step === step?.id);
  const failed = turn.end?.status === 'failed';
  const cut = turn.end?.status === 'interrupted';
  const text = working
    ? // The lookup stands below it then.
      (step?.label ?? activity(turn))
    : asks
      ? (turn.question?.question ??
        (pending ? approvalTitle(doc, pending) : 'Koper has a question'))
      : (turn.end?.message ?? 'Koper is done');
  const changed = turn.receipt !== null && turn.receipt.changes.length > 0;
  // A copied trip is measured against its original, not against an empty page.
  const compare = useIsCopy(doc.id) && first && !working && !asks && !failed && !cut;
  return (
    <div
      className={cx(
        // As high while Koper works as after it, so the plan below stays where it is.
        'relative mt-2.5 flex min-h-15.5 items-center gap-x-2.5 overflow-hidden rounded-xl bg-paper pr-2 pl-3 shadow-card',
        working && turn.steps.length > 0 ? 'pt-1 pb-3' : 'py-1.5',
      )}
    >
      <Koper
        mood={working ? 'busy' : asks ? 'asking' : failed || cut ? 'worried' : 'happy'}
        className="size-7 shrink-0"
      />
      <p role="status" className={cx('min-w-0 flex-1 font-medium', !working && 'line-clamp-2')}>
        {working ? (
          <>
            <span className="block truncate leading-5">{text}</span>
            {step && (
              <span
                aria-hidden
                className="flex items-center gap-1.5 text-xs leading-4.5 text-slate"
              >
                {looking && <ToolDot state={looking.state} />}
                <Swap className="truncate">
                  {looking?.text ?? (/^day/i.test(step.label) ? 'Choosing stops' : 'Working on it')}
                </Swap>
              </span>
            )}
          </>
        ) : (
          text
        )}
      </p>
      <Button
        size="sm"
        variant={asks ? 'primary' : 'soft'}
        onClick={() => {
          if (cut) void resumeRun(doc.id, turn.run);
          if (compare) openDialog({ kind: 'remix' });
          else setDesk({ koper: true });
        }}
      >
        {asks ? (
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
            'See changes'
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
function PlanComing({ wish, wide, known }: { wish: string | null; wide: boolean; known: boolean }) {
  const row = cx('grid gap-3', wide && COLUMNS);
  return (
    <>
      {/* Where it goes is not known either, so the request itself heads the page. */}
      {!known && (
        <div className={cx('overflow-hidden rounded-xl', wide && `grid gap-3 ${COLUMNS}`)}>
          <div
            className={cx(
              'flex flex-col justify-end bg-ink bg-[radial-gradient(120%_120%_at_0%_0%,#2b2e37,#16181d_62%)] px-3.5 text-white',
              wide ? 'min-h-34 rounded-xl py-3.5' : 'min-h-26 pt-4 pb-2.5',
            )}
          >
            <p className="text-sm text-white/75">You asked for</p>
            <p className={cx('display line-clamp-2', wide ? 'text-2xl' : 'text-xl')}>
              {wish ?? 'A new trip'}
            </p>
          </div>
          <Cost ticks={wide ? 84 : 48} flat={!wide} />
        </div>
      )}
      <div className={cx(row, 'mt-2.5 items-start md:mt-3')}>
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
    </>
  );
}

/** A trip without a plan yet. */
function NewTrip() {
  return (
    <EmptyState
      art={<Koper mood="asking" className="size-16" />}
      title="Nothing planned yet"
      action={
        <>
          <Button onClick={() => askKoper('')}>Ask Koper to plan it</Button>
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
      Say where you want to go and for how long, or fill in the trip details.
    </EmptyState>
  );
}

const VIEWS = [
  { value: 'plan', label: 'Plan', icon: CalendarDotsIcon },
  { value: 'map', label: 'Map', icon: MapTrifoldIcon },
  { value: 'budget', label: 'Budget', icon: WalletIcon },
] as const;

/** Koper's face where its panel is opened: working, waiting for an answer, or with news. */
function KoperFace({ koper }: { koper: KoperState }) {
  const approvals = useApprovals().data;
  const last = koper.turns.at(-1);
  const open = useDesk((s) => s.koper);
  const asks = Boolean(last?.question || openTurn(koper.turns, approvals));
  const news = !open && (koper.unseen !== null || (asks && !koper.active));
  return (
    <span className="relative">
      <Koper mood={moodOf(koper, asks && koper.unseen !== null)} className="size-6" />
      {news && (
        <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-signal ring-2 ring-paper">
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
      <button type="button" onClick={() => askKoper('')} className={dockItem(false)}>
        {/* A little larger than the other icons, on the same line as them. */}
        <span className="-my-0.5 flex">
          <KoperFace koper={koper} />
        </span>
        <span className="text-2xs">Koper</span>
      </button>
    </TabDock>
  );
}

/** The page as it will be: the head, the first day and the map keep these places. */
function TripSkeleton() {
  const { tripId = '' } = useParams();
  const [beside] = useState(() => panelWasOpen(tripId));
  return (
    <div role="status" aria-label="Loading trip" className={cx(beside && 'lg:pr-100')}>
      <div className="border-b border-ink/6">
        <div className="page flex h-13 items-center md:h-15">
          <Skeleton className="h-6 w-48" />
        </div>
      </div>
      <div className={cx('page pt-2.5 md:pt-3.5', beside && 'max-[90rem]:lg:max-w-184')}>
        <div className={cx('grid gap-3', !beside && 'lg:grid-cols-2')}>
          <div className="h-48 rounded-xl bg-ink-soft lg:h-34" />
          {!beside && <div className="h-34 rounded-xl bg-ink-soft max-lg:hidden" />}
        </div>
        <div className={cx('mt-2.5 grid items-start gap-3 md:mt-3', !beside && 'lg:grid-cols-2')}>
          <div className="day-1 tinted rounded-2xl p-2.5 sm:p-3">
            <div className="flex animate-breathe flex-col gap-2 px-1 pt-1 pb-3">
              <span className="h-3.5 w-12 rounded-full bg-deep/15" />
              <span className="h-5 w-48 rounded-full bg-deep/15" />
            </div>
            <div className="flex flex-col gap-1.5">
              {[0, 1, 2, 3].map((i) => (
                <PlannedSoon key={i} />
              ))}
            </div>
          </div>
          {!beside && (
            <Skeleton className="h-[calc(100dvh-15rem)] max-h-240 min-h-100 rounded-2xl max-lg:hidden" />
          )}
        </div>
      </div>
      {beside && (
        <div className="fixed inset-y-0 right-0 z-40 w-100 border-l border-ink/8 bg-paper max-lg:hidden" />
      )}
    </div>
  );
}

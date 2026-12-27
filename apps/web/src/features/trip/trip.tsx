import type { TripDocument } from '@snaptrip/shared';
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
} from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AccountMenu, dockItem, TabDock } from '../../app/shell.js';
import { useMediaQuery, useTitle } from '../../lib/hooks.js';
import { GoogleMark, useSignIn } from '../../app/session.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { EmptyState, Notice, Skeleton } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { MoneyStrip } from '../../ui/money.js';
import { Menu, MenuItem } from '../../ui/overlay.js';
import { Segmented } from '../../ui/segmented.js';
import { SignedInOnly } from '../account/gate.js';
import { AddDialog } from './add.js';
import { askKoper } from './ask.js';
import { BriefChips, BriefDialog } from './brief.js';
import { BudgetView, moneyOf } from './budget.js';
import {
  openDialog,
  setDesk,
  TripContext,
  useDesk,
  useTrip,
  useTripModel,
  type View,
} from './context.js';
import { DayPanel } from './day.js';
import { retrySaving, settleClash, undo, useEdits, useShownTrip, useTripQuery } from './edits.js';
import { KoperPanel } from './koper.js';
import { TripMap } from './map.js';
import { RideDialog } from './ride.js';
import { TripUnavailable } from './unavailable.js';

export default function TripPage() {
  const { tripId = '' } = useParams();
  return (
    <SignedInOnly
      title="Sign in to open this trip"
      text="Trips are private. Only the person who made one can open it."
    >
      <Loaded key={tripId} tripId={tripId} />
    </SignedInOnly>
  );
}

function Loaded({ tripId }: { tripId: string }) {
  const query = useTripQuery(tripId);
  const doc = useShownTrip(tripId, query.data);
  // A trip opens where a trip starts, not where the last one was left.
  useState(() =>
    setDesk({ view: 'plan', day: 1, open: null, hint: null, koper: false, dialog: null }),
  );
  if (doc && query.data) return <Desk tripId={tripId} doc={doc} version={query.data.version} />;
  if (query.isError)
    return <TripUnavailable error={query.error} onRetry={() => void query.refetch()} />;
  return <TripSkeleton />;
}

function Desk({ tripId, doc, version }: { tripId: string; doc: TripDocument; version: number }) {
  const trip = useTripModel(tripId, doc, version);
  const wide = useMediaQuery('(min-width: 64rem)');
  const chosen = useDesk((s) => s.view);
  const koper = useDesk((s) => s.koper);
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

  // Google counts every new map, so it is created once and then only hidden.
  const [mapped, setMapped] = useState(false);
  const onMap = wide ? view === 'plan' : view === 'map';
  if (onMap && !mapped) setMapped(true);
  const empty = doc.days.length === 0 && Object.keys(doc.items).length === 0;

  return (
    <TripContext value={trip}>
      <div className={cx('min-h-dvh', koper && 'xl:pr-100')}>
        <Bar tripId={tripId} view={view} wide={wide} />
        <main id="main" className="page pt-2.5 pb-24 md:pt-3.5 md:pb-8">
          <h1 className="sr-only">{doc.brief.title.value}</h1>
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-4">
            <BriefChips className="-mx-4 min-w-0 flex-1 px-4 md:-mx-7 md:px-7 lg:mx-0 lg:px-0.5" />
            {view !== 'budget' && !empty && (
              <Cost className={cx(view === 'map' && 'max-md:hidden')} />
            )}
          </div>
          <Attention tripId={tripId} />
          {empty ? (
            <NewTrip />
          ) : (
            <>
              <div
                className={cx(
                  'mt-2.5 md:mt-3',
                  view === 'budget' && 'hidden',
                  'grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.04fr)]',
                )}
              >
                <div className={cx('min-w-0', view === 'map' && 'hidden')}>
                  <DayPanel />
                </div>
                {(mapped || onMap) && (
                  <TripMap
                    full={!wide}
                    className={cx('lg:sticky lg:top-18', !onMap && 'hidden')}
                    size="max-lg:h-[calc(100dvh-13.5rem)] max-lg:min-h-80 max-md:h-[calc(100dvh-11.5rem)] lg:h-[calc(100dvh-11rem)] lg:max-h-240 lg:min-h-100"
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
        <Dock view={view} />
        <div
          className={cx(
            'fixed inset-y-0 right-0 z-40 w-full border-l border-ink/8 bg-paper transition-[transform,visibility] duration-260 ease-settle md:w-100 xl:shadow-none',
            koper ? 'shadow-lift' : 'invisible translate-x-full',
          )}
        >
          <KoperPanel />
        </div>
      </div>
      <BriefDialog />
      <AddDialog />
      <RideDialog legId={dialog?.kind === 'ride' ? dialog.legId : null} />
    </TripContext>
  );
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

function Bar({ tripId, view, wide }: { tripId: string; view: View; wide: boolean }) {
  const { doc } = useTrip();
  const { history, queue, undoing } = useEdits(tripId);
  const koper = useDesk((s) => s.koper);
  const navigate = useNavigate();
  const last = queue.at(-1) ?? history.at(-1);
  const undoLabel = last ? `Undo: ${last.label}` : 'Nothing to undo';
  return (
    <header className="sticky top-0 z-30 border-b border-ink/6 bg-mist/90 backdrop-blur-lg">
      <div className="page flex h-13 items-center gap-1 md:h-15 md:gap-2">
        <Link
          to="/trips"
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
            className="display min-w-0 truncate rounded-sm text-lg hover:underline hover:decoration-ink/30 hover:underline-offset-4 md:text-xl"
          >
            {doc.brief.title.value}
          </button>
          <SaveState tripId={tripId} />
        </div>
        <Segmented<View>
          label="View"
          className="max-md:hidden"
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
            disabled={!last || undoing}
            onClick={() => void undo(tripId)}
          >
            <ArrowCounterClockwiseIcon weight="bold" />
          </IconButton>
          <Button asChild variant="secondary" className="max-md:hidden">
            <Link to={`/trip/${tripId}/publish`}>Publish</Link>
          </Button>
          <Button
            className="pl-2.5 max-md:hidden"
            aria-expanded={koper}
            icon={<Koper className="size-6" />}
            onClick={() => (koper ? setDesk({ koper: false }) : askKoper(''))}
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
              <MenuItem
                icon={<ShareNetworkIcon />}
                onSelect={() => void navigate(`/trip/${tripId}/publish`)}
              >
                Publish
              </MenuItem>
            </Menu>
          </span>
          <span className="max-lg:hidden">
            <AccountMenu />
          </span>
        </div>
      </div>
    </header>
  );
}

/** Whether what you see is also what is saved. */
function SaveState({ tripId }: { tripId: string }) {
  const { queue, failure } = useEdits(tripId);
  const waiting = queue.length > 0;
  return (
    <span
      role="status"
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
          <span className="max-sm:sr-only">Saving</span>
        </>
      ) : (
        <>
          <CheckIcon weight="bold" className="size-3 text-ok" aria-hidden />
          <span className="max-sm:sr-only">Saved</span>
        </>
      )}
    </span>
  );
}

function Cost({ className }: { className?: string }) {
  const trip = useTrip();
  return (
    <button
      type="button"
      onClick={() => setDesk({ view: 'budget' })}
      aria-label="Open the budget"
      className={cx(
        'w-full shrink-0 rounded-xl text-left transition-transform duration-150 ease-settle active:scale-[0.99] lg:w-84',
        className,
      )}
    >
      <MoneyStrip {...moneyOf(trip)} />
    </button>
  );
}

/** The one thing that needs the traveler now. More than one would compete. */
function Attention({ tripId }: { tripId: string }) {
  const { doc, liveFailed } = useTrip();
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
  if (liveFailed) {
    return (
      <Notice className="mt-2.5" title="Travel times could not be checked">
        The plan still works. Times return when Google Maps answers again.
      </Notice>
    );
  }
  return null;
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

function Dock({ view }: { view: View }) {
  const koper = useDesk((s) => s.koper);
  if (koper) return null;
  return (
    <TabDock label="Views">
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
        <Koper className="size-6" />
        <span className="text-2xs">Koper</span>
      </button>
    </TabDock>
  );
}

function TripSkeleton() {
  return (
    <div role="status" aria-label="Loading trip">
      <div className="border-b border-ink/6">
        <div className="page flex h-13 items-center md:h-15">
          <Skeleton className="h-6 w-48" />
        </div>
      </div>
      <div className="page pt-3">
        <Skeleton className="h-8 max-w-xl rounded-full" />
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <Skeleton className="h-120 rounded-2xl" />
          <Skeleton className="h-[calc(100dvh-9rem)] rounded-2xl max-lg:hidden" />
        </div>
      </div>
    </div>
  );
}

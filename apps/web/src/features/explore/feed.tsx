import { FeedFiltersSchema, type FeedFilters } from '@snaptrip/shared';
import {
  CaretDownIcon,
  MagnifyingGlassIcon,
  SlidersHorizontalIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { errorSentence } from '../../lib/data/client.js';
import { plural } from '../../lib/format.js';
import { useDebounced } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { EmptyState, LoadFailed } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { Obj } from '../../ui/objects.js';
import { Dialog, Menu, MenuChoices } from '../../ui/overlay.js';
import { keepDraft } from '../new/draft.js';
import { CardSkeleton, FeedCard } from './cards.js';
import { INTERESTS } from './interests.js';
import { useFeed } from './queries.js';

const LENGTHS = { '1-2': '1–2 days', '3-4': '3–4 days', '5-7': '5–7 days', '8+': '8 days or more' };
const BUDGETS = {
  lt3: 'Under Rp 3 juta',
  '3-7': 'Rp 3–7 juta',
  '7-15': 'Rp 7–15 juta',
  gt15: 'Over Rp 15 juta',
};
const SORTS = {
  featured: 'Featured',
  recent: 'Newest',
  budget: 'Lowest cost',
  remixed: 'Most used',
};

/** Filters live in the address, so Back, reload and shared links restore the same feed. */
export function useFeedFilters() {
  const [params, setParams] = useSearchParams();
  const filters: FeedFilters = FeedFiltersSchema.catch({ sort: 'featured' }).parse(
    Object.fromEntries(
      ['destination', 'duration', 'budget', 'tag', 'sort']
        .map((k) => [k, params.get(k)])
        .filter(([, v]) => v),
    ),
  );
  const set = (key: keyof FeedFilters, value: string | null) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  const clear = () => setParams({}, { replace: true, preventScrollReset: true });
  const active = Boolean(filters.destination || filters.duration || filters.budget || filters.tag);
  return { filters, set, clear, active };
}

function Choice({
  label,
  value,
  options,
  onChange,
  clearable = true,
}: {
  label: string;
  value: string | undefined;
  options: Record<string, string>;
  onChange: (value: string | null) => void;
  clearable?: boolean;
}) {
  const chosen = clearable && value;
  return (
    <Menu
      align="start"
      trigger={
        <button
          type="button"
          className={cx(
            'group hit flex h-9.5 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors',
            chosen ? 'bg-ink text-white' : 'bg-paper shadow-card hover:bg-well',
          )}
        >
          {!clearable && <span className="text-slate">{label}</span>}
          {value ? options[value] : label}
          <CaretDownIcon
            weight="bold"
            className="size-3 transition-transform duration-150 ease-settle group-data-[state=open]:rotate-180"
            aria-hidden
          />
        </button>
      }
    >
      <MenuChoices
        value={value ?? ''}
        options={[
          ...(clearable ? [{ value: '', label: 'Any' }] : []),
          ...Object.entries(options).map(([key, label]) => ({ value: key, label })),
        ]}
        onChange={(next) => onChange(next || null)}
      />
    </Menu>
  );
}
export function FeedFilterBar({ state }: { state: ReturnType<typeof useFeedFilters> }) {
  const { filters, set } = state;
  const [place, setPlace] = useState(filters.destination ?? '');
  const settled = useDebounced(place.trim(), 300);
  const applied = useRef(filters.destination ?? '');
  useEffect(() => {
    if (settled === applied.current) return;
    applied.current = settled;
    set('destination', settled || null);
  });
  useEffect(() => {
    // Back or "Clear filters" changed the address, so the box follows it.
    if ((filters.destination ?? '') !== applied.current) {
      applied.current = filters.destination ?? '';
      setPlace(applied.current);
    }
  }, [filters.destination]);

  const [open, setOpen] = useState(false);
  const feed = useFeed(filters);
  // The total is only known once the last page is loaded.
  const count =
    feed.data && !feed.hasNextPage && !feed.isPlaceholderData
      ? feed.data.pages.reduce((sum, p) => sum + p.entries.length, 0)
      : null;
  const narrowed = [filters.duration, filters.budget, filters.tag].filter(Boolean).length;
  const interest = INTERESTS.find((i) => i.tag === filters.tag);

  // Once the bar is pinned the interests are out of sight, so the chosen one moves into it.
  const top = useRef<HTMLSpanElement>(null);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    const bar = top.current!.nextElementSibling!;
    const offset = parseFloat(getComputedStyle(bar).top) || 0;
    const watch = new IntersectionObserver(([e]) => setPinned(!e!.isIntersecting), {
      rootMargin: `-${offset + 1}px 0px 1000000px 0px`,
    });
    watch.observe(top.current!);
    return () => watch.disconnect();
  }, []);

  return (
    <>
      <span ref={top} aria-hidden className="block h-px" />
      <div
        className={cx(
          'sticky top-0 z-20 -mx-4 flex items-center gap-2 px-4 pt-2.5 pb-2 md:top-15 md:mx-0 md:mt-1 md:px-0',
          'before:absolute before:inset-y-0 before:left-1/2 before:-z-10 before:w-screen before:-translate-x-1/2 before:border-b before:bg-mist/90 before:backdrop-blur-lg before:transition-colors',
          pinned ? 'before:border-ink/8' : 'before:border-transparent',
        )}
      >
        <label className="flex h-9.5 min-w-0 flex-1 items-center gap-2 rounded-full bg-paper px-3 shadow-card focus-within:ring-2 focus-within:ring-ink md:max-w-80">
          <MagnifyingGlassIcon weight="bold" className="size-4 shrink-0 text-slate" aria-hidden />
          <span className="sr-only">Search by destination</span>
          <input
            type="search"
            value={place}
            maxLength={100}
            placeholder="City or island"
            onChange={(e) => setPlace(e.target.value)}
            className="w-full min-w-0 bg-transparent placeholder:text-slate focus:outline-none"
          />
          {place && (
            <button
              type="button"
              aria-label="Clear search"
              className="hit -mr-1 grid size-6 shrink-0 place-items-center rounded-full text-slate hover:bg-well"
              onClick={() => setPlace('')}
            >
              <XIcon weight="bold" className="size-3.5" />
            </button>
          )}
        </label>
        {pinned && interest && (
          <button
            type="button"
            aria-label={`Remove ${interest.label}`}
            onClick={() => set('tag', null)}
            className="hit flex h-9.5 shrink-0 animate-pop items-center gap-1.5 rounded-full bg-ink pr-3 pl-2.5 text-sm font-medium text-white max-md:hidden"
          >
            <Obj name={interest.icon} className="size-4.5" />
            {interest.label}
            <XIcon weight="bold" className="size-3" aria-hidden />
          </button>
        )}
        <div className="ml-auto flex items-center gap-1.5 max-md:hidden">
          {state.active && (
            <Button size="sm" variant="quiet" onClick={state.clear}>
              Clear
            </Button>
          )}
          <Choice
            label="Length"
            value={filters.duration}
            options={LENGTHS}
            onChange={(v) => set('duration', v)}
          />
          <Choice
            label="Cost per person"
            value={filters.budget}
            options={BUDGETS}
            onChange={(v) => set('budget', v)}
          />
          <Choice
            label="Sort"
            value={filters.sort}
            options={SORTS}
            clearable={false}
            onChange={(v) => set('sort', v)}
          />
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="hit relative grid size-9.5 shrink-0 place-items-center rounded-full bg-ink text-white md:hidden"
          aria-label={narrowed ? `Filters, ${narrowed} on` : 'Filters'}
        >
          <SlidersHorizontalIcon weight="bold" className="size-4.5" aria-hidden />
          {narrowed > 0 && (
            <span className="absolute -top-1 -right-1 grid size-4.5 place-items-center rounded-full bg-signal text-2xs font-semibold ring-2 ring-mist">
              {narrowed}
            </span>
          )}
        </button>
      </div>
      <Interests state={state} className="-mx-4 px-4 md:-mx-1.5 md:px-1.5" />

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Filters"
        size="sm"
        footer={
          <>
            {state.active && (
              <Button variant="quiet" onClick={state.clear}>
                Clear all
              </Button>
            )}
            <Button className="max-md:flex-1" onClick={() => setOpen(false)}>
              {count === null ? 'Show trips' : `Show ${plural(count, 'trip')}`}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <ChipGroup
            label="Length"
            options={LENGTHS}
            value={filters.duration}
            onChange={(v) => set('duration', v)}
          />
          <ChipGroup
            label="Cost per person"
            options={BUDGETS}
            value={filters.budget}
            onChange={(v) => set('budget', v)}
          />
          <ChipGroup
            label="Interest"
            options={Object.fromEntries(INTERESTS.map((i) => [i.tag, i.label]))}
            value={filters.tag}
            onChange={(v) => set('tag', v)}
          />
          <ChipGroup
            label="Sort by"
            options={SORTS}
            value={filters.sort}
            onChange={(v) => v && set('sort', v)}
          />
        </div>
      </Dialog>
    </>
  );
}

function Interests({
  state: { filters, set },
  className,
}: {
  state: ReturnType<typeof useFeedFilters>;
  className?: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  // The chosen interest is in view, also after a reload or a choice made elsewhere.
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!on || !row.current) return;
    const { scrollLeft, clientWidth } = row.current;
    if (on.offsetLeft >= scrollLeft && on.offsetLeft + on.offsetWidth <= scrollLeft + clientWidth) {
      return;
    }
    row.current.scrollLeft = on.offsetLeft - (clientWidth - on.offsetWidth) / 2;
  }, [filters.tag]);
  return (
    <div
      ref={row}
      role="group"
      aria-label="Interests"
      className={cx('rail relative -my-1 flex min-w-0 gap-1.5 overflow-x-auto py-1.5', className)}
    >
      {INTERESTS.map((i) => (
        <button
          key={i.tag}
          type="button"
          aria-pressed={filters.tag === i.tag}
          onClick={() => set('tag', filters.tag === i.tag ? null : i.tag)}
          className="hit flex h-8.5 shrink-0 items-center gap-1.5 rounded-full pr-3 pl-2 text-sm font-medium transition-[background-color,color,scale] bg-paper shadow-card hover:bg-well active:scale-[0.97] aria-pressed:bg-ink aria-pressed:text-white"
        >
          <Obj name={i.icon} className="size-4.5" />
          {i.label}
        </button>
      ))}
    </div>
  );
}

function ChipGroup({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Record<string, string>;
  value: string | undefined;
  onChange: (value: string | null) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <p className="mb-2 text-sm font-semibold">{label}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {Object.entries(options).map(([key, text]) => (
          <button
            key={key}
            type="button"
            aria-pressed={value === key}
            onClick={() => onChange(value === key ? null : key)}
            className="hit h-9 rounded-md bg-well text-sm font-medium transition-colors hover:bg-rule active:bg-rule aria-pressed:bg-ink aria-pressed:text-white"
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Feed({ state }: { state: ReturnType<typeof useFeedFilters> }) {
  const feed = useFeed(state.filters);
  const navigate = useNavigate();
  const planPlace = () => {
    keepDraft({ where: state.filters.destination ?? '' });
    void navigate('/new');
  };
  const sentinel = useRef<HTMLDivElement>(null);
  const { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError } = feed;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage || isFetchingNextPage || isFetchNextPageError) return;
    const observer = new IntersectionObserver(
      ([hit]) => hit?.isIntersecting && void fetchNextPage(),
      { rootMargin: '600px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError]);

  const { destination: place, duration, budget, tag } = state.filters;
  const onlyPlace = Boolean(place) && !duration && !budget && !tag;
  const chosen = [place, duration, budget, tag].filter(Boolean).length;
  const only = chosen === 1;
  const none = !chosen
    ? 'No trips here yet'
    : !only
      ? 'No trips match these filters'
      : place
        ? `No trips to ${place} yet`
        : duration
          ? `No trips of ${LENGTHS[duration]} yet`
          : budget
            ? `No trips at ${BUDGETS[budget].toLowerCase().replaceAll('rp', 'Rp')} yet`
            : 'No trips for this interest yet';
  const entries = feed.data?.pages.flatMap((p) => p.entries) ?? [];
  const grid =
    'grid grid-flow-dense grid-cols-2 gap-2 pt-3 transition-opacity duration-150 sm:grid-cols-3 md:pt-4.5 sm:gap-3 lg:grid-cols-4 lg:gap-3.5';

  if (feed.isPending) {
    return (
      <div className={grid} role="status" aria-label="Loading trips">
        {Array.from({ length: 8 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    );
  }
  // What is here belongs to another search, and this one cannot be asked for.
  if (feed.isPlaceholderData && feed.fetchStatus === 'paused') {
    return (
      <EmptyState art={<Koper mood="worried" className="size-16" />} title="You are offline">
        These trips appear by themselves once you are connected again.
      </EmptyState>
    );
  }
  if (feed.isError && !entries.length) {
    return (
      <LoadFailed
        what="Trips"
        message={errorSentence(feed.error)}
        onRetry={() => void feed.refetch()}
      />
    );
  }
  if (!entries.length) {
    return (
      <EmptyState
        art={<Koper className="size-16" />}
        title={none}
        action={
          !chosen ? (
            <Button asChild>
              <Link to="/new">Plan your own</Link>
            </Button>
          ) : (
            <>
              {onlyPlace && <Button onClick={planPlace}>Plan a trip to {place}</Button>}
              <Button
                variant={onlyPlace ? 'secondary' : 'primary'}
                icon={<XIcon weight="bold" />}
                onClick={state.clear}
              >
                {only ? 'Show all trips' : 'Clear filters'}
              </Button>
              {place && !onlyPlace && (
                <Button variant="secondary" onClick={planPlace}>
                  Plan a trip to {place}
                </Button>
              )}
            </>
          )
        }
      >
        {!chosen
          ? 'Trips that travelers publish appear here.'
          : onlyPlace
            ? 'Say when and with whom, and Snaptrip plans it from the start.'
            : only
              ? 'More are added over time.'
              : 'Remove one of them to see more.'}
      </EmptyState>
    );
  }
  return (
    <div>
      <div
        className={cx(grid, feed.isPlaceholderData && 'opacity-50')}
        aria-busy={feed.isPlaceholderData || undefined}
      >
        {entries.map((entry, i) => (
          <FeedCard key={entry.id} entry={entry} index={i} />
        ))}
        {isFetchingNextPage && [0, 1, 2].map((i) => <CardSkeleton key={i} />)}
      </div>
      {isFetchNextPageError && (
        <div className="mt-4">
          <LoadFailed
            what="More trips"
            message={errorSentence(feed.error)}
            onRetry={() => void fetchNextPage()}
          />
        </div>
      )}
      {!hasNextPage && entries.length > 6 && (
        <div className="mt-8 flex flex-col items-center gap-2.5 text-center">
          <p className="text-slate">You have seen every trip here.</p>
          <Button asChild variant="secondary" size="sm">
            <Link to="/new">Plan your own</Link>
          </Button>
        </div>
      )}
      <div ref={sentinel} aria-hidden />
    </div>
  );
}

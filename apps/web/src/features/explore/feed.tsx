import { FeedFiltersSchema, type FeedFilters } from '@snaptrip/shared';
import {
  CaretDownIcon,
  CheckIcon,
  MagnifyingGlassIcon,
  SlidersHorizontalIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorText } from '../../lib/data/client.js';
import { useDebounced } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { EmptyState, LoadFailed } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { Obj, type ObjectName } from '../../ui/objects.js';
import { Dialog, Menu, MenuItem } from '../../ui/overlay.js';
import { CardSkeleton, FeedCard } from './cards.js';
import { useFeed } from './queries.js';

const INTERESTS: { tag: string; label: string; icon: ObjectName }[] = [
  { tag: 'nature', label: 'Nature', icon: 'mountain' },
  { tag: 'islands', label: 'Islands', icon: 'boat' },
  { tag: 'beach', label: 'Beach', icon: 'beach' },
  { tag: 'culture', label: 'Culture', icon: 'gate' },
  { tag: 'food', label: 'Food', icon: 'tumpeng' },
  { tag: 'coffee', label: 'Coffee', icon: 'cup' },
  { tag: 'city', label: 'City', icon: 'train' },
  { tag: 'slow travel', label: 'Slow travel', icon: 'palm' },
];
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
  remixed: 'Most adapted',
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
            'flex h-9.5 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors',
            chosen ? 'bg-ink text-white' : 'bg-paper shadow-card hover:bg-well',
          )}
        >
          {value ? options[value] : label}
          <CaretDownIcon weight="bold" className="size-3" aria-hidden />
        </button>
      }
    >
      {clearable && (
        <MenuItem icon={<Check on={!value} />} onSelect={() => onChange(null)}>
          Any
        </MenuItem>
      )}
      {Object.entries(options).map(([key, text]) => (
        <MenuItem key={key} icon={<Check on={value === key} />} onSelect={() => onChange(key)}>
          {text}
        </MenuItem>
      ))}
    </Menu>
  );
}
const Check = ({ on }: { on: boolean }) => (
  <CheckIcon weight="bold" className={on ? '' : 'invisible'} aria-hidden />
);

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
  const narrowed = [filters.duration, filters.budget].filter(Boolean).length;

  return (
    <div className="sticky top-13 z-20 -mx-4 bg-mist/90 px-4 py-2.5 backdrop-blur-lg md:top-15 md:mx-0 md:mt-1 md:px-0">
      <div className="flex items-center gap-2">
        <label className="flex h-9.5 min-w-0 flex-1 items-center gap-2 rounded-full bg-paper px-3 shadow-card focus-within:ring-2 focus-within:ring-ink md:max-w-64">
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
        </label>
        <Interests state={state} className="max-xl:hidden" />
        <div className="ml-auto flex gap-1.5 max-md:hidden">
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
      <Interests state={state} className="-mx-4 mt-2 px-4 md:mx-0 md:px-0 xl:hidden" />

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Filters"
        size="sm"
        onOpenAutoFocus={(e) => e.preventDefault()}
        footer={
          <>
            {state.active && (
              <Button variant="quiet" onClick={state.clear}>
                Clear all
              </Button>
            )}
            <Button className="max-md:flex-1" onClick={() => setOpen(false)}>
              Show trips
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
            label="Sort by"
            options={SORTS}
            value={filters.sort}
            onChange={(v) => v && set('sort', v)}
          />
        </div>
      </Dialog>
    </div>
  );
}

function Interests({
  state: { filters, set },
  className,
}: {
  state: ReturnType<typeof useFeedFilters>;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Interests"
      className={cx('scroll-none flex min-w-0 gap-1 overflow-x-auto p-px', className)}
    >
      {INTERESTS.map((i) => (
        <button
          key={i.tag}
          type="button"
          aria-pressed={filters.tag === i.tag}
          onClick={() => set('tag', filters.tag === i.tag ? null : i.tag)}
          className="hit flex h-8 shrink-0 items-center gap-1.5 rounded-full pr-3 pl-2 text-sm font-medium transition-colors hover:bg-ink/6 aria-pressed:bg-ink aria-pressed:text-white max-xl:bg-paper max-xl:shadow-card"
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
            className="h-10 rounded-md bg-well text-sm font-medium transition-colors aria-pressed:bg-ink aria-pressed:text-white"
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

  const entries = feed.data?.pages.flatMap((p) => p.entries) ?? [];
  const grid =
    'grid grid-flow-dense grid-cols-2 gap-2 pt-1.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 lg:gap-3.5';

  if (feed.isPending) {
    return (
      <div className={grid} role="status" aria-label="Loading trips">
        {Array.from({ length: 8 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    );
  }
  if (feed.isError && !entries.length) {
    return (
      <LoadFailed
        what="Trips"
        message={errorText(feed.error)}
        onRetry={() => void feed.refetch()}
      />
    );
  }
  if (!entries.length) {
    return (
      <EmptyState
        art={<Koper mood="asking" className="size-16" />}
        title="No trips match yet"
        action={
          <Button icon={<XIcon weight="bold" />} onClick={state.clear}>
            Clear filters
          </Button>
        }
      >
        Try a wider budget or another place.
      </EmptyState>
    );
  }
  return (
    <div>
      <div className={cx(grid, feed.isPlaceholderData && 'opacity-60')}>
        {entries.map((entry, i) => (
          <FeedCard key={entry.id} entry={entry} index={i} />
        ))}
        {isFetchingNextPage && [0, 1, 2].map((i) => <CardSkeleton key={i} />)}
      </div>
      {isFetchNextPageError && (
        <div className="mt-4">
          <LoadFailed
            what="More trips"
            message={errorText(feed.error)}
            onRetry={() => void fetchNextPage()}
          />
        </div>
      )}
      {!hasNextPage && entries.length > 6 && (
        <p className="mt-8 text-center text-sm text-slate">That is every trip for now.</p>
      )}
      <div ref={sentinel} aria-hidden />
    </div>
  );
}

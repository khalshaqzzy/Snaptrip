import { FeedFiltersSchema, type FeedFilters } from '@snaptrip/shared';
import { CaretDownIcon, CheckIcon, MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorText } from '../../lib/data/client.js';
import { useDebounced } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { EmptyState, LoadFailed } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { Obj, type ObjectName } from '../../ui/objects.js';
import { Menu, MenuItem } from '../../ui/overlay.js';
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
            'flex h-11 shrink-0 items-center gap-1.5 rounded-full px-4 font-semibold transition-colors',
            chosen ? 'bg-ink text-white' : 'bg-paper hover:bg-well',
          )}
        >
          {value ? options[value] : label}
          <CaretDownIcon weight="bold" className="size-3.5" aria-hidden />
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

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 max-md:-mx-4 max-md:px-4">
        <label className="flex h-11 w-full items-center gap-2.5 rounded-full bg-paper px-4 focus-within:ring-2 focus-within:ring-ink md:w-72">
          <MagnifyingGlassIcon weight="bold" className="size-4.5 shrink-0" aria-hidden />
          <span className="sr-only">Search by destination</span>
          <input
            type="search"
            value={place}
            maxLength={100}
            placeholder="City or island"
            onChange={(e) => setPlace(e.target.value)}
            className="w-full bg-transparent font-medium placeholder:text-slate focus:outline-none"
          />
        </label>
        <div className="scroll-none flex gap-2 overflow-x-auto max-md:-mx-4 max-md:px-4">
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
      </div>
      <div
        role="group"
        aria-label="Interests"
        className="scroll-none -mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 md:mx-0 md:flex-wrap md:px-0"
      >
        {INTERESTS.map((i) => (
          <button
            key={i.tag}
            type="button"
            aria-pressed={filters.tag === i.tag}
            onClick={() => set('tag', filters.tag === i.tag ? null : i.tag)}
            className="flex h-12 shrink-0 items-center gap-2 rounded-full bg-paper pr-5 pl-2.5 font-semibold transition-colors hover:bg-well aria-pressed:bg-ink aria-pressed:text-white"
          >
            <Obj name={i.icon} className="size-8" />
            {i.label}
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
  const grid = 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 md:gap-4';

  if (feed.isPending) {
    return (
      <div className={grid} role="status" aria-label="Loading trips">
        {Array.from({ length: 6 }, (_, i) => (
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
        art={<Koper mood="asking" className="size-28" />}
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
        <div className="mt-12 flex flex-col items-center gap-3 text-center">
          <Koper className="size-16" />
          <p className="display text-xl">That is every trip for now</p>
        </div>
      )}
      <div ref={sentinel} aria-hidden />
    </div>
  );
}

import type { FeedEntry } from '@snaptrip/shared';
import { BookmarkSimpleIcon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { Link, useViewTransitionState } from 'react-router';
import { plural, shortIdr } from '../../lib/format.js';
import { IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { COST_BASIS } from '../../ui/money.js';
import { Obj, objectFor, ObjTile } from '../../ui/objects.js';
import { Photo } from '../../ui/photo.js';
import { queryClient } from '../../lib/data/client.js';
import { storyQuery, useSave } from './queries.js';

function SaveButton({ entry, className }: { entry: FeedEntry; className: string }) {
  const save = useSave();
  // It only jumps under the finger, not while the page loads.
  const [pressed, setPressed] = useState(false);
  return (
    <IconButton
      size="sm"
      label={entry.saved ? `Remove ${entry.title} from saved` : `Save ${entry.title}`}
      aria-pressed={entry.saved}
      className={cx('relative z-10', className)}
      onClick={() => {
        setPressed(true);
        save(entry.slug, !entry.saved);
      }}
    >
      <BookmarkSimpleIcon
        key={String(entry.saved)}
        weight={entry.saved ? 'fill' : 'bold'}
        className={cx(pressed && 'animate-stamp')}
      />
    </IconButton>
  );
}

/** The whole card opens the story; the save button stays on top of it. */
const cover = 'after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none';
const shell =
  'group relative flex min-w-0 scroll-mt-36 flex-col rounded-xl p-1.5 transition-[box-shadow,transform] duration-200 ease-settle hover:-translate-y-0.5 active:scale-[0.99] has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ink';

export function FeedCard({ entry, index }: { entry: FeedEntry; index: number }) {
  if (entry.kind === 'day_spotlight') return <DayCard entry={entry} />;
  if (entry.kind === 'route_guide') return <RouteCard entry={entry} />;
  return <TripCard entry={entry} index={index} />;
}

export function TripCard({
  entry,
  index,
  action,
}: {
  entry: FeedEntry;
  index: number;
  action?: ReactNode;
}) {
  const to = `/t/${entry.slug}`;
  const opening = useViewTransitionState(to);
  return (
    <article {...warm(entry)} className={cx(shell, 'bg-paper shadow-card hover:shadow-raised')}>
      <div
        // In a row with a taller card the photo grows, never the space around the words.
        className="relative flex flex-1 flex-col overflow-hidden rounded-lg"
        style={opening ? { viewTransitionName: 'cover' } : undefined}
      >
        {entry.cover ? (
          <Photo
            photo={entry.cover}
            alt=""
            eager={index < 8}
            sizes="(min-width: 64rem) 22vw, (min-width: 40rem) 32vw, 48vw"
            className="aspect-[4/3] min-h-full flex-1 [&>img]:transition-[scale,opacity] [&>img]:duration-300 [&>img]:ease-settle group-hover:[&>img]:scale-[1.03]"
          />
        ) : (
          <FirstDay stops={entry.outline[0]!} />
        )}
      </div>
      <div className="flex flex-col px-1.5 pt-2 pb-1.5">
        <div className="min-h-14">
          <h3 className="line-clamp-2 leading-4.5 font-semibold tracking-[-0.01em]">
            <Link to={to} state={peekOf(entry)} className={cover} viewTransition>
              {entry.title}
            </Link>
          </h3>
          <p className="mt-0.5 truncate text-sm text-slate">
            {plural(entry.durationDays, 'day')}, {entry.destinations.slice(0, 2).join(', ')}
          </p>
        </div>
        <Price entry={entry} className="pt-1.5" />
        <p className="mt-0.5 text-xs text-slate">{origin(entry)}</p>
        {action}
      </div>
      <div className="absolute top-3 right-3">
        <SaveButton entry={entry} className="bg-paper/90 backdrop-blur-md hover:bg-paper" />
      </div>
    </article>
  );
}

const peekOf = (entry: FeedEntry) => ({ title: entry.title, cover: entry.cover });

/** Pointing at a card fetches its story, so the page opens without a placeholder. */
const warm = ({ slug }: FeedEntry) => ({
  onPointerEnter: () => void queryClient.prefetchQuery({ ...storyQuery(slug), staleTime: 60_000 }),
});

function Price({
  entry,
  whole = false,
  className,
}: {
  entry: FeedEntry;
  /** The card is about one day, so it says the price is for all of them. */
  whole?: boolean;
  className?: string;
}) {
  return (
    <p className={cx('text-sm whitespace-nowrap text-slate max-[24rem]:text-xs', className)}>
      {entry.perPersonIdr !== null ? (
        <>
          {whole
            ? `Whole trip ${COST_BASIS[entry.costBasis ?? 'estimate'].short.toLowerCase()} `
            : `${COST_BASIS[entry.costBasis ?? 'estimate'].short} `}
          <span className={cx('text-base font-semibold', !whole && 'text-ink')}>
            {shortIdr(entry.perPersonIdr)}
          </span>
          <span className="max-[22.5rem]:hidden"> / person</span>
        </>
      ) : (
        'Cost not shared'
      )}
    </p>
  );
}

/** Who made it and how often it was used, in words that need no legend. */
function origin(entry: FeedEntry): string {
  const by =
    entry.provenance === 'curated'
      ? 'By Snaptrip'
      : entry.tripState === 'traveled'
        ? 'Traveled'
        : 'Community plan';
  if (entry.remixCount === 0) return by;
  return `${by}, ${plural(entry.remixCount, 'use')}`;
}

/** Stands in for a missing cover: what the trip starts with, never a generic picture. */
function FirstDay({ stops }: { stops: readonly string[] }) {
  return (
    <div className="day-1 tinted flex aspect-[4/3] flex-1 flex-col p-1.5 text-deep">
      <p className="flex h-8 shrink-0 items-center pl-1.5 text-sm font-semibold">Day 1</p>
      <ol className="flex flex-1 flex-col justify-end gap-1 pt-0.5 text-ink">
        {stops.slice(0, 3).map((label, i) => (
          <li
            key={label}
            className={cx(
              i > 1 && 'max-sm:hidden',
              'flex min-h-8 max-h-11 flex-1 items-center gap-1.5 rounded-sm bg-paper px-1.5 text-xs font-medium sm:min-h-9.5 sm:gap-2 sm:px-2 xl:text-sm',
            )}
          >
            <Obj name={objectFor(label)} className="size-4.5 shrink-0 sm:size-5.5" />
            <span className="line-clamp-2 leading-3.5 sm:leading-4">{label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function DayCard({ entry }: { entry: FeedEntry }) {
  const stops = entry.outline[0] ?? [];
  const number = entry.dayNumber ?? 1;
  return (
    <article
      {...warm(entry)}
      className={cx(
        shell,
        dayClass(number),
        'tinted text-deep hover:shadow-raised max-sm:col-span-2',
      )}
    >
      <div className="flex items-start gap-2 pt-1.5 pr-1.5 pb-2 pl-2">
        <div className="min-w-0 flex-1">
          <h3 className="display text-lg">
            <Link
              to={`/t/${entry.slug}?day=${number}`}
              state={peekOf(entry)}
              className={cover}
              viewTransition
            >
              One day in {entry.destinations[0]}
            </Link>
          </h3>
          <p className="truncate text-sm font-medium">
            Day {number} of {entry.title}
          </p>
        </div>
        <SaveButton entry={entry} className="bg-white/55 hover:bg-white/85" />
      </div>
      <ol className="flex flex-1 flex-col gap-1 text-ink">
        {stops.slice(0, 4).map((label) => (
          <li
            key={label}
            className="flex min-h-9.5 max-h-13 flex-1 items-center gap-2 rounded-md bg-paper px-1.5 pr-2.5 sm:min-h-11"
          >
            <ObjTile name={objectFor(label)} className="size-7 rounded-sm" />
            <span className="line-clamp-2 min-w-0 text-sm leading-4.5 font-medium max-sm:line-clamp-1">
              {label}
            </span>
          </li>
        ))}
      </ol>
      <div className="px-2 pt-2 pb-1.5">
        <Price entry={entry} whole className="text-deep!" />
        <p className="mt-0.5 text-xs">{origin(entry)}</p>
      </div>
    </article>
  );
}

const ARRIVAL = /check[- ]?in|lunch|breakfast|dinner|drive|ferry from|boat from|return|back to/i;

/** The whole trip as its days: where each one goes and how full it is. */
function RouteCard({ entry }: { entry: FeedEntry }) {
  return (
    <article
      {...warm(entry)}
      className={cx(shell, 'bg-paper shadow-card hover:shadow-raised max-sm:col-span-2')}
    >
      <div className="flex items-start gap-2 pt-1.5 pr-1.5 pb-2 pl-2">
        <div className="min-w-0 flex-1">
          <h3 className="display text-lg">
            <Link to={`/t/${entry.slug}`} state={peekOf(entry)} className={cover} viewTransition>
              {entry.destinations[0]}, day by day
            </Link>
          </h3>
          <p className="truncate text-sm text-slate">{entry.title}</p>
        </div>
        <SaveButton entry={entry} className="bg-well hover:bg-rule" />
      </div>
      <ol className="flex flex-1 flex-col divide-y divide-rule px-2 pb-1">
        {entry.outline.slice(0, 5).map((stops, i) => (
          <li
            key={i}
            className={cx(
              dayClass(i + 1),
              'flex min-h-9.5 max-h-13 flex-1 items-center gap-2.5 sm:min-h-11',
            )}
          >
            <span className="grid size-6.5 shrink-0 place-items-center rounded-sm bg-tint text-xs font-semibold text-deep">
              {i + 1}
            </span>
            <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-4.5 font-medium max-sm:line-clamp-1">
              {stops.find((s) => !ARRIVAL.test(s)) ?? stops[0]}
            </span>
          </li>
        ))}
      </ol>
      <div className="px-2 pt-1.5 pb-1.5">
        <Price entry={entry} />
        <p className="mt-0.5 text-xs text-slate">{origin(entry)}</p>
      </div>
    </article>
  );
}

export function CardSkeleton() {
  return (
    <div aria-hidden className="rounded-xl bg-paper p-1.5 shadow-card">
      <div className="aspect-[4/3] animate-breathe rounded-lg bg-well" />
      <div className="mt-3 ml-1.5 h-3.5 w-3/4 animate-breathe rounded-full bg-well" />
      <div className="mt-2 ml-1.5 h-3 w-1/2 animate-breathe rounded-full bg-well" />
      <div className="mx-1.5 mt-3.5 mb-2.5 h-3 animate-breathe rounded-full bg-well" />
    </div>
  );
}

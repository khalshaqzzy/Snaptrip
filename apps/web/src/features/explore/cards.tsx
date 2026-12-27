import type { FeedEntry } from '@snaptrip/shared';
import { BookmarkSimpleIcon } from '@phosphor-icons/react';
import { Link } from 'react-router';
import { formatIdr, plural } from '../../lib/format.js';
import { IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { TripBar } from '../../ui/day.js';
import { Obj, objectFor, ObjTile, type ObjectName } from '../../ui/objects.js';
import { Photo } from '../../ui/photo.js';
import { Tag } from '../../ui/tag.js';
import { useSave } from './queries.js';

/** Neighbours in the grid never share a colour, whichever kind of card they are. */
const feedColor = (index: number) => dayClass(((index * 3 + 4) % 7) + 1);

/** The different kinds of things in a trip, most telling first. */
export function packedObjects(outline: readonly (readonly string[])[], max: number): ObjectName[] {
  const plain = new Set<ObjectName>(['bed', 'plane', 'camera']);
  const all = [...new Set(outline.flat().map((label) => objectFor(label)))];
  return [...all.filter((n) => !plain.has(n)), ...all.filter((n) => plain.has(n))].slice(0, max);
}

function SaveButton({ entry, tone }: { entry: FeedEntry; tone: 'photo' | 'plain' }) {
  const save = useSave();
  return (
    <IconButton
      size="sm"
      label={entry.saved ? `Remove ${entry.title} from saved` : `Save ${entry.title}`}
      aria-pressed={entry.saved}
      tone={tone}
      className="relative z-10"
      onClick={() => save(entry.slug, !entry.saved)}
    >
      <BookmarkSimpleIcon weight={entry.saved ? 'fill' : 'bold'} />
    </IconButton>
  );
}

/** The whole card opens the story; the save button stays on top of it. */
const cover = 'after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-none';
const shell =
  'group relative flex min-w-0 flex-col rounded-xl p-1.5 transition-shadow duration-200 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ink';

export function FeedCard({ entry, index }: { entry: FeedEntry; index: number }) {
  const color = feedColor(index);
  if (entry.kind === 'day_spotlight') return <DayCard entry={entry} color={color} />;
  if (entry.kind === 'route_guide') return <RouteCard entry={entry} color={color} />;
  return <TripCard entry={entry} color={color} eager={index < 4} />;
}

export function TripCard({
  entry,
  color,
  eager = false,
}: {
  entry: FeedEntry;
  color: string;
  eager?: boolean;
}) {
  return (
    <article className={cx(shell, color, 'bg-paper shadow-card hover:shadow-raised')}>
      <div className="relative overflow-hidden rounded-lg">
        {entry.cover ? (
          <Photo
            photo={entry.cover}
            alt=""
            eager={eager}
            sizes="(min-width: 64rem) 22vw, (min-width: 40rem) 32vw, 48vw"
            className="aspect-[4/3]"
          />
        ) : (
          <div className="tinted flex aspect-[4/3] items-center justify-center gap-2">
            {packedObjects(entry.outline, 3).map((name) => (
              <Obj key={name} name={name} className="w-1/5" />
            ))}
          </div>
        )}
        <div className="absolute top-1.5 right-1.5">
          <SaveButton entry={entry} tone="photo" />
        </div>
        {entry.provenance === 'community' && (
          <Tag tone="paper" className="absolute bottom-1.5 left-1.5 h-5">
            {entry.tripState === 'traveled' ? 'By a traveler' : 'Traveler’s plan'}
          </Tag>
        )}
      </div>
      <div className="flex flex-1 flex-col px-1.5 pt-2 pb-1.5">
        <h3 className="leading-4.5 font-semibold tracking-[-0.01em]">
          <Link to={`/t/${entry.slug}`} className={cover} viewTransition>
            {entry.title}
          </Link>
        </h3>
        <p className="mt-0.5 truncate text-sm text-slate">
          {entry.destinations.slice(0, 2).join(', ')}
        </p>
        <TripBar stops={entry.outline.map((day) => day.length)} className="mt-2.5" />
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
          {entry.perPersonIdr !== null ? (
            <p className="whitespace-nowrap">
              <span className="font-semibold">{formatIdr(entry.perPersonIdr)}</span>
              <span className="text-slate max-sm:hidden"> per person</span>
              <span className="sr-only sm:hidden"> per person</span>
            </p>
          ) : (
            <p className="text-slate">Cost not shared</p>
          )}
          <p className="text-slate">{plural(entry.durationDays, 'day')}</p>
        </div>
      </div>
    </article>
  );
}

function DayCard({ entry, color }: { entry: FeedEntry; color: string }) {
  const stops = entry.outline[0] ?? [];
  return (
    <article className={cx(shell, color, 'tinted text-deep hover:shadow-raised max-sm:col-span-2')}>
      <div className="flex items-start gap-2 pt-1.5 pr-0.5 pb-2 pl-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{plural(stops.length, 'stop')}</p>
          <h3 className="display text-xl">
            <Link
              to={`/t/${entry.slug}?day=${entry.dayNumber ?? 1}`}
              className={cover}
              viewTransition
            >
              One day in {entry.destinations[0]}
            </Link>
          </h3>
        </div>
        <SaveButton entry={entry} tone="plain" />
      </div>
      <ol className="grid flex-1 gap-1 text-ink max-sm:grid-cols-2">
        {stops.slice(0, 4).map((label) => (
          <li
            key={label}
            className="flex min-h-11 items-center gap-2 rounded-lg bg-paper p-1.5 pr-2.5 max-sm:last:odd:col-span-2"
          >
            <ObjTile name={objectFor(label)} className="size-8 rounded-sm" />
            <span className="line-clamp-2 min-w-0 text-sm leading-4.5 font-medium">{label}</span>
          </li>
        ))}
      </ol>
    </article>
  );
}

const ROAD = [
  [14, 30],
  [38, 18],
  [66, 26],
  [84, 52],
  [54, 62],
  [22, 78],
] as const;

/** Stops of the whole trip as things along one road. */
function RouteCard({ entry, color }: { entry: FeedEntry; color: string }) {
  const names = packedObjects(entry.outline, 6);
  return (
    <article className={cx(shell, color, 'tinted text-deep hover:shadow-raised max-sm:col-span-2')}>
      <div className="relative min-h-34 flex-1 sm:min-h-40" aria-hidden>
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full"
          fill="none"
          strokeLinecap="round"
        >
          <path
            d="M14 30C20 16 30 14 38 18S56 28 66 26 88 36 84 52 66 60 54 62 24 62 22 78"
            stroke="#fff"
            strokeOpacity="0.7"
            vectorEffect="non-scaling-stroke"
            style={{ strokeWidth: 9 }}
          />
          <path
            d="M14 30C20 16 30 14 38 18S56 28 66 26 88 36 84 52 66 60 54 62 24 62 22 78"
            stroke="var(--day-line)"
            strokeDasharray="0 7"
            vectorEffect="non-scaling-stroke"
            style={{ strokeWidth: 2.5 }}
          />
        </svg>
        {names.map((name, i) => (
          <span
            key={name}
            className="absolute grid size-10 -translate-1/2 place-items-center rounded-full bg-paper shadow-card"
            style={{ left: `${ROAD[i]![0]}%`, top: `${ROAD[i]![1]}%` }}
          >
            <Obj name={name} className="size-6.5" />
          </span>
        ))}
      </div>
      <div className="flex items-center gap-2 rounded-lg bg-paper py-2 pr-1 pl-3 text-ink">
        <div className="min-w-0 flex-1">
          <h3 className="leading-4.5 font-semibold tracking-[-0.01em]">
            <Link to={`/t/${entry.slug}#rides`} className={cover} viewTransition>
              {entry.title}
            </Link>
          </h3>
          <p className="mt-0.5 text-sm text-slate">
            {plural(entry.outline.flat().length, 'stop')} over {plural(entry.durationDays, 'day')}
          </p>
        </div>
        <SaveButton entry={entry} tone="plain" />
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
      <div className="mx-1.5 mt-5 mb-7 h-1.5 animate-breathe rounded-full bg-well" />
    </div>
  );
}

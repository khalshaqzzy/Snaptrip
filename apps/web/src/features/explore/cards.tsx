import type { FeedEntry } from '@snaptrip/shared';
import { BookmarkSimpleIcon } from '@phosphor-icons/react';
import { Link } from 'react-router';
import { formatIdr, plural } from '../../lib/format.js';
import { IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { Obj, objectFor, ObjTile, type ObjectName } from '../../ui/objects.js';
import { Photo } from '../../ui/photo.js';
import { useSave } from './queries.js';

/** Neighbours in the grid never share a colour, whichever kind of card they are. */
const feedColor = (index: number) => dayClass(((index * 3 + 4) % 7) + 1);

/** The different kinds of things in a trip, most telling first. */
export function packedObjects(outline: readonly (readonly string[])[], max: number): ObjectName[] {
  const plain = new Set<ObjectName>(['bed', 'plane', 'camera']);
  const all = [...new Set(outline.flat().map((label) => objectFor(label)))];
  return [...all.filter((n) => !plain.has(n)), ...all.filter((n) => plain.has(n))].slice(0, max);
}

function SaveButton({ entry, tone }: { entry: FeedEntry; tone: 'photo' | 'paper' }) {
  const save = useSave();
  return (
    <IconButton
      label={entry.saved ? 'Remove from saved' : 'Save this trip'}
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
  'group relative flex min-w-0 flex-col rounded-xl has-[a:focus-visible]:outline-[2.5px] has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ink';

export function FeedCard({ entry, index }: { entry: FeedEntry; index: number }) {
  const color = feedColor(index);
  if (entry.kind === 'day_spotlight') return <DayCard entry={entry} color={color} />;
  if (entry.kind === 'route_guide') return <RouteCard entry={entry} color={color} />;
  return <TripCard entry={entry} color={color} eager={index < 3} />;
}

function TripCard({ entry, color, eager }: { entry: FeedEntry; color: string; eager: boolean }) {
  const objects = packedObjects(entry.outline, 3);
  return (
    <article className={cx(shell, color, 'bg-paper p-2.5')}>
      <div className="relative">
        {entry.cover ? (
          <Photo
            photo={entry.cover}
            alt=""
            eager={eager}
            sizes="(min-width: 64rem) 30vw, 95vw"
            className="aspect-[4/3] rounded-lg"
          />
        ) : (
          <div className="flex aspect-[4/3] items-end justify-center gap-3 rounded-lg bg-tint p-6">
            {objects.map((name) => (
              <Obj key={name} name={name} className="w-1/4" />
            ))}
          </div>
        )}
        <div className="absolute top-2.5 right-2.5">
          <SaveButton entry={entry} tone="photo" />
        </div>
        {entry.cover && (
          <div className="absolute -bottom-5 left-3 flex gap-1">
            {objects.map((name) => (
              <ObjTile key={name} name={name} className="size-12 rounded-md ring-3 ring-paper" />
            ))}
          </div>
        )}
      </div>
      <div className={cx('flex flex-1 flex-col px-3 pb-2.5', entry.cover ? 'pt-8' : 'pt-4')}>
        <h3 className="display text-xl">
          <Link to={`/t/${entry.slug}`} className={cover} viewTransition>
            {entry.title}
          </Link>
        </h3>
        <p className="mt-1 text-slate">
          {plural(entry.durationDays, 'day')} in {entry.destinations.slice(0, 2).join(' and ')}
        </p>
        <div className="mt-auto flex items-baseline justify-between gap-3 pt-4">
          {entry.perPersonIdr !== null ? (
            <p>
              <span className="display text-xl">{formatIdr(entry.perPersonIdr)}</span>{' '}
              <span className="text-sm text-slate">per person</span>
            </p>
          ) : (
            <p className="text-sm text-slate">Cost not shared</p>
          )}
          {entry.provenance === 'community' && (
            <p className="text-sm font-semibold">
              {entry.tripState === 'traveled' ? 'By a traveler' : 'Planned by a traveler'}
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

function DayCard({ entry, color }: { entry: FeedEntry; color: string }) {
  const stops = entry.outline[0] ?? [];
  return (
    <article className={cx(shell, color, 'bg-tint p-2.5 text-deep')}>
      <div className="flex items-start justify-between gap-3 pt-3 pr-0.5 pb-4 pl-3">
        <div className="min-w-0">
          <h3 className="display text-2xl">
            <Link
              to={`/t/${entry.slug}?day=${entry.dayNumber ?? 1}`}
              className={cover}
              viewTransition
            >
              A day in {entry.destinations[0]}
            </Link>
          </h3>
          <p className="mt-1 font-medium">{plural(stops.length, 'stop')} in one day</p>
        </div>
        <SaveButton entry={entry} tone="paper" />
      </div>
      <ol className="flex flex-1 flex-col gap-1.5 text-ink">
        {stops.slice(0, 4).map((label) => (
          <li key={label} className="flex flex-1 items-center gap-3 rounded-lg bg-paper p-2 pr-4">
            <ObjTile name={objectFor(label)} className="size-12 rounded-md" />
            <span className="line-clamp-2 min-w-0 leading-snug font-semibold">{label}</span>
          </li>
        ))}
      </ol>
    </article>
  );
}

/** Stops of the whole trip as things along one winding road. */
function RouteCard({ entry, color }: { entry: FeedEntry; color: string }) {
  const names = packedObjects(entry.outline, 6);
  const spots = [
    [18, 24],
    [50, 14],
    [82, 30],
    [68, 56],
    [32, 62],
    [56, 86],
  ] as const;
  return (
    <article className={cx(shell, color, 'bg-tint p-2.5 text-deep')}>
      <div className="relative min-h-60 flex-1" aria-hidden>
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full"
          fill="none"
        >
          <path
            d="M18 24 C28 8 40 8 50 14 S76 16 82 30 S80 52 68 56 S40 50 32 62 S40 84 56 86"
            stroke="var(--day-line)"
            strokeWidth="3"
            strokeDasharray="1 9"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            style={{ strokeWidth: 5 }}
          />
        </svg>
        {names.map((name, i) => (
          <span
            key={name}
            className="absolute size-16 -translate-1/2"
            style={{ left: `${spots[i]![0]}%`, top: `${spots[i]![1]}%` }}
          >
            <Obj name={name} className="size-full" />
          </span>
        ))}
      </div>
      <div className="mt-2 flex items-end justify-between gap-3 rounded-lg bg-paper p-4 text-ink">
        <div className="min-w-0">
          <h3 className="display text-xl">
            <Link to={`/t/${entry.slug}#rides`} className={cover} viewTransition>
              {entry.title}
            </Link>
          </h3>
          <p className="mt-1 text-slate">
            {plural(entry.outline.flat().length, 'stop')} over {plural(entry.durationDays, 'day')}
          </p>
        </div>
        <SaveButton entry={entry} tone="paper" />
      </div>
    </article>
  );
}

export function CardSkeleton() {
  return (
    <div aria-hidden className="rounded-xl bg-paper p-2.5">
      <div className="aspect-[4/3] animate-breathe rounded-lg bg-well" />
      <div className="mt-8 ml-3 h-6 w-3/4 animate-breathe rounded-full bg-well" />
      <div className="mt-3 mb-6 ml-3 h-4 w-1/2 animate-breathe rounded-full bg-well" />
    </div>
  );
}

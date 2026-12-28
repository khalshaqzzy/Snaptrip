import type { PublicStorySnapshot } from '@snaptrip/shared';
import { ImagesIcon } from '@phosphor-icons/react';
import { addDays, dateSpan, dayMonth, plural, weekday } from '../../lib/format.js';
import { byMode, MODES } from '../../lib/modes.js';
import { cx, dayClass } from '../../ui/cx.js';
import { Koper } from '../../ui/koper.js';
import { Obj, objectFor, objectsForDays, ObjTile, type ObjectName } from '../../ui/objects.js';
import { Photo } from '../../ui/photo.js';
import { Tag, type Tone } from '../../ui/tag.js';

type Story = PublicStorySnapshot;
type Day = Story['days'][number];
type Shot = Story['photos'][number];
export interface GalleryPhoto extends Shot {
  /** Stop the photo belongs to, or null for the trip as a whole. */
  stop: string | null;
}

/** Cover first, then photos of the trip as a whole, then every stop photo once. */
export function galleryOf(story: Story): GalleryPhoto[] {
  const atStops = story.days.flatMap((d) =>
    d.stops.flatMap((s) => s.photos.map((p) => ({ ...p, stop: s.label }))),
  );
  const cover = story.cover;
  const own = atStops.find((p) => p.url === cover?.url);
  const all = [
    ...(cover ? [own ?? { ...cover, stop: null }] : []),
    ...story.photos.map((p) => ({ ...p, stop: null })),
    ...atStops,
  ];
  return all.filter((p, i) => all.findIndex((q) => q.url === p.url) === i);
}

export function Provenance({ story, tone = 'paper' }: { story: Story; tone?: Tone }) {
  return (
    <>
      {story.provenance === 'curated' ? (
        <Tag tone={tone} className="pl-1">
          <Koper className="size-4!" />
          Curated by Snaptrip
        </Tag>
      ) : (
        <Tag tone={tone}>Community trip</Tag>
      )}
      {story.tripState && (
        <Tag tone={tone}>{story.tripState === 'traveled' ? 'Traveled' : 'Planned'}</Tag>
      )}
    </>
  );
}

/** Pointing at a photo that opens moves it a little closer. */
const zoom =
  '[&>img]:transition-[scale,opacity] [&>img]:duration-300 [&>img]:ease-settle group-hover:[&>img]:scale-[1.025]';

/** A long title steps down, so it never covers the photo it stands on. */
export const titleSize = (title: string, small = false) =>
  small ? 'text-2xl' : title.length > 45 ? 'text-2xl md:text-3xl' : 'text-3xl md:text-4xl';

/** Title, facts and photos. The cover carries the title; two more photos stand beside it. */
export function StoryHead({
  story,
  onPhoto,
  as: Heading = 'h1',
  small = false,
}: {
  story: Story;
  onPhoto?: (index: number) => void;
  as?: 'h1' | 'h3';
  small?: boolean;
}) {
  const photos = galleryOf(story);
  const stops = story.days.reduce((sum, d) => sum + d.stops.length, 0);
  const facts = (
    <>
      {story.destinations.join(', ')}, {plural(story.durationDays, 'day')}, {plural(stops, 'stop')}
      {story.dates && <>, {dateSpan(story.dates.startDate, story.dates.endDate)}</>}
    </>
  );
  if (!photos.length) {
    // No picture stands in for a photo. The days are the cover, each in its colour with what it is about.
    const objects = objectsForDays(story.days);
    return (
      <div className="rounded-2xl bg-paper p-1.5 shadow-card">
        <div aria-hidden className={cx('flex gap-1', small ? 'h-20' : 'h-24 md:h-36')}>
          {story.days.slice(0, 7).map((d, i) => (
            <span
              key={d.number}
              className={cx(
                dayClass(d.number),
                'tinted relative grid min-w-0 flex-1 place-items-center rounded-lg first:rounded-l-xl last:rounded-r-xl',
              )}
            >
              {objects[i] && (
                <Obj
                  name={objects[i]}
                  className={cx('w-3/4', small ? 'max-w-11' : 'max-w-13 md:max-w-20')}
                />
              )}
              <span className="absolute top-1.5 left-2 text-xs font-semibold text-deep">
                {d.number}
              </span>
            </span>
          ))}
        </div>
        <div className="p-2.5 pt-3 md:p-3.5 md:pt-4">
          <div className="flex flex-wrap gap-1.5">
            <Provenance story={story} tone="neutral" />
          </div>
          <Heading className={cx('display mt-2', titleSize(story.title, small))}>
            {story.title}
          </Heading>
          <p className="mt-1 text-slate md:text-base">{facts}</p>
        </div>
      </div>
    );
  }
  const side = small ? [] : photos.slice(1, 3);
  return (
    <div
      className={cx(
        'grid gap-2',
        side.length > 0 && 'md:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)]',
      )}
    >
      <div
        className={cx(
          'group relative flex flex-col justify-end overflow-hidden rounded-2xl p-4 text-white md:p-5',
          small ? 'h-52' : 'h-60 md:h-84',
        )}
        style={small ? undefined : { viewTransitionName: 'cover' }}
      >
        <Photo photo={photos[0]!} eager className={cx('absolute! inset-0', onPhoto && zoom)} />
        <span className="scrim pointer-events-none absolute inset-0" />
        {onPhoto && (
          <button
            type="button"
            className="absolute inset-0 rounded-2xl focus-visible:-outline-offset-4 focus-visible:outline-white"
            aria-label={`Open ${plural(photos.length, 'photo')}`}
            onClick={() => onPhoto(0)}
          />
        )}
        {onPhoto && photos.length > 1 && (
          <Tag tone="paper" className="pointer-events-none absolute top-3 right-3">
            <ImagesIcon weight="bold" />
            {plural(photos.length, 'photo')}
          </Tag>
        )}
        <div className="pointer-events-none relative">
          <div className="flex flex-wrap gap-1.5">
            <Provenance story={story} />
          </div>
          <Heading className={cx('display mt-2', titleSize(story.title, small))}>
            {story.title}
          </Heading>
          <p className="mt-1 text-sm font-medium md:text-base">{facts}</p>
        </div>
      </div>
      {side.length > 0 && (
        <div className={cx('grid gap-2 max-md:hidden', side.length > 1 && 'grid-rows-2')}>
          {side.map((photo, i) => (
            <button
              key={photo.url}
              type="button"
              className="group relative min-h-0 overflow-hidden rounded-2xl"
              aria-label={`Open photo: ${photo.caption || (photo.stop ?? 'the whole trip')}`}
              onClick={() => onPhoto?.(i + 1)}
            >
              <Photo photo={photo} alt="" eager sizes="25vw" className={cx('size-full', zoom)} />
            </button>
          ))}
        </div>
      )}
      {small && photos.length > 1 && (
        <ul className="grid grid-cols-5 gap-1.5" aria-label="More photos">
          {photos.slice(1, 6).map((photo, i) => (
            <li key={photo.url} className="relative overflow-hidden rounded-md">
              <Photo photo={photo} sizes="120px" className="aspect-[4/3]" />
              {i === 4 && photos.length > 6 && (
                <span className="absolute inset-0 grid place-items-center bg-ink/60 font-semibold text-white">
                  +{photos.length - 6}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Every day as its own panel, stops in the order they happen. */
export function StoryDays({
  story,
  onPhoto,
  highlight = null,
  columns = false,
  className,
}: {
  story: Story;
  onPhoto?: (url: string) => void;
  highlight?: number | null;
  /** Two days side by side on wide pages, still read left to right. */
  columns?: boolean;
  className?: string;
}) {
  const objects = objectsForDays(story.days);
  const free = (i: number) => story.days[i]?.stops.length === 0;
  return (
    <div
      className={cx(
        'grid gap-2.5',
        // The last of an odd number of days takes the full width, with its stops in two columns.
        columns &&
          'min-[68rem]:grid-cols-2 min-[68rem]:[&>:last-child:nth-child(odd)]:col-span-2 min-[68rem]:[&>:last-child:nth-child(odd)_ol]:block min-[68rem]:[&>:last-child:nth-child(odd)_ol]:columns-2 min-[68rem]:[&>:last-child:nth-child(odd)_ol]:gap-2',
        className,
      )}
    >
      {story.days.map((day, i) => {
        // Free days in a row say so once.
        if (free(i) && free(i - 1)) return null;
        const rest = story.days.slice(i).findIndex((d) => d.stops.length > 0);
        const days = free(i) ? story.days.slice(i, rest < 0 ? undefined : i + rest) : [];
        return days.length > 1 ? (
          <FreeDays key={day.number} days={days} dates={story.dates} />
        ) : (
          <DayPanel
            key={day.number}
            day={day}
            object={objects[i]}
            date={story.dates && addDays(story.dates.startDate, day.number - 1)}
            highlight={highlight === day.number}
            onPhoto={onPhoto}
          />
        );
      })}
    </div>
  );
}

/** Days without a stop, in one row with the colour of each. The strip still leads to every one. */
function FreeDays({ days, dates }: { days: readonly Day[]; dates: Story['dates'] }) {
  const [first, last] = [days[0]!.number, days.at(-1)!.number];
  const name = `Days ${first} ${last === first + 1 ? 'and' : 'to'} ${last}`;
  return (
    <section
      aria-label={name}
      className="flex min-w-0 items-center gap-3 self-start rounded-2xl bg-paper p-3.5 shadow-card"
    >
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold">{name}</h2>
        <p className="text-sm text-slate">
          {dates &&
            `${dateSpan(addDays(dates.startDate, first - 1), addDays(dates.startDate, last - 1))}, `}
          {dates ? 'nothing planned' : 'Nothing planned'}
        </p>
      </div>
      <span className="flex shrink-0 gap-0.5">
        {days.map((d) => (
          <span
            key={d.number}
            id={`day-${d.number}`}
            data-day-panel={d.number}
            aria-hidden
            className={cx(
              dayClass(d.number),
              'grid h-7 min-w-5 scroll-mt-20 place-items-center rounded-xs bg-tint px-1 text-xs font-semibold text-deep max-[30rem]:min-w-0',
            )}
          >
            {d.number}
          </span>
        ))}
      </span>
    </section>
  );
}

function DayPanel({
  day,
  object,
  date,
  highlight,
  onPhoto,
}: {
  day: Day;
  object: ObjectName | undefined;
  date: string | null;
  highlight: boolean;
  onPhoto: ((url: string) => void) | undefined;
}) {
  const name = `Day ${day.number}`;
  const free = day.stops.length === 0;
  const when = date
    ? `${weekday(date)} ${dayMonth(date)}`
    : free
      ? 'Nothing planned'
      : plural(day.stops.length, 'stop');
  // A day without a title is named by its date, or by its number when that is private too.
  const [title, detail] = day.title
    ? [day.title, `${name}, ${when}`]
    : date
      ? [when, name]
      : [name, when];
  return (
    <section
      id={`day-${day.number}`}
      data-day-panel={day.number}
      aria-label={`Day ${day.number}`}
      className={cx(
        dayClass(day.number),
        'tinted min-w-0 scroll-mt-20 rounded-2xl p-2 text-deep',
        highlight && 'animate-point',
      )}
    >
      <div className="flex items-center gap-2 px-2 pt-1 pb-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{detail}</p>
          <h2 className="display text-xl">{title}</h2>
        </div>
        {object && <Obj name={object} className="size-11 shrink-0" />}
      </div>
      {free && date && <p className="px-2 pb-2 text-sm font-medium">Nothing planned</p>}
      <ol className="flex flex-col text-ink">
        {day.stops.map((stop, i) => (
          <Stop
            key={`${i}-${stop.label}`}
            stop={stop}
            by={day.stops[i - 1]?.onward ?? null}
            first={i === 0}
            onPhoto={onPhoto}
          />
        ))}
      </ol>
    </section>
  );
}

function Stop({
  stop,
  by,
  first,
  onPhoto,
}: {
  stop: Day['stops'][number];
  /** The way here. It stays with the stop it leads to when a day is split over two columns. */
  by: Day['stops'][number]['onward'] | null;
  first: boolean;
  onPhoto: ((url: string) => void) | undefined;
}) {
  const photo = stop.photos[0];
  return (
    <li className="break-inside-avoid">
      {!first &&
        (by ? (
          <div className="flex h-6.5 items-center gap-2.5 pl-1.5 text-xs font-medium text-deep">
            <span className="relative flex w-9 items-center justify-center self-stretch">
              <span aria-hidden className="absolute inset-y-0 w-0.5 bg-deep/20" />
              <span className="relative grid size-6 place-items-center rounded-full bg-paper">
                <Obj name={MODES[by].object} className="size-4.5" />
              </span>
            </span>
            {byMode(by)}
          </div>
        ) : (
          <div className="h-1" />
        ))}
      <div
        className={cx(
          'group relative flex items-center gap-2.5 rounded-lg bg-paper p-1.5 pr-3',
          photo && onPhoto && 'transition-colors hover:bg-mist',
        )}
      >
        <ObjTile name={objectFor(stop.label, stop.type)} className="size-9 rounded-sm" />
        <span className="min-w-0 flex-1">
          <span className="block leading-4.5 font-semibold">{stop.label}</span>
          <span className="block text-xs text-slate">{stop.startTime ?? 'Any time'}</span>
        </span>
        {photo && (
          <button
            type="button"
            disabled={!onPhoto}
            onClick={() => onPhoto?.(photo.url)}
            aria-label={`Open photo of ${stop.label}`}
            // The whole row opens the photo.
            className="-mr-1.5 shrink-0 rounded-sm after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ink"
          >
            <Photo
              photo={photo}
              alt=""
              sizes="64px"
              className="h-9 w-12 rounded-sm ring-ink/60 transition-shadow group-hover:ring-2"
            />
          </button>
        )}
      </div>
    </li>
  );
}

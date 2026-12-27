import type { PublicStorySnapshot } from '@snaptrip/shared';
import { ImagesIcon } from '@phosphor-icons/react';
import { addDays, dateSpan, dayMonth, plural, weekday } from '../../lib/format.js';
import { useMediaQuery } from '../../lib/hooks.js';
import { byMode, MODES } from '../../lib/modes.js';
import { cx, dayClass } from '../../ui/cx.js';
import { DayBlocks } from '../../ui/day.js';
import { Koper } from '../../ui/koper.js';
import { Obj, objectFor, objectForDay, ObjTile } from '../../ui/objects.js';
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
    const days = story.days.map((d) => ({ day: d.number, name: objectForDay(d.stops, d.title) }));
    const every = [
      ...days,
      ...story.days.flatMap((d) =>
        d.stops.map((s) => ({ day: d.number, name: objectFor(s.label, s.type) })),
      ),
    ];
    const objects = every.filter(
      (o, i) => o.name && every.findIndex((e) => e.name === o.name) === i,
    );
    return (
      <div className="flex items-center gap-4 rounded-2xl bg-paper p-4 shadow-card md:p-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap gap-1.5">
            <Provenance story={story} tone="neutral" />
          </div>
          <Heading className={cx('display mt-2', small ? 'text-2xl' : 'text-3xl md:text-4xl')}>
            {story.title}
          </Heading>
          <p className="mt-1 text-slate md:text-base">{facts}</p>
          <DayBlocks stops={story.days.map((d) => d.stops.length)} className="mt-3 max-w-md" />
        </div>
        {!small && (
          <div className="grid grid-cols-2 gap-1.5 max-sm:hidden" aria-hidden>
            {objects.slice(0, 4).map(({ day, name }) => (
              <span key={name} className={dayClass(day)}>
                <ObjTile name={name!} className="size-15 rounded-lg" />
              </span>
            ))}
          </div>
        )}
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
          'relative flex flex-col justify-end overflow-hidden rounded-2xl p-4 text-white md:p-5',
          small ? 'h-52' : 'h-60 md:h-84',
        )}
        style={small ? undefined : { viewTransitionName: 'cover' }}
      >
        <Photo photo={photos[0]!} eager className="absolute! inset-0" />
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
          <Heading className={cx('display mt-2', small ? 'text-2xl' : 'text-3xl md:text-4xl')}>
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
              className="relative min-h-0 overflow-hidden rounded-2xl"
              aria-label={`Open photo: ${photo.caption || (photo.stop ?? 'the whole trip')}`}
              onClick={() => onPhoto?.(i + 1)}
            >
              <Photo photo={photo} alt="" eager sizes="25vw" className="size-full" />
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

/** Each day goes under the shorter column, so days read left to right without holes. */
function split(days: readonly Day[]): [Day[], Day[]] {
  const columns: [Day[], Day[]] = [[], []];
  const height = [0, 0];
  for (const day of days) {
    const to = height[1]! < height[0]! ? 1 : 0;
    columns[to].push(day);
    height[to]! += 1.4 + day.stops.length * 1.5;
  }
  return columns;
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
  /** Uses two columns on wide pages. */
  columns?: boolean;
  className?: string;
}) {
  const wide = useMediaQuery('(min-width: 68rem)');
  const panel = (day: Day, broad = false) => (
    <DayPanel
      key={day.number}
      broad={broad}
      day={day}
      date={story.dates && addDays(story.dates.startDate, day.number - 1)}
      highlight={highlight === day.number}
      onPhoto={onPhoto}
    />
  );
  if (!columns || !wide || story.days.length < 2) {
    return <div className={cx('grid gap-2.5', className)}>{story.days.map((d) => panel(d))}</div>;
  }
  // The last of an odd number of days takes the full width, so no column ends in a hole.
  const odd = story.days.length % 2 === 1;
  return (
    <div className={cx('grid gap-2.5', className)}>
      <div className="grid grid-cols-2 items-start gap-2.5">
        {split(odd ? story.days.slice(0, -1) : story.days).map((part, i) => (
          <div key={i} className="grid min-w-0 gap-2.5">
            {part.map((d) => panel(d))}
          </div>
        ))}
      </div>
      {odd && panel(story.days.at(-1)!, true)}
    </div>
  );
}

function DayPanel({
  day,
  date,
  highlight,
  broad,
  onPhoto,
}: {
  day: Day;
  date: string | null;
  highlight: boolean;
  /** Stops run in two columns. */
  broad: boolean;
  onPhoto: ((url: string) => void) | undefined;
}) {
  const object = objectForDay(day.stops, day.title);
  const name = `Day ${day.number}`;
  const when = date ? `${weekday(date)} ${dayMonth(date)}` : plural(day.stops.length, 'stop');
  // A day without a title is named by its date, or by its number when that is private too.
  const [title, detail] = day.title
    ? [day.title, `${name}, ${when}`]
    : date
      ? [when, name]
      : [name, when];
  const half = broad ? Math.ceil(day.stops.length / 2) : day.stops.length;
  return (
    <section
      id={`day-${day.number}`}
      data-day-panel={day.number}
      aria-label={`Day ${day.number}`}
      className={cx(
        dayClass(day.number),
        'tinted scroll-mt-20 rounded-2xl p-1.5 text-deep',
        highlight && 'outline-2 outline-offset-2 outline-deep',
      )}
    >
      <div className="flex items-center gap-2 px-2 pt-1 pb-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{detail}</p>
          <h2 className="display text-xl">{title}</h2>
        </div>
        {object && <Obj name={object} className="size-11 shrink-0" />}
      </div>
      {day.stops.length === 0 && <p className="px-2 pb-2 text-sm font-medium">Nothing planned</p>}
      <div className={cx(broad && 'grid grid-cols-2 items-start gap-1.5')}>
        {[day.stops.slice(0, half), day.stops.slice(half)].map(
          (stops, part) =>
            stops.length > 0 && (
              <ol key={part} start={part * half + 1} className="flex flex-col text-ink">
                {stops.map((stop, i) => (
                  <Stop
                    key={`${i}-${stop.label}`}
                    stop={stop}
                    last={part * half + i === day.stops.length - 1}
                    onPhoto={onPhoto}
                  />
                ))}
              </ol>
            ),
        )}
      </div>
    </section>
  );
}

function Stop({
  stop,
  last,
  onPhoto,
}: {
  stop: Day['stops'][number];
  last: boolean;
  onPhoto: ((url: string) => void) | undefined;
}) {
  const photo = stop.photos[0];
  return (
    <li>
      <div className="flex items-center gap-2.5 rounded-lg bg-paper p-1.5 pr-3">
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
            className="hit -mr-1.5 shrink-0 rounded-sm"
          >
            <Photo photo={photo} alt="" sizes="64px" className="h-9 w-12 rounded-sm" />
          </button>
        )}
      </div>
      {!last &&
        (stop.onward ? (
          <div className="flex h-6.5 items-center gap-2.5 pl-1.5 text-xs font-medium text-deep">
            <span className="relative flex w-9 items-center justify-center self-stretch">
              <span aria-hidden className="absolute inset-y-0 w-0.5 bg-deep/20" />
              <span className="relative grid size-6 place-items-center rounded-full bg-paper">
                <Obj name={MODES[stop.onward].object} className="size-4.5" />
              </span>
            </span>
            {byMode(stop.onward)}
          </div>
        ) : (
          <div className="h-1" />
        ))}
    </li>
  );
}

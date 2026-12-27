import type { PublicStorySnapshot } from '@snaptrip/shared';
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { addDays, dateSpan, dayMonth, plural, weekday } from '../../lib/format.js';
import { IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { Koper } from '../../ui/koper.js';
import { Obj, objectFor, ObjTile, type ObjectName } from '../../ui/objects.js';
import { Dialog } from '../../ui/overlay.js';
import { Photo } from '../../ui/photo.js';
import { Tag } from '../../ui/tag.js';

type Story = PublicStorySnapshot;
type Shot = Story['days'][number]['stops'][number]['photos'][number];
export interface GalleryPhoto extends Shot {
  /** Stop the photo belongs to, or null for the trip as a whole. */
  stop: string | null;
}

/** Cover first, then every stop photo once. */
export function galleryOf(story: Story): GalleryPhoto[] {
  const shots = story.days.flatMap((d) =>
    d.stops.flatMap((s) => s.photos.map((p) => ({ ...p, stop: s.label }))),
  );
  const cover = story.cover;
  if (!cover) return shots;
  const own = shots.find((p) => p.url === cover.url);
  return [own ?? { ...cover, stop: null }, ...shots.filter((p) => p.url !== cover.url)];
}

export function Provenance({ story }: { story: Story }) {
  return (
    <>
      {story.provenance === 'curated' ? (
        <Tag tone="paper" className="pl-1">
          <Koper className="size-4!" />
          Curated by Snaptrip
        </Tag>
      ) : (
        <Tag tone="paper">Community Story</Tag>
      )}
      {story.tripState && (
        <Tag tone="paper">{story.tripState === 'traveled' ? 'Traveled' : 'Planned'}</Tag>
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
  const side = small ? [] : photos.slice(1, 3);
  const stops = story.days.reduce((sum, d) => sum + d.stops.length, 0);
  const text = (
    <>
      <div className="flex flex-wrap gap-1.5">
        <Provenance story={story} />
      </div>
      <Heading className={cx('display mt-2', small ? 'text-2xl' : 'text-3xl md:text-4xl')}>
        {story.title}
      </Heading>
      <p className="mt-1 text-sm font-medium opacity-95 md:text-base">
        {story.destinations.join(', ')}, {plural(story.durationDays, 'day')},{' '}
        {plural(stops, 'stop')}
        {story.dates && <>, {dateSpan(story.dates.startDate, story.dates.endDate)}</>}
      </p>
    </>
  );
  if (!photos.length) {
    const objects = [
      ...new Set(story.days.flatMap((d) => d.stops.map((s) => objectFor(s.label, s.type)))),
    ].slice(0, 4);
    return (
      <div className="day-1 tinted flex min-h-48 flex-col justify-between gap-6 rounded-2xl p-4 text-deep md:p-5">
        <div className="flex gap-2" aria-hidden>
          {objects.map((name) => (
            <Obj key={name} name={name} className={small ? 'size-10' : 'size-14'} />
          ))}
        </div>
        <div>{text}</div>
      </div>
    );
  }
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
          small ? 'h-52' : 'h-64 md:h-84',
        )}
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
        <div className="pointer-events-none relative">{text}</div>
      </div>
      {side.length > 0 && (
        <div className="grid grid-rows-2 gap-2 max-md:hidden">
          {side.map((photo, i) => (
            <button
              key={photo.url}
              type="button"
              className="relative min-h-0 overflow-hidden rounded-2xl"
              aria-label={`Open photo: ${photo.caption}`}
              onClick={() => onPhoto?.(i + 1)}
            >
              <Photo photo={photo} alt="" eager sizes="25vw" className="size-full" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Every day as its own panel, stops in the order they happen. */
export function StoryDays({
  story,
  onPhoto,
  highlight,
  className,
}: {
  story: Story;
  onPhoto?: (url: string) => void;
  highlight?: number | null;
  className?: string;
}) {
  return (
    <div className={cx('grid items-start gap-2.5', className)}>
      {story.days.map((day) => {
        const date = story.dates ? addDays(story.dates.startDate, day.number - 1) : null;
        return (
          <section
            key={day.number}
            id={`day-${day.number}`}
            aria-label={`Day ${day.number}`}
            className={cx(
              dayClass(day.number),
              'tinted scroll-mt-20 rounded-2xl p-1.5 text-deep',
              highlight === day.number && 'outline-2 outline-offset-2 outline-deep',
            )}
          >
            <div className="flex items-center gap-2 px-2 pt-1.5 pb-2">
              <h2 className="display flex-1 text-xl">Day {day.number}</h2>
              <p className="text-sm font-medium">
                {date ? `${weekday(date)}, ${dayMonth(date)}` : plural(day.stops.length, 'stop')}
              </p>
            </div>
            {day.stops.length === 0 && (
              <p className="px-2 pb-2 text-sm font-medium">Nothing planned</p>
            )}
            <ol className="flex flex-col gap-1 text-ink">
              {day.stops.map((stop, i) => (
                <Stop key={`${i}-${stop.label}`} stop={stop} onPhoto={onPhoto} />
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

function Stop({
  stop,
  onPhoto,
}: {
  stop: Story['days'][number]['stops'][number];
  onPhoto: ((url: string) => void) | undefined;
}) {
  const photo = stop.photos[0];
  const object: ObjectName = objectFor(stop.label, stop.type);
  return (
    <li className="flex items-center gap-2.5 rounded-lg bg-paper p-1.5 pr-3">
      <span className="w-10.5 shrink-0 pl-1 text-xs font-medium text-slate">
        {stop.startTime ?? 'Any time'}
      </span>
      <ObjTile name={object} className="size-9 rounded-sm" />
      <span className="min-w-0 flex-1 leading-4.5 font-medium">{stop.label}</span>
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
    </li>
  );
}

/** One photo at a time with its caption, stop and credit. Arrow keys move between photos. */
export function Lightbox({
  photos,
  index,
  onIndex,
}: {
  photos: readonly GalleryPhoto[];
  index: number | null;
  onIndex: (index: number | null) => void;
}) {
  // Keeps the last photo in place while the dialog closes.
  const [last, setLast] = useState(0);
  if (index !== null && index !== last) setLast(index);
  const at = index ?? last;
  const photo = photos[at];
  const go = (delta: number) => onIndex((at + delta + photos.length) % photos.length);
  return (
    <Dialog
      open={index !== null}
      onOpenChange={(open) => !open && onIndex(null)}
      size="lg"
      title={photo?.stop ?? 'Photo'}
    >
      {photo && (
        <div
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') go(1);
            if (e.key === 'ArrowLeft') go(-1);
          }}
        >
          <div className="relative">
            <Photo
              key={photo.url}
              photo={photo}
              eager
              sizes="(min-width: 48rem) 42rem, 100vw"
              className="aspect-[3/2] rounded-xl"
            />
            {photos.length > 1 && (
              <div className="absolute inset-x-2 top-1/2 flex -translate-y-1/2 justify-between">
                <IconButton label="Previous photo" tone="photo" onClick={() => go(-1)}>
                  <CaretLeftIcon weight="bold" />
                </IconButton>
                <IconButton label="Next photo" tone="photo" onClick={() => go(1)}>
                  <CaretRightIcon weight="bold" />
                </IconButton>
              </div>
            )}
          </div>
          <p className="mt-3">{photo.caption}</p>
          <p className="mt-1 text-sm text-slate">
            {photo.aiIllustration ? 'AI illustration' : photo.credit}
            {photos.length > 1 && (
              <span className="float-right">
                {at + 1} of {photos.length}
              </span>
            )}
          </p>
        </div>
      )}
    </Dialog>
  );
}

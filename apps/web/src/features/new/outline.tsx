import { placeName, type StoryPhoto } from '@snaptrip/shared';
import { useState, type ReactNode } from 'react';
import { mediaUrl } from '../../lib/data/media.js';
import { addDays, dateSpan, dayOfMonth, formatIdr, plural, weekday } from '../../lib/format.js';
import { cx, dayClass } from '../../ui/cx.js';
import { leaving } from '../../ui/motion.js';
import { Obj } from '../../ui/objects.js';
import { Rolling } from '../../ui/rolling.js';
import { peopleIn, type Draft } from './draft.js';

export const tripName = (where: string, days: number) => `${plural(days, 'day')} in ${where}`;

/**
 * The trip as chosen so far. It holds only what the traveler said, so it never looks like a plan
 * that does not exist yet. The same photo, name and day colours open the trip.
 */
export function Outline({
  draft,
  budgetIdr,
  photo,
  moving,
  action,
}: {
  draft: Draft;
  budgetIdr: number | null;
  photo: StoryPhoto | null;
  /** On its way to the trip, where it becomes the cover. */
  moving: boolean;
  action: ReactNode;
}) {
  const where = placeName(draft.where);
  const people = peopleIn(draft);
  const dates = draft.startDate
    ? dateSpan(draft.startDate, addDays(draft.startDate, draft.days - 1))
    : null;
  return (
    <section
      aria-label="Your trip so far"
      className="lg:rounded-2xl lg:bg-paper lg:p-1.5 lg:shadow-card"
    >
      <div
        className={cx(
          'relative isolate flex min-h-24 flex-col justify-end overflow-hidden rounded-[1.25rem] px-3.5 pt-5 pb-2.5 transition-colors duration-280 lg:min-h-44 lg:px-4 lg:pb-3.5',
          // The photo leaves on its own, and nothing dark stays behind.
          photo
            ? cx('text-white', !moving && 'bg-ink')
            : where
              ? 'day-1 trip-hero text-white ring-1 ring-white/12 ring-inset'
              : 'day-1 tinted text-deep',
        )}
      >
        {photo ? (
          <div
            style={moving ? { viewTransitionName: 'cover' } : undefined}
            className="absolute inset-0 -z-10 bg-ink"
          >
            <img
              key={photo.url}
              src={mediaUrl(photo.url)}
              alt=""
              className="size-full animate-fade object-cover"
            />
            <span
              aria-hidden
              className="absolute inset-0 bg-linear-to-t from-ink/85 via-ink/40 via-45% to-ink/0 to-80%"
            />
          </div>
        ) : (
          <Obj
            key={where ? 'map' : 'plane'}
            name={where ? 'map' : 'plane'}
            className="absolute top-2 right-3 -z-10 size-16 animate-land lg:top-4 lg:right-5 lg:size-24"
          />
        )}
        <h2
          aria-live="polite"
          style={moving ? { viewTransitionName: 'cover-title' } : undefined}
          className={cx(
            'w-fit max-w-full display line-clamp-2 text-xl wrap-break-word lg:text-2xl',
            // Clear of the object in the corner.
            !photo && 'pr-18 lg:pr-26',
          )}
        >
          {where ? tripName(where, draft.days) : 'Your next trip'}
        </h2>
        <p
          style={moving ? leaving('words-new') : undefined}
          className={cx('truncate text-sm font-medium', (photo || where) && 'text-white/90')}
        >
          {dates ?? 'Koper finds good dates'}
        </p>
      </div>
      <Days draft={draft} />
      <dl className="mt-3 flex flex-col gap-2 px-3 text-sm max-lg:hidden">
        <Row label="Travelers">{plural(people, 'person', 'people')}</Row>
        <Row label="Leaving from" open="Koper makes a first guess">
          {placeName(draft.origin)}
        </Row>
        <Row label="Budget" open="Koper estimates the cost">
          {budgetIdr !== null && <Rolling>{formatIdr(budgetIdr)}</Rolling>}
        </Row>
        {budgetIdr !== null && people * draft.days > 1 && (
          <Row label="Per person, per day">
            <Rolling>
              {formatIdr(Math.round(budgetIdr / people / draft.days / 1000) * 1000)}
            </Rolling>
          </Row>
        )}
      </dl>
      {action && <div className="p-2.5 pt-3.5">{action}</div>}
    </section>
  );
}

function Row({ label, open, children }: { label: string; open?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-5 items-baseline justify-between gap-4">
      <dt className="text-slate">{label}</dt>
      <dd className={cx('min-w-0 truncate text-right', children ? 'font-semibold' : 'text-slate')}>
        {children || open}
      </dd>
    </div>
  );
}

/** One tile per day. The colours are the ones the days keep in the plan. */
function Days({ draft }: { draft: Draft }) {
  const { days, startDate } = draft;
  // The first tiles come in one after the other. One that is added later is there at once, and a
  // trip that was filled in before stands as it was left.
  const [first] = useState(draft.where ? 0 : days);
  const [kept] = useState(draft.where ? days : 0);
  return (
    <ol
      aria-label={plural(days, 'day')}
      className={cx(
        'mt-1 grid gap-1 lg:mt-1.5',
        days > 7 ? 'grid-cols-7' : 'auto-cols-fr grid-flow-col',
      )}
    >
      {Array.from({ length: days }, (_, i) => {
        const date = startDate ? addDays(startDate, i) : null;
        return (
          <li
            key={i}
            style={{ animationDelay: i < first ? `${i * 30}ms` : '0ms' }}
            className={cx(
              dayClass(i + 1),
              i >= kept && 'animate-land',
              'flex h-10 min-w-0 flex-col items-center justify-center rounded-md bg-tint text-deep first:rounded-bl-[1.125rem] last:rounded-br-[1.125rem] lg:h-14 lg:rounded-lg',
              days > 7 && 'rounded-md! lg:h-11',
            )}
          >
            {/* The word goes first where seven of them have to fit. */}
            <span className={cx('text-2xs font-medium', !date && days > 5 && 'max-lg:hidden')}>
              {date ? weekday(date) : 'Day'}
            </span>
            <span className="text-base leading-4.5 font-semibold">
              {date ? dayOfMonth(date) : i + 1}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

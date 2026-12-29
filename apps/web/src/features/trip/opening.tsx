import type { StoryPhoto } from '@snaptrip/shared';
import { useState } from 'react';
import { mediaUrl } from '../../lib/data/media.js';
import { cx, dayClass } from '../../ui/cx.js';
import type { View } from './context.js';
import { Skeleton } from '../../ui/feedback.js';

/** What a trip looked like before the page was loaded anew: on `/new`, or on its own page. */
export interface Look {
  /** Null for a trip that was just asked for and comes back from Google's sign-in. */
  tripId: string | null;
  title: string;
  place: string;
  photo: StoryPhoto | null;
  /** How high its head was, or null when that is not known. */
  head: number | null;
  /** Where the traveler was on the page. */
  at?: { view: View; day: number; scroll: number; koper: boolean; strip: boolean };
}
const LOOK_KEY = 'opening-trip';
export const keepLook = (look: Look) => sessionStorage.setItem(LOOK_KEY, JSON.stringify(look));

/** Read once per page load, because only the trip it opens with looks like this. */
let kept: Look | null = null;
try {
  kept = JSON.parse(sessionStorage.getItem(LOOK_KEY) ?? 'null') as Look | null;
} catch {
  // Without it the page only opens a little less smoothly.
}
sessionStorage.removeItem(LOOK_KEY);
let keptFor: string | null = null;
/** The trip this page load started with. Any other page there means nobody came back for one. */
export function lookFor(tripId: string | null): Look | null {
  keptFor ??= tripId ?? 'none';
  return keptFor === tripId && (kept?.tripId === null || kept?.tripId === tripId) ? kept : null;
}
export const tripInPath = () => /^\/trip\/([^/]+)$/.exec(location.pathname)?.[1] ?? null;

/** A reload shows the same page again. Every other way in starts at the start. */
export const opened = {
  again:
    (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)
      ?.type === 'reload',
};
/** Where the traveler was before a reload. */
export const wasAt = (tripId: string) => (opened.again && lookFor(tripId)?.at) || null;

export const COLUMNS = 'grid-cols-[minmax(0,1fr)_minmax(0,1.04fr)]';

/** Holds the place of a stop that is on its way. */
export function PlannedSoon() {
  return (
    <div className="flex animate-breathe items-center gap-2.5 rounded-lg bg-white/60 p-1.5">
      <span className="size-10 shrink-0 rounded-sm bg-tint" />
      <span className="flex flex-1 flex-col gap-1.5">
        <span className="h-3 w-2/5 rounded-xs bg-deep/15" />
        <span className="h-2.5 w-1/5 rounded-xs bg-deep/10" />
      </span>
    </div>
  );
}

/** The page as it will be: the head, the first day, the map and Koper's panel keep these places. */
export function TripSkeleton() {
  const [tripId] = useState(tripInPath);
  const [was] = useState(() => (tripId === null ? null : wasAt(tripId)));
  const reopened = was?.koper ?? false;
  const kept = lookFor(tripId);
  // The other views have no photo at their head.
  const look = !was || was.view === 'plan' ? kept : null;
  // A trip that was just asked for opens with Koper next to it, where there is room for both.
  const asked = kept?.tripId === null;
  const beside = reopened || asked;
  // Next to the panel, plan and map only fit side by side on a large screen.
  const pair = beside
    ? 'min-[90rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.04fr)]'
    : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.04fr)]';
  const second = beside ? 'max-[90rem]:hidden' : 'max-lg:hidden';
  return (
    <div role="status" aria-label="Loading trip" className={cx(beside && 'lg:pr-100')}>
      <div className="border-b border-ink/6">
        <div className="page flex h-13 items-center md:h-15">
          {!look && <Skeleton className="h-6 w-48" />}
        </div>
      </div>
      <div className={cx('page pt-2.5 md:pt-3.5', beside && 'max-[90rem]:lg:max-w-184')}>
        <div className={cx('grid gap-3', pair)}>
          <div
            className={cx(
              dayClass(was?.day ?? 1),
              'relative isolate h-48 overflow-hidden rounded-xl',
              look?.photo ? 'bg-ink-soft' : 'trip-hero',
              beside ? 'min-[90rem]:h-34' : 'lg:h-34',
            )}
            style={
              look?.head && matchMedia(asked ? '(width < 40rem)' : 'all').matches
                ? { height: look.head }
                : undefined
            }
          >
            {look && <LookHead look={look} />}
          </div>
          <div className={cx('h-34 rounded-xl bg-ink-soft', second)} />
        </div>
        {(asked || was?.strip) && (
          <div
            className={cx('mt-2.5 h-15.5 rounded-xl bg-paper shadow-card', asked && 'lg:hidden')}
          />
        )}
        <div className={cx('mt-2.5 grid items-start gap-3 md:mt-3', pair)}>
          <div className={cx(dayClass(was?.day ?? 1), 'tinted rounded-2xl p-2.5 sm:p-3')}>
            <div className="flex animate-breathe flex-col gap-2 px-1 pt-1 pb-3">
              <span className="h-3.5 w-12 rounded-full bg-deep/15" />
              <span className="h-5 w-48 rounded-full bg-deep/15" />
            </div>
            <div className="flex flex-col gap-1.5">
              {[0, 1, 2, 3].map((i) => (
                <PlannedSoon key={i} />
              ))}
            </div>
          </div>
          <Skeleton
            className={cx('h-[calc(100dvh-15rem)] max-h-240 min-h-100 rounded-2xl', second)}
          />
        </div>
      </div>
      {kept && !reopened && (
        <div className="fixed inset-x-0 bottom-0 flex justify-center px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
          <span className="h-13 w-full max-w-78 rounded-full bg-paper shadow-float" />
        </div>
      )}
      {beside && (
        <div
          className={cx(
            'fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-ink/8 bg-paper md:w-100',
            // A new trip opens it only where it stands beside the plan.
            !reopened && 'max-lg:hidden',
          )}
        >
          <div className="flex h-13 shrink-0 items-center gap-2 border-b border-rule pl-3 md:h-15 md:pl-4">
            <Skeleton className="size-7 rounded-lg" />
            <Skeleton className="h-5 w-16" />
          </div>
          <div className="flex-1 space-y-2.5 px-3 pt-3 md:px-4">
            <Skeleton className="ml-auto h-9 w-3/5 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
          <div className="pb-safe px-3 pt-2 md:px-4">
            <Skeleton className="mb-3 h-12 rounded-xl" />
          </div>
        </div>
      )}
    </div>
  );
}

/** The photo and the name of the trip, where the page will have them. */
function LookHead({ look }: { look: Look }) {
  return (
    <>
      {look.photo && (
        <img
          src={mediaUrl(look.photo.url)}
          alt=""
          className="absolute inset-x-0 top-0 -z-10 h-26 w-full object-cover sm:h-30 min-[90rem]:h-full"
        />
      )}
      <span
        aria-hidden
        className="absolute inset-x-0 top-0 -z-10 h-26 bg-linear-to-t from-ink/88 via-ink/58 via-62% to-ink/10 sm:h-30 min-[90rem]:h-full min-[90rem]:via-ink/55 min-[90rem]:via-50%"
      />
      <p className="display absolute top-8 left-3.5 max-w-[calc(100%-1.75rem)] truncate text-2xl leading-7 text-white text-shadow-photo sm:top-12 min-[90rem]:text-3xl min-[90rem]:leading-9">
        {look.title}
      </p>
    </>
  );
}

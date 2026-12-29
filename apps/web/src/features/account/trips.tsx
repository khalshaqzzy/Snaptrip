import type { TripSummary } from '@snaptrip/shared';
import { leaving } from '../../ui/motion.js';
import {
  ArrowSquareOutIcon,
  DotsThreeIcon,
  PlusIcon,
  ShareNetworkIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useViewTransitionState } from 'react-router';
import { data, errorSentence, persistRemoval, queryClient } from '../../lib/data/client.js';
import { mediaUrl } from '../../lib/data/media.js';
import { dateSpan, dayOfMonth, formatIdr, month, plural } from '../../lib/format.js';
import { daysBetween } from '@snaptrip/shared';
import { useTitle } from '../../lib/hooks.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { DayBlocks, TripBar } from '../../ui/day.js';
import { EmptyState, LoadFailed, Notice } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { Obj, objectFor } from '../../ui/objects.js';
import { Dialog, Menu, MenuItem, MenuRule } from '../../ui/overlay.js';
import { Tag, type Tone } from '../../ui/tag.js';
import { toast } from '../../ui/toast.js';
import { usePlacePhoto } from '../explore/queries.js';
import { today } from '../remix/setup.js';
import { RowsSkeleton, SignedInOnly } from './gate.js';
import { useTrips } from './queries.js';

export default function TripsPage() {
  useTitle('My trips');
  return (
    <div className="page pt-4 md:pt-7">
      <div className="flex items-center justify-between gap-3">
        <h1 className="display text-3xl">My trips</h1>
        <Button asChild className="-my-1">
          <Link to="/new" viewTransition>
            <PlusIcon weight="bold" />
            New trip
          </Link>
        </Button>
      </div>
      <SignedInOnly
        title="Sign in to see your trips"
        text="Every plan you make is kept here, on any device."
      >
        <Trips />
      </SignedInOnly>
    </div>
  );
}

const STATUS: Record<NonNullable<TripSummary['attention']>, { label: string; tone: Tone }> = {
  needs_approval: { label: 'Needs your approval', tone: 'warn' },
  proof_to_review: { label: 'Booking to check', tone: 'warn' },
  building: { label: 'Planning now', tone: 'signal' },
  published: { label: 'Published', tone: 'ok' },
};

function Status({ trip }: { trip: TripSummary }) {
  if (!trip.attention) return null;
  const { label, tone } = STATUS[trip.attention];
  return (
    <Tag tone={tone}>
      {trip.attention === 'building' && <Koper mood="busy" className="size-4!" />}
      {label}
    </Tag>
  );
}

function Trips() {
  const trips = useTrips();
  const [deleting, setDeleting] = useState<TripSummary | null>(null);
  if (trips.isPending) return <RowsSkeleton />;
  if (trips.isError) {
    return (
      <div className="mt-4">
        <LoadFailed
          what="Your trips"
          message={errorSentence(trips.error)}
          onRetry={() => void trips.refetch()}
        />
      </div>
    );
  }
  if (!trips.data.length) {
    return (
      <EmptyState
        art={<Koper className="size-16" />}
        title="No trips yet"
        action={
          <>
            <Button asChild>
              <Link to="/new" viewTransition>
                Plan a trip
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link to="/explore" viewTransition>
                Explore trips
              </Link>
            </Button>
          </>
        }
      >
        Say where and when, or start from a trip someone else planned.
      </EmptyState>
    );
  }
  const now = today();
  const next = trips.data
    .filter((t) => t.endDate !== null && t.endDate >= now)
    .sort((a, b) => (a.startDate! < b.startDate! ? -1 : 1))[0];
  const rest = trips.data.filter((t) => t !== next);
  return (
    <>
      {next && <NextTrip trip={next} now={now} onDelete={setDeleting} />}
      {rest.length > 0 && (
        <section aria-label={next ? 'Other trips' : 'All trips'} className="mt-6">
          {next && <h2 className="display mb-2 text-lg">Other trips</h2>}
          <ul className="divide-y divide-rule rounded-2xl bg-paper shadow-card">
            {rest.map((trip) => (
              <TripRow key={trip.id} trip={trip} onDelete={setDeleting} />
            ))}
          </ul>
        </section>
      )}
      <DeleteTrip trip={deleting} onClose={() => setDeleting(null)} />
    </>
  );
}

function countdown(trip: TripSummary, now: string): { big: string; small: string } {
  const days = daysBetween(now, trip.startDate!);
  if (days > 0) return { big: String(days), small: days === 1 ? 'day to go' : 'days to go' };
  return {
    big: `Day ${1 - days}`,
    small: `of ${daysBetween(trip.startDate!, trip.endDate!) + 1}`,
  };
}

function NextTrip({
  trip,
  now,
  onDelete,
}: {
  trip: TripSummary;
  now: string;
  onDelete: (trip: TripSummary) => void;
}) {
  const { big, small } = countdown(trip, now);
  const to = `/trip/${trip.id}`;
  const opening = useViewTransitionState(to);
  const photo = usePlacePhoto(trip.destinations[0]);
  // The room for it is kept while it loads.
  const pictured = photo !== null;
  const first = trip.stopsPerDay.findIndex((count) => count > 0) + 1;
  return (
    <article className="relative mt-4 flex gap-1.5 max-sm:flex-col rounded-2xl bg-paper p-1.5 shadow-card transition-[box-shadow,scale] duration-150 ease-settle hover:shadow-raised has-[h2_a:active]:scale-[0.99] has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ink">
      <div
        className={cx(
          'relative isolate flex shrink-0 overflow-hidden rounded-[1.125rem] p-3 text-white max-sm:h-24 max-sm:items-end max-sm:gap-1.5 sm:w-32 sm:flex-col sm:justify-end',
          pictured
            ? photo
              ? 'bg-ink'
              : 'animate-breathe bg-ink-soft'
            : 'day-1 trip-hero ring-1 ring-white/12 ring-inset',
        )}
      >
        {photo && (
          <div
            style={opening ? { viewTransitionName: 'cover' } : undefined}
            data-cover={opening ? 'row' : undefined}
            className="absolute inset-0 -z-10 bg-ink"
          >
            <img src={mediaUrl(photo.url)} alt="" className="size-full animate-fade object-cover" />
            <span
              aria-hidden
              className="absolute inset-0 bg-linear-to-t from-ink/88 via-ink/48 via-45% to-ink/0 to-85%"
            />
          </div>
        )}
        <div
          style={opening ? leaving('words-row') : undefined}
          className="max-sm:flex max-sm:items-end max-sm:gap-1.5"
        >
          <p
            className={cx(
              'display',
              big.length > 3 ? 'text-3xl' : 'text-3xl sm:text-5xl sm:leading-11',
            )}
          >
            {big}
          </p>
          <p className="text-sm text-white/90 max-sm:pb-1">{small}</p>
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-2 sm:px-4 sm:py-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="display text-xl sm:text-2xl">
              <Link
                to={to}
                viewTransition
                className="after:absolute after:inset-0 focus-visible:outline-none"
              >
                {trip.title}
              </Link>
            </h2>
            <p className="mt-0.5 text-slate">
              {dateSpan(trip.startDate!, trip.endDate!)}
              {!pictured && (
                <span className="font-medium text-ink sm:hidden">
                  , {big} {small}
                </span>
              )}
            </p>
          </div>
          <span className="flex h-8 items-center gap-2">
            <span className="max-sm:hidden">
              <Status trip={trip} />
            </span>
            <TripMenu trip={trip} onDelete={onDelete} />
          </span>
        </div>
        <DayBlocks stops={trip.stopsPerDay} className="mt-3 max-w-xl" />
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3 text-sm">
          <p>
            <Cost trip={trip} big />
          </p>
          <span className="sm:hidden">
            <Status trip={trip} />
          </span>
        </div>
      </div>
      {trip.opening.length > 0 && (
        <div
          className={cx(
            dayClass(first),
            'tinted flex w-76 shrink-0 flex-col rounded-[1.125rem] p-1.5 text-deep max-lg:hidden',
          )}
        >
          <p className="px-1.5 pt-0.5 pb-1.5 text-sm font-semibold">Day {first}</p>
          <ol className="flex flex-1 flex-col gap-1 text-ink">
            {trip.opening.map((label, i) => (
              <li
                key={i}
                className="flex min-h-8.5 items-center gap-2 rounded-md bg-paper px-1.5 text-sm font-medium"
              >
                <Obj name={objectFor(label)} className="size-6 shrink-0" />
                <span className="truncate">{label}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </article>
  );
}

/** The whole cost with the group it is for, so it is never read as a price per person. */
function Cost({ trip, big = false }: { trip: TripSummary; big?: boolean }) {
  if (!trip.projectedIdr) return <span className="text-slate">No costs yet</span>;
  return (
    <>
      <span className="text-slate">Est. </span>
      <span className={cx('font-semibold', big && 'text-base')}>
        {formatIdr(trip.projectedIdr)}
      </span>{' '}
      <span className="text-slate">for {trip.travelers}</span>
    </>
  );
}

/** Numbered blocks while they stay readable, then only the shape of the trip. */
function Days({ stops }: { stops: number[] }) {
  return stops.length > 7 ? <TripBar stops={stops} /> : <DayBlocks stops={stops} />;
}

function TripRow({ trip, onDelete }: { trip: TripSummary; onDelete: (trip: TripSummary) => void }) {
  const stops = trip.stopsPerDay.reduce((a, b) => a + b, 0);
  const photo = usePlacePhoto(trip.destinations[0]);
  const to = `/trip/${trip.id}`;
  const opening = useViewTransitionState(to);
  return (
    <li className="group relative flex items-center gap-3 p-2.5 transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-mist has-[a:active]:bg-well/70 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-ink sm:pr-3">
      <span
        aria-hidden
        style={opening ? { viewTransitionName: 'cover' } : undefined}
        data-cover={opening ? 'row' : undefined}
        className={cx(
          'grid size-12 shrink-0 content-center overflow-hidden rounded-lg bg-well text-center',
          photo === undefined && 'animate-breathe',
        )}
      >
        {photo ? (
          <img
            src={mediaUrl(photo.url)}
            alt=""
            className="size-12 animate-fade object-cover transition-transform duration-180 ease-settle group-hover:scale-[1.04]"
          />
        ) : photo === undefined ? null : trip.startDate ? (
          <>
            <span className="text-2xs font-medium">{month(trip.startDate)}</span>
            <span className="text-lg leading-4.5 font-semibold">{dayOfMonth(trip.startDate)}</span>
          </>
        ) : (
          <span className="px-2 text-2xs leading-3 font-medium">No dates</span>
        )}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="truncate font-semibold">
          <Link
            to={to}
            viewTransition
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {trip.title}
          </Link>
        </h3>
        <p className="truncate text-sm text-slate">
          {trip.startDate && trip.endDate
            ? dateSpan(trip.startDate, trip.endDate)
            : trip.destinations.join(', ') || 'No destination yet'}
        </p>
        {stops === 0 && <p className="text-sm text-slate sm:hidden">No stops yet</p>}
        {stops > 0 && (
          <p className="mt-1 flex items-center gap-2.5 text-sm sm:hidden">
            <TripBar stops={trip.stopsPerDay} className="w-10 shrink-0 min-[380px]:w-14" />
            <span className="min-w-0 truncate">
              <Cost trip={trip} />
            </span>
          </p>
        )}
        <span className="mt-1 block empty:hidden sm:hidden">
          <Status trip={trip} />
        </span>
      </div>
      <span className="max-sm:hidden">
        <Status trip={trip} />
      </span>
      <div className="w-40 max-md:hidden">
        {stops > 0 ? (
          <Days stops={trip.stopsPerDay} />
        ) : (
          <span className="text-sm text-slate">No stops yet</span>
        )}
      </div>
      <p className="w-40 text-right text-sm whitespace-nowrap max-sm:hidden">
        <Cost trip={trip} />
      </p>
      <TripMenu trip={trip} onDelete={onDelete} />
    </li>
  );
}

function TripMenu({
  trip,
  onDelete,
}: {
  trip: TripSummary;
  onDelete: (trip: TripSummary) => void;
}) {
  const navigate = useNavigate();
  return (
    <div className="relative z-10">
      <Menu
        trigger={
          <IconButton size="sm" label={`More for ${trip.title}`}>
            <DotsThreeIcon weight="bold" />
          </IconButton>
        }
      >
        {trip.publishedSlug ? (
          <>
            <MenuItem
              icon={<ArrowSquareOutIcon />}
              onSelect={() => void navigate(`/t/${trip.publishedSlug}`, { viewTransition: true })}
            >
              View public page
            </MenuItem>
            <MenuItem
              icon={<ShareNetworkIcon />}
              onSelect={() => void navigate(`/trip/${trip.id}/publish`, { viewTransition: true })}
            >
              Manage public page
            </MenuItem>
          </>
        ) : (
          <MenuItem
            icon={<ShareNetworkIcon />}
            disabled={trip.stopsPerDay.every((count) => count === 0)}
            onSelect={() => void navigate(`/trip/${trip.id}/publish`, { viewTransition: true })}
          >
            {trip.stopsPerDay.some((count) => count > 0) ? 'Publish' : 'Add a stop to publish'}
          </MenuItem>
        )}
        <MenuRule />
        <MenuItem danger icon={<TrashIcon />} onSelect={() => onDelete(trip)}>
          Delete trip
        </MenuItem>
      </Menu>
    </div>
  );
}

function DeleteTrip({ trip, onClose }: { trip: TripSummary | null; onClose: () => void }) {
  const remove = useMutation({
    mutationFn: (tripId: string) =>
      persistRemoval(() => data().trips.delete({ tripId }), 'NOT_FOUND'),
    onSuccess: (_, tripId) => {
      queryClient.setQueryData<TripSummary[]>(['trips'], (old) =>
        old?.filter((t) => t.id !== tripId),
      );
      queryClient.removeQueries({ queryKey: ['trip', tripId] });
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      onClose();
      toast('Trip deleted');
    },
  });
  const [last, setLast] = useState(trip);
  if (trip && trip !== last) setLast(trip);
  const shown = trip ?? last;
  return (
    <Dialog
      open={trip !== null}
      onOpenChange={(open) => {
        // On its way it cannot be called back, so leaving would promise too much.
        if (open || remove.isPending) return;
        onClose();
        remove.reset();
      }}
      size="sm"
      title={`Delete “${shown?.title ?? ''}”?`}
      description="This cannot be undone."
      footer={
        <>
          <Button variant="quiet" disabled={remove.isPending} onClick={onClose}>
            Keep trip
          </Button>
          <Button
            variant="danger"
            busy={remove.isPending}
            onClick={() => shown && remove.mutate(shown.id)}
          >
            Delete trip
          </Button>
        </>
      }
    >
      <ul className="flex list-disc flex-col gap-1 pl-4.5">
        <li>The plan and its budget are removed.</li>
        {shown !== null && shown.proofCount > 0 && (
          <li>{plural(shown.proofCount, 'booking file')} you uploaded will be deleted.</li>
        )}
        {shown?.publishedSlug && <li>Its public page goes offline and the link stops working.</li>}
      </ul>
      {remove.isError && (
        <Notice tone="stop" role="alert" className="mt-3">
          {errorSentence(remove.error)}
        </Notice>
      )}
    </Dialog>
  );
}

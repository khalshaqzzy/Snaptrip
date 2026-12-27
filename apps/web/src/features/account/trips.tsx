import type { TripSummary } from '@snaptrip/shared';
import {
  ArrowSquareOutIcon,
  DotsThreeIcon,
  PlusIcon,
  ShareNetworkIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { data, errorText, queryClient } from '../../lib/data/client.js';
import { dateSpan, dayOfMonth, formatIdr, month, plural } from '../../lib/format.js';
import { daysBetween } from '@snaptrip/shared';
import { useTitle } from '../../lib/hooks.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx, dayClass } from '../../ui/cx.js';
import { DayBlocks } from '../../ui/day.js';
import { EmptyState, LoadFailed, Notice } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { Dialog, Menu, MenuItem, MenuRule } from '../../ui/overlay.js';
import { Tag, type Tone } from '../../ui/tag.js';
import { toast } from '../../ui/toast.js';
import { today } from '../remix/setup.js';
import { RowsSkeleton, SignedInOnly } from './gate.js';
import { useTrips } from './queries.js';

export default function TripsPage() {
  useTitle('My trips');
  return (
    <div className="page pt-4 md:pt-7">
      <div className="flex items-center justify-between gap-3">
        <h1 className="display text-3xl">My trips</h1>
        <Button asChild>
          <Link to="/">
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
          message={errorText(trips.error)}
          onRetry={() => void trips.refetch()}
        />
      </div>
    );
  }
  if (!trips.data.length) {
    return (
      <EmptyState
        art={<Koper mood="asking" className="size-16" />}
        title="No trips yet"
        action={
          <>
            <Button asChild>
              <Link to="/">Plan a trip</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link to="/explore">Explore trips</Link>
            </Button>
          </>
        }
      >
        Describe one in a sentence, or start from a trip someone else planned.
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
            {rest.map((trip, i) => (
              <TripRow key={trip.id} trip={trip} index={i} onDelete={setDeleting} />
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
  return (
    <article className="relative mt-4 flex gap-1.5 rounded-2xl bg-paper p-1.5 shadow-card transition-shadow hover:shadow-raised has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ink">
      <div className="day-1 tinted flex w-24 shrink-0 flex-col justify-center rounded-[1.125rem] p-3 text-center text-deep sm:w-36">
        <p className={cx('display', big.length > 3 ? 'text-2xl' : 'text-4xl sm:text-5xl')}>{big}</p>
        <p className="text-sm font-medium">{small}</p>
      </div>
      <div className="min-w-0 flex-1 px-2 py-2 sm:px-4 sm:py-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="display text-xl sm:text-2xl">
              <Link
                to={`/trip/${trip.id}`}
                className="after:absolute after:inset-0 focus-visible:outline-none"
              >
                {trip.title}
              </Link>
            </h2>
            <p className="mt-0.5 text-slate">{dateSpan(trip.startDate!, trip.endDate!)}</p>
          </div>
          <span className="max-sm:hidden">
            <Status trip={trip} />
          </span>
          <TripMenu trip={trip} onDelete={onDelete} />
        </div>
        <DayBlocks stops={trip.stopsPerDay} className="mt-3 max-w-xl" />
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
          <p>
            <span className="text-base font-semibold">{formatIdr(trip.projectedIdr)}</span>{' '}
            <span className="text-slate">for everyone</span>
          </p>
          <span className="sm:hidden">
            <Status trip={trip} />
          </span>
        </div>
      </div>
    </article>
  );
}

function TripRow({
  trip,
  index,
  onDelete,
}: {
  trip: TripSummary;
  index: number;
  onDelete: (trip: TripSummary) => void;
}) {
  const stops = trip.stopsPerDay.reduce((a, b) => a + b, 0);
  return (
    <li className="relative flex items-center gap-3 p-2.5 transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-mist has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2 has-[a:focus-visible]:outline-ink sm:pr-3">
      <span
        aria-hidden
        className={cx(
          dayClass(index + 2),
          'tinted grid size-12 shrink-0 content-center rounded-lg text-center text-deep',
        )}
      >
        {trip.startDate ? (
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
            to={`/trip/${trip.id}`}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {trip.title}
          </Link>
        </h3>
        <p className="truncate text-sm text-slate">
          {trip.startDate && trip.endDate
            ? dateSpan(trip.startDate, trip.endDate)
            : trip.destinations.join(', ') || 'No destination yet'}
          {trip.projectedIdr > 0 && (
            <span className="sm:hidden">, {formatIdr(trip.projectedIdr)}</span>
          )}
        </p>
        <span className="mt-1 block empty:hidden sm:hidden">
          <Status trip={trip} />
        </span>
      </div>
      <span className="max-sm:hidden">
        <Status trip={trip} />
      </span>
      <div className="w-40 max-md:hidden">
        {stops > 0 ? (
          <DayBlocks stops={trip.stopsPerDay} />
        ) : (
          <span className="text-sm text-slate">No stops yet</span>
        )}
      </div>
      <p className="w-28 text-right text-sm font-semibold max-sm:hidden">
        {trip.projectedIdr > 0 ? formatIdr(trip.projectedIdr) : ''}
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
          <MenuItem
            icon={<ArrowSquareOutIcon />}
            onSelect={() => void navigate(`/t/${trip.publishedSlug}`)}
          >
            View public page
          </MenuItem>
        ) : (
          <MenuItem
            icon={<ShareNetworkIcon />}
            onSelect={() => void navigate(`/trip/${trip.id}/publish`)}
          >
            Publish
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
    mutationFn: (tripId: string) => data().trips.delete({ tripId }),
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
        if (open) return;
        onClose();
        remove.reset();
      }}
      size="sm"
      title={`Delete “${shown?.title ?? ''}”?`}
      description="This cannot be undone."
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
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
          {errorText(remove.error)}
        </Notice>
      )}
    </Dialog>
  );
}

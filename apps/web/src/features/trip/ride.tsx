import {
  allLegIds,
  deriveLegs,
  previewOps,
  rippleDay,
  type Diagnostic,
  type LiveLeg,
  type TravelMode,
  type TripOp,
  peopleOn,
} from '@snaptrip/shared';
import {
  ArrowSquareOutIcon,
  CaretRightIcon,
  CheckCircleIcon,
  WarningIcon,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { data } from '../../lib/data/client.js';
import { distance, minutes, plural } from '../../lib/format.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { Checkbox, CountField, Field, Input } from '../../ui/fields.js';
import { Skeleton } from '../../ui/feedback.js';
import { Obj } from '../../ui/objects.js';
import { Dialog } from '../../ui/overlay.js';
import { closeDialog, openDialog, useTrip } from './context.js';
import { FindingIcon, FixButton } from './findings.js';
import { PriceButton } from './price.js';
import { MODES, MODE_LIST } from '../../lib/modes.js';
import { mapsLink, placeName, rideCost, rideOf, type Ride } from './rides.js';

/** The ride between two stops. Opens the choice of transport. */
export function RideLine({
  ride,
  finding,
  told = false,
}: {
  ride: Ride;
  finding?: Diagnostic | undefined;
  /** Another ride of the day has said already why there is no time. */
  told?: boolean;
}) {
  const { doc } = useTrip();
  const { leg, mode, route, updating, problem, leaveAt, arrivesAt, lateAt } = ride;
  const people = peopleOn(doc, leg.dayId);
  const isPart = ride.minutes === 0 && mode !== 'CUSTOM';
  // The range is in the choice of transport. A line only needs the size of it.
  const cost = rideCost(doc, mode, route, people, true);
  const time =
    ride.minutes === null
      ? updating
        ? 'Finding the route'
        : mode === 'CUSTOM'
          ? 'Add how long it takes'
          : 'Travel time not known'
      : isPart
        ? (route?.message ?? 'Same place')
        : minutes(ride.minutes);
  const by = !ride.minutes ? null : MODES[mode].by;
  const home = leg.kind === 'to_stay';
  const lead = leg.kind === 'from_stay' ? 'From your stay' : home ? 'Back to your stay' : null;
  return (
    <div className="flex gap-2.5 pl-1.5 text-xs font-medium text-deep">
      <span className="relative flex w-10 shrink-0 justify-center">
        <span aria-hidden className="absolute inset-y-0 w-0.5 bg-deep/20" />
        <span className="relative mt-1.5 grid size-6 place-items-center rounded-full bg-paper">
          <Obj name={MODES[mode].object} className="size-4.5" />
        </span>
      </span>
      <div className="min-w-0 flex-1 py-1">
        <button
          type="button"
          onClick={() => openDialog({ kind: 'ride', legId: leg.id })}
          className="group/ride hit relative -mx-1.5 flex min-h-7 w-[calc(100%+0.75rem)] items-center pr-5.5 gap-x-2 rounded-sm px-1.5 text-left transition-colors hover:bg-white/65"
        >
          <span
            className={cx(
              'font-semibold',
              // A name of the traveler's own can be long.
              !isPart && 'whitespace-nowrap',
              // A route that is known within a moment is not announced first.
              updating && (ride.minutes === null ? 'animate-late' : 'animate-breathe'),
            )}
          >
            {time}
            {by && (
              <span
                className={cx(
                  home && 'max-sm:hidden',
                  // The picture says it too, and the fare needs the room.
                  cost && (leaveAt ?? arrivesAt) && 'max-[26rem]:sr-only',
                )}
              >
                {' '}
                {by}
              </span>
            )}
            {home && <span className="sm:hidden">{by ? ' ' : ', '}back to your stay</span>}
          </span>
          {leaveAt && !home && <span className="whitespace-nowrap">Leave by {leaveAt}</span>}
          {arrivesAt && <span className="whitespace-nowrap">There about {arrivesAt}</span>}
          {lateAt && <span className="whitespace-nowrap">Arrives {lateAt}</span>}
          {lead && <span className="truncate opacity-85 max-sm:hidden">{lead}</span>}
          {cost && (
            <span className="ml-auto pl-1 whitespace-nowrap opacity-85 max-[24rem]:hidden">
              {cost}
            </span>
          )}
          <CaretRightIcon
            weight="bold"
            aria-hidden
            className="absolute right-1.5 size-3 opacity-70 transition-transform duration-150 ease-settle group-hover/ride:translate-x-0.5"
          />
          <span className="sr-only">
            , from {placeName(leg.from)} to {placeName(leg.to)}. Change transport
          </span>
        </button>
        {problem && !told && ride.minutes === null && (
          <p className="pr-2 pb-0.5 font-normal">{problem}</p>
        )}
        {finding && (
          <div
            className={cx(
              'mt-0.5 mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md py-1.5 pr-1.5 pl-2 text-ink',
              finding.severity === 'error' ? 'bg-stop-wash' : 'bg-warn-wash',
            )}
          >
            <FindingIcon finding={finding} />
            <span className="min-w-40 flex-1">{finding.onStop}</span>
            <FixButton finding={finding} />
          </div>
        )}
      </div>
    </div>
  );
}

function Steps({ route }: { route: LiveLeg }) {
  if (!route.steps.length) return null;
  const rides = route.steps.filter((s) => s.kind === 'ride').length;
  return (
    <div className="rounded-lg bg-mist p-3">
      <p className="text-sm font-semibold">
        {rides > 1 ? plural(rides - 1, 'change') : 'No changes'}
      </p>
      <ol className="mt-2 flex flex-col gap-2 text-sm">
        {route.steps.map((step, i) => (
          <li key={i} className="flex gap-2.5">
            <Obj name={step.kind === 'walk' ? 'shoe' : 'train'} className="size-5 shrink-0" />
            {step.kind === 'walk' ? (
              <span>Walk {minutes(step.durationMin)}</span>
            ) : (
              <span className="min-w-0">
                <span className="font-semibold">
                  {step.line}
                  {step.headsign && `, towards ${step.headsign}`}
                </span>
                <span className="block text-slate">
                  {step.fromStop} to {step.toStop}, {plural(step.stopCount ?? 0, 'stop')},{' '}
                  {minutes(step.durationMin)}
                </span>
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function RideDialog({ legId }: { legId: string | null }) {
  const { doc } = useTrip();
  // Keeps the last ride in place while the dialog closes.
  const [last, setLast] = useState(legId);
  if (legId && legId !== last) setLast(legId);
  const leg = doc.days.flatMap((d) => deriveLegs(doc, d)).find((l) => l.id === (legId ?? last));
  return (
    <Dialog
      open={legId !== null && leg !== undefined}
      onOpenChange={(open) => !open && closeDialog()}
      title="Change transport"
      description={leg ? `${placeName(leg.from)} to ${placeName(leg.to)}` : undefined}
    >
      {leg && allLegIds(doc).has(leg.id) && <RideForm key={leg.id} legId={leg.id} />}
    </Dialog>
  );
}

function RideForm({ legId }: { legId: string }) {
  const trip = useTrip();
  const { doc, live, checking, edit } = trip;
  const leg = doc.days.flatMap((d) => deriveLegs(doc, d)).find((l) => l.id === legId)!;
  const people = peopleOn(doc, leg.dayId);
  const ride = rideOf(doc, live, leg, checking);
  const [mode, setMode] = useState<TravelMode>(ride.mode);
  const [buffer, setBuffer] = useState(leg.override?.bufferMin ?? 0);
  const [custom, setCustom] = useState(String(leg.override?.customDurationMin ?? ''));
  const [notes, setNotes] = useState(leg.override?.notes ?? '');
  const [restOfDay, setRestOfDay] = useState(false);

  const same = mode === ride.mode;
  const fetched = useQuery({
    queryKey: ['route', trip.id, leg.id, mode],
    queryFn: () =>
      data().travel.routeLeg({
        tripId: trip.id,
        fromItemId: leg.from.id,
        toItemId: leg.to.id,
        mode: mode as Exclude<TravelMode, 'CUSTOM'>,
      }),
    enabled: !same && mode !== 'CUSTOM',
    staleTime: 5 * 60_000,
    gcTime: 60_000,
  });
  const route = same ? ride.route : mode === 'CUSTOM' ? undefined : fetched.data;
  const customMin = /^\d{1,4}$/.test(custom) && Number(custom) > 0 ? Number(custom) : null;
  const time = mode === 'CUSTOM' ? customMin : (route?.durationMin ?? null);
  const waiting = !same && mode !== 'CUSTOM' && fetched.isPending;

  const day = doc.days.find((d) => d.id === leg.dayId)!;
  const dayLegs = deriveLegs(doc, day);
  const later = dayLegs.slice(dayLegs.findIndex((l) => l.id === leg.id) + 1);
  const setLeg = (l: typeof leg): TripOp => ({
    type: 'set_mode',
    target: {
      scope: 'leg',
      fromItemId: l.from.id,
      toItemId: l.to.id,
      mode,
      ...(l === leg && {
        bufferMin: buffer,
        ...(mode === 'CUSTOM' && customMin !== null && { customDurationMin: customMin, notes }),
      }),
    },
  });
  const ops: TripOp[] = [setLeg(leg), ...(restOfDay && mode !== 'CUSTOM' ? later.map(setLeg) : [])];
  const ready = time !== null || (mode !== 'CUSTOM' && !waiting);
  const changed =
    !same ||
    buffer !== (leg.override?.bufferMin ?? 0) ||
    restOfDay ||
    (mode === 'CUSTOM' &&
      (customMin !== leg.override?.customDurationMin || notes !== leg.override.notes));

  // The same engine that saves the change works out what it does to the day.
  const after = route ? { ...live, legs: { ...live.legs, [leg.id]: route } } : live;
  const base = { actor: 'user' as const, baseVersion: doc.version, now: live.now };
  const plain = ready && changed ? previewOps(doc, ops, base, live, after) : null;
  const ripple = plain?.status === 'ok' ? rippleDay(plain.doc, after, day.id) : null;
  const shifts = ripple?.ops ?? [];
  const full = shifts.length ? previewOps(doc, [...ops, ...shifts], base, live, after) : plain;
  const effect = full?.status === 'ok' ? full.receipt.live : null;
  const problems = effect?.introduced.filter((d) => d.severity !== 'info') ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div
        role="radiogroup"
        aria-label="Transport"
        className="grid grid-cols-2 gap-1.5 sm:grid-cols-3"
      >
        {MODE_LIST.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => setMode(value)}
            className={cx(
              'flex min-h-11 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-semibold transition-shadow',
              mode === value ? 'ring-2 ring-ink ring-inset' : 'shadow-card hover:bg-mist',
            )}
          >
            <Obj name={MODES[value].object} className="size-7 shrink-0" />
            <span className="leading-4">{MODES[value].label}</span>
          </button>
        ))}
      </div>

      {mode === 'CUSTOM' ? (
        <div className="grid grid-cols-[7rem_1fr] gap-3">
          <Field label="Minutes">
            {(props) => (
              <Input
                {...props}
                inputMode="numeric"
                value={custom}
                onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 4))}
              />
            )}
          </Field>
          <Field label="What is it?" optional>
            {(props) => (
              <Input
                {...props}
                placeholder="Ferry, private driver"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            )}
          </Field>
        </div>
      ) : waiting ? (
        <Skeleton className="h-12" />
      ) : fetched.isError && !same ? (
        <p className="text-stop">The route could not be loaded. Choose it again to retry.</p>
      ) : route?.status === 'ok' ? (
        <div>
          <p className="flex flex-wrap items-baseline gap-x-2.5">
            <span className="display text-2xl">{minutes(route.durationMin ?? 0)}</span>
            {route.distanceM !== null && <span>{distance(route.distanceM)}</span>}
            {rideCost(doc, mode, route, people) && (
              <span className="text-slate">
                about {rideCost(doc, mode, route, people)}
                {route.fare ? '' : ' for everyone, not in your budget'}
              </span>
            )}
          </p>
          <p className="mt-1 text-xs text-slate">
            Route from <span translate="no">Google Maps</span>.
            {route.betaNotice &&
              ' Walking, cycling and two-wheeler routes are in beta and may miss clear paths or lanes.'}
          </p>
        </div>
      ) : (
        <p className="rounded-lg bg-mist p-3">
          {route?.message ?? 'No route found for this ride.'} Choose “{MODES.CUSTOM.label}” to enter
          your own time.
        </p>
      )}
      {route && <Steps route={route} />}

      <CountField
        row
        label="Extra minutes"
        hint="Parking, queues, a slow start"
        value={buffer}
        min={0}
        max={120}
        step={5}
        onChange={setBuffer}
      />
      {mode === 'CUSTOM' && leg.override && (
        <div className="flex items-center justify-between">
          <span className="font-semibold">Price</span>
          <PriceButton
            target={{
              kind: 'leg',
              leg: { fromItemId: leg.from.id, toItemId: leg.to.id },
              title: notes || `Ride to ${placeName(leg.to)}`,
            }}
            booking={leg.override.bookingId ? (doc.bookings[leg.override.bookingId] ?? null) : null}
          />
        </div>
      )}

      {effect && ready && (
        <div aria-live="polite" className="rounded-lg bg-mist p-3 text-sm">
          <p className="flex items-center gap-1.5 font-semibold">
            {problems.length ? (
              <WarningIcon weight="fill" className="size-4 text-warn" aria-hidden />
            ) : (
              <CheckCircleIcon weight="fill" className="size-4 text-ok" aria-hidden />
            )}
            {problems.length
              ? 'The day needs another change after this'
              : effect.travelDeltaMin
                ? `${minutes(Math.abs(effect.travelDeltaMin))} ${effect.travelDeltaMin > 0 ? 'more' : 'less'} on the road, and the day still fits`
                : 'The day still fits'}
          </p>
          <ul className="mt-1 flex flex-col gap-0.5 text-slate">
            {shifts.map(
              (op) =>
                op.type === 'update_item' && (
                  <li key={op.itemId}>
                    {doc.items[op.itemId]?.label} moves to {op.patch.startTime}
                  </li>
                ),
            )}
            {problems.map((d) => (
              <li key={d.id}>{d.message}</li>
            ))}
          </ul>
        </div>
      )}
      {mode !== 'CUSTOM' && later.length > 0 && (
        <Checkbox
          label={`Use it for the ${later.length === 1 ? 'last ride' : `${later.length} rides`} after this too`}
          checked={restOfDay}
          onChange={setRestOfDay}
        />
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <a
          href={mapsLink(doc, leg, mode)}
          target="_blank"
          rel="noreferrer"
          className="hit mr-auto inline-flex items-center gap-1 text-sm font-semibold text-signal hover:underline"
        >
          Open in Google Maps
          <ArrowSquareOutIcon aria-hidden />
        </a>
        {leg.override && (
          <Button
            variant="quiet"
            onClick={() => {
              edit(
                [
                  {
                    type: 'set_mode',
                    target: {
                      scope: 'leg',
                      fromItemId: leg.from.id,
                      toItemId: leg.to.id,
                      mode: null,
                    },
                  },
                ],
                `Ride to ${placeName(leg.to)}`,
              );
              closeDialog();
            }}
          >
            Use the suggestion
          </Button>
        )}
        <Button
          disabled={!changed || !ready}
          onClick={() => {
            if (edit([...ops, ...shifts], `Ride to ${placeName(leg.to)}`)) closeDialog();
          }}
        >
          Save ride
        </Button>
      </div>
    </div>
  );
}

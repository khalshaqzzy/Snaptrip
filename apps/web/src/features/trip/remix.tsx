import {
  itemsInDay,
  type Booking,
  type CostSummary,
  type EndpointOutput,
  type EndpointRegistry,
  type Item,
} from '@snaptrip/shared';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { data, errorText, newId, persist, queryClient } from '../../lib/data/client.js';
import { formatIdr, plural, signedIdr } from '../../lib/format.js';
import { Button } from '../../ui/button.js';
import { LoadFailed, Skeleton } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { cx } from '../../ui/cx.js';
import { CATEGORIES } from '../../ui/money.js';
import { Obj, ObjTile, objectFor } from '../../ui/objects.js';
import { Dialog } from '../../ui/overlay.js';
import { toast } from '../../ui/toast.js';
import { askKoper } from './ask.js';
import { closeDialog, setDesk, showItem, useDesk, useTrip } from './context.js';
import { DayDot } from './daydot.js';
import { acceptTrip, rememberEdit, savedVersion } from './edits.js';

type Entry = EndpointOutput<(typeof EndpointRegistry)['remix']['diff']>['entries'][number];
const diffKey = (tripId: string) => ['remix-diff', tripId];

function useDiff(tripId: string, working = false) {
  return useQuery({
    queryKey: diffKey(tripId),
    queryFn: () => data().remix.diff({ tripId }),
    // The list fills while Koper goes through the stops.
    refetchInterval: working ? 1500 : false,
    refetchOnMount: 'always',
  });
}
/** Whether this trip was copied from a public one. */
export const useIsCopy = (tripId: string) => (useDiff(tripId).data?.entries.length ?? 0) > 0;

const GROUPS: { state: Entry['state']; title: (n: number) => string; text: string }[] = [
  {
    state: 'needs_attention',
    title: (n) => `${plural(n, 'stop')} to look at`,
    text: 'These did not fit your dates or could not be checked.',
  },
  {
    state: 'adapted',
    title: (n) => `${n} changed for you`,
    text: 'Take back any change you do not like.',
  },
  { state: 'kept', title: (n) => `${n} kept as they were`, text: '' },
];

/** What became of every stop of the trip this one was copied from. */
export function RemixDialog({ working }: { working: boolean }) {
  const open = useDesk((s) => s.dialog?.kind === 'remix');
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && closeDialog()}
      size="lg"
      title="What changed from the original"
      description="Your copy, stop by stop. Prices are estimates for your dates."
    >
      {open && <Diff working={working} />}
    </Dialog>
  );
}

function Diff({ working }: { working: boolean }) {
  const { id, doc } = useTrip();
  const diff = useDiff(id, working);
  if (diff.isPending) {
    return (
      <div role="status" aria-label="Loading changes" className="flex flex-col gap-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-13 rounded-lg" />
        ))}
      </div>
    );
  }
  if (diff.isError) {
    return <LoadFailed what="The changes" onRetry={() => void diff.refetch()} />;
  }
  const entries = diff.data.entries;
  const open = entries.filter((e) => e.progress === 'carried_over').length;
  return (
    <div className="flex flex-col gap-5">
      {working && open > 0 && (
        <p role="status" className="flex items-center gap-2.5 rounded-lg bg-mist px-3 py-2">
          <Koper mood="busy" className="size-7" />
          {open === entries.length
            ? 'Koper is going through the stops'
            : `Koper has ${plural(open, 'stop')} left to check`}
        </p>
      )}
      {diff.data.original?.costs && (
        <CostThen
          costs={diff.data.original.costs}
          parked={working ? 0 : entries.filter((e) => !doc.items[e.itemId]?.dayId).length}
        />
      )}
      {GROUPS.map(({ state, title, text }) => {
        // While Koper works, a stop that was not reached yet is not a problem.
        const own = entries.filter(
          (e) => e.state === state && !(working && e.progress === 'carried_over'),
        );
        if (!own.length) return null;
        return (
          <section key={state}>
            <h3 className="font-semibold">{title(own.length)}</h3>
            {text && <p className="text-sm text-slate">{text}</p>}
            <ul className="mt-2 divide-y divide-rule rounded-lg ring-1 ring-rule ring-inset">
              {own.map((entry) => (
                <EntryRow key={entry.itemId} entry={entry} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** The two totals, and where the difference comes from. */
function CostThen({
  costs,
  parked,
}: {
  costs: CostSummary;
  /** Stops of the original that are in Ideas or gone. */
  parked: number;
}) {
  const { ledger } = useTrip();
  const mine = ledger.projectedIdr;
  if (!mine) return null;
  // What waits in Ideas is not in the total, and so not in its parts.
  const totals = ledger.byCategory;
  // Rides are paid on the way and not in a plan's total, so they come off the original as well.
  const rides = totals.transport ? 0 : (costs.byCategory.transport ?? 0) * ledger.travelers;
  const then = costs.perPersonIdr * ledger.travelers - rides;
  const parts = (Object.keys(CATEGORIES) as Booking['category'][])
    .map((key) => ({
      key,
      delta: (totals[key] ?? 0) - (costs.byCategory[key] ?? 0) * ledger.travelers,
      added: !costs.byCategory[key],
      missing: !totals[key],
    }))
    .filter((p) => Math.abs(p.delta) >= 50_000 && !(rides && p.key === 'transport'))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 5);
  // The lines add up to the difference between the totals.
  const rest = mine - then - parts.reduce((sum, p) => sum + p.delta, 0);
  return (
    <section aria-label="Cost compared" className="rounded-lg bg-mist p-3">
      <dl className="grid grid-cols-2 gap-3">
        {[
          {
            label: `Original${rides ? ' without rides' : ''}${ledger.travelers > 1 ? `, for ${ledger.travelers}` : ''}`,
            idr: then,
          },
          { label: 'Your copy', idr: mine },
        ].map((t) => (
          <div key={t.label} className="min-w-0">
            <dt className="text-sm text-slate">{t.label}</dt>
            <dd className="display text-lg sm:text-xl">{formatIdr(t.idr)}</dd>
          </div>
        ))}
      </dl>
      {parts.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-t border-ink/8 pt-2 text-sm">
          {parts.map((p) => (
            <li key={p.key} className="flex items-center gap-1.5">
              <Obj name={CATEGORIES[p.key].object} className="size-5" />
              {p.added
                ? `${CATEGORIES[p.key].label} added, ${signedIdr(p.delta)}`
                : `${CATEGORIES[p.key].label}${p.missing ? ' not counted' : ''}, ${signedIdr(p.delta)}`}
            </li>
          ))}
          {rest !== 0 && <li className="text-slate">Other prices, {signedIdr(rest)}</li>}
        </ul>
      )}
      <p className="mt-2 text-sm text-slate">
        Koper estimated every price again for your dates and group.
      </p>
      {parked > 0 && (
        <p className="mt-2 text-sm text-slate">
          {plural(parked, 'stop')} of the original {parked === 1 ? 'is' : 'are'} not in your plan,
          which takes off part of it.
        </p>
      )}
      {rides > 0 && (
        <p className="mt-2 text-sm text-slate">
          Rides are paid on the way. In the original they were {formatIdr(rides)}.
        </p>
      )}
    </section>
  );
}

/** “Day 4, 09:00, now 08:15”: the day only when it is another one. */
function Retimed({ was, item }: { was: NonNullable<Entry['was']>; item: Item | undefined }) {
  const { doc } = useTrip();
  const day = doc.days.findIndex((d) => d.id === item?.dayId) + 1;
  const [then, now] = [
    [was.day !== day && `Day ${was.day}`, was.time],
    [was.day !== day && `Day ${day}`, item?.startTime],
  ].map((parts) => parts.filter(Boolean).join(', '));
  if (!then) return <>Now at {now}</>;
  return (
    <>
      <span className="line-through decoration-ink/40">{then}</span>
      {now && ` ${now}`}
    </>
  );
}

function EntryRow({ entry }: { entry: Entry }) {
  const { id, doc } = useTrip();
  const item = doc.items[entry.itemId];
  const renamed = entry.originalLabel !== null && entry.originalLabel !== entry.label;
  // A flight has its new name and hours from a real fare, and another fare is what changes them.
  // The hour of a check-in comes from the landing of that day, and an earlier one would be before it.
  const waits =
    item?.type === 'stay' &&
    itemsInDay(doc, item.dayId).some((i) => i.type === 'flight' && i.endDate === item.startDate);
  const canPutBack =
    item?.type !== 'flight' && (renamed || !item || (Boolean(entry.was?.time) && !waits));
  const restore = useMutation({
    mutationFn: async () => {
      await savedVersion(id);
      const mutation = newId('restore');
      const result = await persist(() =>
        data().remix.restore({ tripId: id, itemId: entry.itemId, clientMutationId: mutation }),
      );
      if (result.status === 'error') throw new Error(result.error.message);
      acceptTrip(result.trip);
      rememberEdit(id, mutation, `${entry.originalLabel ?? entry.label} put back`);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: diffKey(id) }),
    onError: (error) => toast({ tone: 'problem', message: errorText(error) }),
  });
  return (
    <li className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 py-2 pr-2 pl-2.5">
      <ObjTile
        name={objectFor(entry.label, item?.type)}
        tone="bg-well"
        className={cx('size-9 rounded-sm', entry.originalLabel && 'max-sm:self-start')}
      />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          disabled={!item}
          onClick={() => {
            closeDialog();
            setDesk({ view: 'plan' });
            showItem(doc, entry.itemId);
          }}
          className="line-clamp-2 text-left leading-4.5 font-medium enabled:hover:underline"
        >
          {entry.label}
        </button>
        <p className="text-sm text-slate">
          {[
            renamed && (
              <span key="name" className="line-through decoration-ink/40">
                {entry.originalLabel}
              </span>
            ),
            entry.was && <Retimed key="time" was={entry.was} item={item} />,
            entry.state === 'kept'
              ? null
              : (entry.reason ??
                (entry.state === 'needs_attention' ? 'Not checked for your dates' : null)),
          ]
            .filter(Boolean)
            .flatMap((part, i) => (i ? ['. ', part] : [part]))}
        </p>
      </div>
      {item && (
        <span className={cx(entry.originalLabel && 'max-sm:self-start')}>
          <DayDot doc={doc} dayId={item.dayId} />
        </span>
      )}
      {/* On a phone the action gets its own line, so the names keep theirs. */}
      <span className="empty:hidden max-sm:basis-full max-sm:pl-11.5">
        {canPutBack ? (
          <Button
            size="sm"
            variant="soft"
            busy={restore.isPending}
            icon={<ArrowCounterClockwiseIcon weight="bold" />}
            onClick={() => restore.mutate()}
          >
            Put back
          </Button>
        ) : (
          entry.state === 'needs_attention' &&
          item && (
            <Button
              size="sm"
              variant="soft"
              onClick={() => {
                closeDialog();
                askKoper(`Check if ${item.label} works for my dates`, {
                  dayId: item.dayId,
                  itemId: item.id,
                  send: true,
                });
              }}
            >
              Check
            </Button>
          )
        )}
      </span>
    </li>
  );
}

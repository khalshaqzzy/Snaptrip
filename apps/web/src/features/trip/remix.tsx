import type { EndpointOutput, EndpointRegistry } from '@snaptrip/shared';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { data, errorText, newId, queryClient } from '../../lib/data/client.js';
import { plural } from '../../lib/format.js';
import { Button } from '../../ui/button.js';
import { LoadFailed, Skeleton } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { ObjTile, objectFor } from '../../ui/objects.js';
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
  const { id } = useTrip();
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

function EntryRow({ entry }: { entry: Entry }) {
  const { id, doc } = useTrip();
  const item = doc.items[entry.itemId];
  const restore = useMutation({
    mutationFn: async () => {
      await savedVersion(id);
      const mutation = newId('restore');
      const result = await data().remix.restore({
        tripId: id,
        itemId: entry.itemId,
        clientMutationId: mutation,
      });
      if (result.status === 'error') throw new Error(result.error.message);
      acceptTrip(result.trip);
      rememberEdit(id, mutation, `${entry.originalLabel ?? entry.label} put back`);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: diffKey(id) }),
    onError: (error) => toast({ tone: 'problem', message: errorText(error) }),
  });
  return (
    <li className="flex items-center gap-2.5 py-2 pr-2 pl-2.5">
      <ObjTile
        name={objectFor(entry.label, item?.type)}
        tone="bg-well"
        className="size-9 rounded-sm"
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
          {entry.originalLabel && entry.originalLabel !== entry.label && (
            <span className="line-through decoration-ink/40">{entry.originalLabel}</span>
          )}
          {entry.originalLabel && entry.originalLabel !== entry.label && entry.reason ? '. ' : ''}
          {(entry.state === 'kept' ? null : entry.reason) ??
            (entry.state === 'needs_attention' ? 'Not checked for your dates' : '')}
        </p>
      </div>
      {item && <DayDot doc={doc} item={item} />}
      {entry.originalLabel ? (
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
    </li>
  );
}

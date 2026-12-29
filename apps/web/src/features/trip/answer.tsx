import type { Item, TripDocument } from '@snaptrip/shared';
import { queryOptions, useQueries, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { data } from '../../lib/data/client.js';
import { cx, dayClass } from '../../ui/cx.js';
import { Stream } from '../../ui/motion.js';
import { Obj, objectFor } from '../../ui/objects.js';
import { rideText } from './changes.js';
import { setDesk, showItem, useTrip } from './context.js';
import type { Turn } from './turns.js';
import { dayNumber } from './when.js';

const rideTime = (runId: string, refId: string) =>
  queryOptions({
    queryKey: ['ride-time', runId, refId],
    queryFn: () => data().runs.rideTime({ runId, refId }),
    // It is about the plan as it was then, and each look costs one of the day.
    staleTime: Infinity,
    retry: false,
  });

/**
 * What Koper wrote: bold words, lists, stops that lead to the plan, and minutes that come from Google
 * when the answer is read. An older answer asks before it looks them up again.
 */
export function Answer({
  turn,
  text,
  live,
  last,
  wait = 0,
  onShown,
}: {
  turn: Turn;
  text: string;
  live: boolean;
  /** It is the newest answer of the conversation. */
  last: boolean;
  wait?: number;
  onShown?: () => void;
}) {
  const { doc } = useTrip();
  // What it has shown once stays, also when it is not the newest any more.
  const [asked, setAsked] = useState(last);
  const { stops, times } = turn.refs;
  const used = times.filter((t) => text.includes(`[[${t.id}|`));
  const look = last || asked;
  const timed = used.length > 0;
  return (
    <div>
      <Stream
        text={text}
        live={live}
        wait={wait}
        // Room for the colour behind the stops.
        className={stops.length ? 'leading-[1.6]' : 'leading-[1.45]'}
        {...(onShown && { onShown })}
        mark={({ id, label }) => {
          if (times.some((t) => t.id === id)) {
            return <Time runId={turn.run.id} refId={id} look={look} onAsk={() => setAsked(true)} />;
          }
          const item = doc.items[stops.find((s) => s.id === id)?.itemId ?? ''];
          return item ? <StopLink doc={doc} item={item} label={label} /> : label;
        }}
      />
      {timed && look && <Source runId={turn.run.id} refIds={used.map((t) => t.id)} />}
    </div>
  );
}

/**
 * A stop in a sentence, with the object and the day's colour it has in the plan. It is a link and not
 * a button, because only a link breaks across lines like the words around it.
 */
function StopLink({ doc, item, label }: { doc: TripDocument; item: Item; label: string }) {
  const day = dayNumber(doc, item.dayId);
  const [first, ...rest] = label.split(' ');
  return (
    <a
      href={`#stop-${item.id}`}
      title={[day ? `Day ${day}` : 'Ideas', item.startTime].filter(Boolean).join(', ')}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        setDesk({ hint: null });
        showItem(doc, item.id);
      }}
      onPointerEnter={(e) => e.pointerType === 'mouse' && setDesk({ hint: item.id })}
      onPointerLeave={() => setDesk({ hint: null })}
      className={cx(
        dayClass(day),
        'rounded-xs bg-tint/45 box-decoration-clone px-1 font-medium text-ink transition-colors hover:bg-tint active:bg-tint',
      )}
    >
      {/* The object never stands alone at the end of a line. */}
      <span className="whitespace-nowrap">
        <Obj
          name={objectFor(item.label, item.type)}
          className="mr-1 inline-block size-[1.1em] align-[-0.18em]"
        />
        {first}
      </span>
      {rest.length > 0 && ` ${rest.join(' ')}`}
    </a>
  );
}

function Time({
  runId,
  refId,
  look,
  onAsk,
}: {
  runId: string;
  refId: string;
  look: boolean;
  onAsk: () => void;
}) {
  const { data: time, isPending } = useQuery({ ...rideTime(runId, refId), enabled: look });
  if (!look) {
    return (
      <button
        type="button"
        onClick={onAsk}
        className="inline rounded-xs text-signal underline-offset-3 hover:underline"
      >
        show time
      </button>
    );
  }
  if (isPending) {
    return (
      <span
        role="status"
        aria-label="Looking up the time"
        className="inline-block h-3.5 w-12 animate-breathe rounded-sm bg-well align-middle"
      />
    );
  }
  const text = time && rideText(time);
  return text ? (
    <span className="font-semibold text-ink">{text}</span>
  ) : (
    <span className="text-slate">(time not known right now)</span>
  );
}

/** Google asks to be named where its times are, with a word about routes that are in beta. */
function Source({ runId, refIds }: { runId: string; refIds: string[] }) {
  const beta = useQueries({
    queries: refIds.map((refId) => rideTime(runId, refId)),
    combine: (all) => all.some((one) => one.data?.betaNotice),
  });
  return (
    <p className="mt-1.5 text-xs text-slate">
      Travel times from <span translate="no">Google Maps</span>.
      {beta &&
        ' Walking, cycling and two-wheeler routes are in beta and may miss clear paths or lanes.'}
    </p>
  );
}

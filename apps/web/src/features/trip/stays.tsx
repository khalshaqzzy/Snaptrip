import {
  bookingOf,
  roomsOf,
  stayEstimateIdr,
  type StayOption,
  type TripOp,
} from '@snaptrip/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { data, newId, errorSentence } from '../../lib/data/client.js';
import { formatIdr, idrRange, nightsOf, plural, shortIdr } from '../../lib/format.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { LoadFailed, Skeleton } from '../../ui/feedback.js';
import { ChoiceCard } from '../../ui/fields.js';
import { Tag } from '../../ui/tag.js';
import { Dialog } from '../../ui/overlay.js';
import { closeDialog, openDialog, useDesk, useTrip } from './context.js';
import { Impact } from './impact.js';

export function StaysDialog() {
  const dialog = useDesk((s) => s.dialog);
  const open = dialog?.kind === 'stays';
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && closeDialog()}
      size="lg"
      title="Compare stays"
      description="Typical prices for this kind of place, not live offers. You see the real one when you book."
    >
      {open && <Stays itemId={dialog.itemId} />}
    </Dialog>
  );
}

function Stays({ itemId }: { itemId: string }) {
  const { id, doc, edit } = useTrip();
  const [picked, setPicked] = useState<string | null>(null);
  const planned = doc.items[itemId]?.label;
  const query = useQuery({
    queryKey: ['stays', id, itemId],
    queryFn: () => data().travel.compareStays({ tripId: id, itemId }),
    staleTime: 5 * 60_000,
  });
  const item = doc.items[itemId];
  if (!item) return <p className="text-slate">This stay is no longer in your plan.</p>;
  if (query.isPending) {
    return (
      <div role="status" aria-label="Loading stays" className="flex flex-col gap-2">
        <p className="text-slate">
          Looking for places near your stops. This takes about ten seconds.
        </p>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24 rounded-lg" />
        ))}
      </div>
    );
  }
  if (query.isError) {
    return (
      <LoadFailed
        what="Stays"
        message={errorSentence(query.error)}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const nights = Math.max(1, nightsOf(item));
  const options = [...query.data].sort((a, b) => a.nightlyMinIdr - b.nightlyMinIdr);
  const rooms = roomsOf(doc, item);
  const current = bookingOf(doc, item)?.amountIdr ?? null;
  // The plan's own price is the one the others are measured against.
  const priceOf = (s: StayOption) =>
    s.label === planned && current !== null ? current : stayEstimateIdr(s, nights, rooms);
  const chosen = options.find((o) => o.id === picked && o.label !== planned);
  const listed = options.some((o) => o.label === planned);
  const opsFor = (stay: StayOption): TripOp[] => {
    const bookingId = item.bookingId ?? newId('booking');
    return [
      { type: 'update_item', itemId, patch: { label: stay.label, placeId: stay.placeId } },
      {
        type: 'upsert_booking',
        bookingId,
        estimated: true,
        patch: { title: stay.label, category: 'stay', amountIdr: priceOf(stay) },
      },
      ...(item.bookingId
        ? []
        : [
            { type: 'link_booking' as const, target: { kind: 'item' as const, itemId }, bookingId },
          ]),
    ];
  };
  return (
    <div className="flex flex-col gap-2.5">
      <ul className="flex flex-col gap-2">
        {options.map((stay) => (
          <li key={stay.id}>
            <ChoiceCard
              name="stay"
              checked={picked === null ? stay.label === planned : picked === stay.id}
              onChange={() => setPicked(stay.id)}
            >
              <span className="flex items-start gap-3">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold">
                    {stay.label}
                    {stay.label === planned && <Tag tone="ok">In your plan</Tag>}
                  </span>
                  <span className="block text-sm text-slate">{stay.area}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="display block text-lg whitespace-nowrap">
                    {stay.label === planned
                      ? formatIdr(priceOf(stay))
                      : `about ${shortIdr(priceOf(stay))}`}
                  </span>
                  <span className="block text-xs text-slate">
                    for {plural(nights, 'night')}
                    {rooms > 1 && `, ${rooms} rooms`}
                  </span>
                </span>
              </span>
              <span className="mt-1.5 block text-sm">{stay.summary}</span>
              <span className="mt-2 flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate">
                <span>
                  {stay.label === planned && 'usually '}
                  {idrRange(stay.nightlyMinIdr, stay.nightlyMaxIdr)} a night{rooms > 1 && ' a room'}
                </span>
                {current !== null && priceOf(stay) !== current && (
                  <span className={cx('font-medium', priceOf(stay) < current && 'text-ok')}>
                    about {shortIdr(Math.abs(priceOf(stay) - current))}{' '}
                    {priceOf(stay) > current ? 'more' : 'less'} than now
                  </span>
                )}
              </span>
            </ChoiceCard>
          </li>
        ))}
      </ul>
      {/* What is picked always has a next step: use it, or book the one in the plan. */}
      {(chosen || listed) && (
        <div className="sticky -bottom-5 -mx-4 -mb-5 flex flex-col gap-2.5 foot bg-paper px-4 pt-3 pb-4 md:rounded-b-2xl md:-bottom-6 md:-mx-6 md:-mb-6 md:px-6">
          {chosen ? (
            <>
              <Impact ops={opsFor(chosen)} />
              <Button
                onClick={() => {
                  if (edit(opsFor(chosen), `Stay at ${chosen.label}`)) {
                    openDialog({ kind: 'book', itemId, fresh: true });
                  }
                }}
              >
                Use this stay
              </Button>
            </>
          ) : (
            <Button onClick={() => openDialog({ kind: 'book', itemId })}>Book this stay</Button>
          )}
        </div>
      )}
    </div>
  );
}

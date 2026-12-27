import { bookingOf, type StayOption, type TripOp } from '@snaptrip/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { data, newId } from '../../lib/data/client.js';
import { idrRange, nightsOf, plural, shortIdr, signedIdr } from '../../lib/format.js';
import { Button } from '../../ui/button.js';
import { LoadFailed, Skeleton } from '../../ui/feedback.js';
import { ChoiceCard } from '../../ui/fields.js';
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

/** Rounded to the nearest ten thousand: an estimate should not look exact. */
const middle = (s: StayOption, nights: number) =>
  Math.round((((s.nightlyMinIdr + s.nightlyMaxIdr) / 2) * nights) / 10_000) * 10_000;

function Stays({ itemId }: { itemId: string }) {
  const { id, doc, edit } = useTrip();
  const [picked, setPicked] = useState<string | null>(null);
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
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24 rounded-lg" />
        ))}
      </div>
    );
  }
  if (query.isError) return <LoadFailed what="Stays" onRetry={() => void query.refetch()} />;
  const nights = Math.max(1, nightsOf(item));
  const options = [...query.data].sort((a, b) => a.nightlyMinIdr - b.nightlyMinIdr);
  const low = Math.min(...options.map((o) => o.nightlyMinIdr));
  const high = Math.max(...options.map((o) => o.nightlyMaxIdr));
  const at = (amount: number) => ((amount - low) / Math.max(1, high - low)) * 100;
  const current = bookingOf(doc, item)?.amountIdr ?? null;
  const chosen = options.find((o) => o.id === picked);
  const opsFor = (stay: StayOption): TripOp[] => {
    const bookingId = item.bookingId ?? newId('booking');
    return [
      { type: 'update_item', itemId, patch: { label: stay.label, placeId: null } },
      {
        type: 'upsert_booking',
        bookingId,
        estimated: true,
        patch: { title: stay.label, category: 'stay', amountIdr: middle(stay, nights) },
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
              checked={picked === stay.id}
              onChange={() => setPicked(stay.id)}
            >
              <span className="flex items-start gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{stay.label}</span>
                  <span className="block text-sm text-slate">{stay.area}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="display block text-lg whitespace-nowrap">
                    about {shortIdr(middle(stay, nights))}
                  </span>
                  <span className="block text-xs text-slate">
                    {current === null
                      ? `for ${plural(nights, 'night')}`
                      : `${signedIdr(middle(stay, nights) - current)} against your plan`}
                  </span>
                </span>
              </span>
              <span className="mt-1.5 block text-sm">{stay.summary}</span>
              <span className="mt-2 flex items-center gap-3 text-xs text-slate">
                <span aria-hidden className="relative h-1 flex-1 rounded-full bg-well">
                  <span
                    className="absolute inset-y-0 rounded-full bg-ink"
                    style={{
                      left: `${at(stay.nightlyMinIdr)}%`,
                      right: `${100 - at(stay.nightlyMaxIdr)}%`,
                    }}
                  />
                </span>
                <span className="shrink-0 text-right whitespace-nowrap">
                  {idrRange(stay.nightlyMinIdr, stay.nightlyMaxIdr)} a night
                </span>
              </span>
            </ChoiceCard>
          </li>
        ))}
      </ul>
      {chosen && (
        <div className="sticky -bottom-5 -mx-4 -mb-5 flex flex-col gap-2.5 border-t border-rule bg-paper px-4 pt-3 pb-4 md:rounded-b-2xl md:-bottom-6 md:-mx-6 md:-mb-6 md:px-6">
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
        </div>
      )}
    </div>
  );
}

import { computeLedger, deriveLegs, legTiming, previewOps, type TripOp } from '@snaptrip/shared';
import { CheckCircleIcon, InfoIcon, WarningIcon } from '@phosphor-icons/react';
import { formatIdr, signedIdr } from '../../lib/format.js';
import { cx } from '../../ui/cx.js';
import { useTrip } from './context.js';

/** What a choice would do to the total and the schedule, before anything is saved. */
export function Impact({ ops, className }: { ops: TripOp[]; className?: string }) {
  const { doc, live: known, ledger } = useTrip();
  // The rides of a stop that goes somewhere else are still those of the old place.
  const moved = ops.flatMap((op) => {
    if (op.type !== 'update_item' || op.patch.placeId === undefined) return [];
    return op.patch.placeId === doc.items[op.itemId]?.placeId ? [] : [op.itemId];
  });
  const live = moved.length
    ? {
        ...known,
        legs: Object.fromEntries(
          Object.entries(known.legs).filter(
            ([id]) => !moved.some((item) => id.startsWith(`${item}--`) || id.endsWith(`--${item}`)),
          ),
        ),
      }
    : known;
  const preview = previewOps(
    doc,
    ops,
    { actor: 'user', baseVersion: doc.version, now: live.now },
    live,
  );
  if (preview.status !== 'ok') return null;
  const { introduced, resolved } = preview.receipt.live;
  const problems = introduced.filter((d) => d.severity !== 'info');
  const solved = resolved.filter((d) => d.severity !== 'info');
  const total = computeLedger(preview.doc).projectedIdr;
  const delta = total - ledger.projectedIdr;
  // A price that is not known in rupiah yet is no saving.
  const uncounted = Object.values(preview.doc.bookings).find(
    (b) => b.amountIdr === null && doc.bookings[b.id]?.amountIdr != null,
  );
  // Without the rides around a stop only the hours were compared.
  const touched = new Set(ops.flatMap((op) => ('itemId' in op ? [op.itemId] : [])));
  const roads = preview.doc.days
    .flatMap((day) => deriveLegs(preview.doc, day))
    .some(
      (leg) =>
        (touched.has(leg.from.id) || touched.has(leg.to.id)) &&
        legTiming(leg, live).travelMin === null,
    );
  return (
    <div aria-live="polite" className={cx('rounded-lg bg-mist px-3 py-2.5 text-sm', className)}>
      {problems.map((d) => (
        <p key={d.id} className="mb-1.5 flex items-start gap-1.5 font-medium">
          <WarningIcon weight="fill" className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden />
          {d.message}
        </p>
      ))}
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-slate">{uncounted ? 'Trip total without this' : 'Trip total'}</span>
        <span className="font-semibold">
          {formatIdr(total)}
          {delta !== 0 && !uncounted && (
            <span className={cx('ml-2', delta > 0 ? 'text-warn' : !problems.length && 'text-ok')}>
              {signedIdr(delta)}
            </span>
          )}
        </span>
      </p>
      {uncounted && (
        <p className="mt-1.5 flex items-start gap-1.5">
          <WarningIcon weight="fill" className="mt-0.5 size-3.5 shrink-0 text-warn" aria-hidden />
          Not counted until you add what it cost in rupiah
        </p>
      )}
      {solved.map((d) => (
        <p key={d.id} className="mt-1.5 flex items-start gap-1.5">
          <CheckCircleIcon weight="fill" className="mt-0.5 size-3.5 shrink-0 text-ok" aria-hidden />
          <span>
            Solves <span className="text-slate">{d.message}</span>
          </span>
        </p>
      ))}
      {moved.length > 0 && !problems.length && (
        <p className="mt-1.5 flex items-start gap-1.5">
          <InfoIcon weight="fill" className="mt-0.5 size-3.5 shrink-0 text-slate" aria-hidden />
          Travel times change with this place. They are checked once it is in your plan.
        </p>
      )}
      {!moved.length && !problems.length && !solved.length && roads && (
        <p className="mt-1.5 flex items-start gap-1.5">
          <InfoIcon weight="fill" className="mt-0.5 size-3.5 shrink-0 text-slate" aria-hidden />
          The hours fit. The rides in between are not known yet.
        </p>
      )}
      {!moved.length && !problems.length && !solved.length && !roads && (
        <p className="mt-1.5 flex items-start gap-1.5">
          <CheckCircleIcon weight="fill" className="mt-0.5 size-3.5 shrink-0 text-ok" aria-hidden />
          The schedule still fits
        </p>
      )}
    </div>
  );
}

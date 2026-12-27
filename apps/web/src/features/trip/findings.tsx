import type { Diagnostic, TripDocument } from '@snaptrip/shared';
import { WarningCircleIcon, WarningIcon } from '@phosphor-icons/react';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { askKoper } from './ask.js';
import { openDialog, useTrip } from './context.js';
import { dayNumber } from './when.js';

/** Findings about a ride belong to the line between its stops. */
const RIDE_CODES = new Set(['IMPOSSIBLE_TRANSFER', 'TIGHT_CONNECTION', 'FLIGHT_BUFFER_MISSED']);

export const rideFinding = (all: readonly Diagnostic[], from: string, to: string) =>
  all.find((d) => RIDE_CODES.has(d.code) && d.itemIds[0] === from && d.itemIds[1] === to);
/** The ones that need a decision about this stop. */
export const stopFindings = (all: readonly Diagnostic[], itemId: string) =>
  all.filter(
    (d) =>
      d.severity !== 'info' &&
      !RIDE_CODES.has(d.code) &&
      d.code !== 'STALE_PRICE' &&
      d.itemIds.at(-1) === itemId,
  );
/** Findings about a whole day. */
export const dayFindings = (all: readonly Diagnostic[], dayId: string) =>
  all.filter((d) => d.dayId === dayId && d.itemIds.length === 0);

/** The next step for a finding: a fix in one press, or the one who can work it out. */
export function FixButton({ finding }: { finding: Diagnostic }) {
  const { doc, edit } = useTrip();
  const { dayId } = finding;
  if (!finding.quickFix) {
    if (!dayId || finding.code === 'BOOKING_MISMATCH') return null;
    const act =
      finding.code === 'NO_LODGING_NIGHT'
        ? () => openDialog({ kind: 'add', dayId })
        : () => askKoper(fixRequest(doc, finding), { dayId, send: true });
    return (
      <Button size="sm" variant="secondary" className="h-7 px-2.5 text-xs" onClick={act}>
        {finding.code === 'NO_LODGING_NIGHT' ? 'Add a stay' : 'Ask Koper to fix it'}
      </Button>
    );
  }
  const { label, ops } = finding.quickFix;
  return (
    <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => edit(ops, label)}>
      {label}
    </Button>
  );
}

/** What to ask Koper for, in words that name the problem. */
export function fixRequest(doc: TripDocument, finding: Diagnostic): string {
  const day = `Day ${dayNumber(doc, finding.dayId)}`;
  return finding.code === 'HIGH_COMMUTE_LOAD'
    ? `Cut the travel on ${day}`
    : `Fix the timing on ${day}`;
}

export function FindingIcon({ finding }: { finding: Diagnostic }) {
  const error = finding.severity === 'error';
  const Icon = error ? WarningCircleIcon : WarningIcon;
  return (
    <Icon
      weight="fill"
      aria-hidden
      className={cx('size-4 shrink-0', error ? 'text-stop' : 'text-warn')}
    />
  );
}

export function FindingLine({ finding, className }: { finding: Diagnostic; className?: string }) {
  return (
    <div
      className={cx(
        'flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md py-1.5 pr-1.5 pl-2 text-xs font-medium',
        finding.severity === 'error' ? 'bg-stop-wash' : 'bg-warn-wash',
        className,
      )}
    >
      <FindingIcon finding={finding} />
      <span className="min-w-40 flex-1">{finding.onStop}</span>
      <FixButton finding={finding} />
    </div>
  );
}

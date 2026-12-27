import type { Diagnostic } from '@snaptrip/shared';
import { WarningCircleIcon, WarningIcon } from '@phosphor-icons/react';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { useTrip } from './context.js';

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

export function FixButton({ finding }: { finding: Diagnostic }) {
  const { edit } = useTrip();
  if (!finding.quickFix) return null;
  const { label, ops } = finding.quickFix;
  return (
    <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => edit(ops, label)}>
      {label}
    </Button>
  );
}

export function FindingLine({ finding, className }: { finding: Diagnostic; className?: string }) {
  const Icon = finding.severity === 'error' ? WarningCircleIcon : WarningIcon;
  return (
    <div
      className={cx(
        'flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md py-1.5 pr-1.5 pl-2 text-xs font-medium',
        finding.severity === 'error' ? 'bg-stop-wash' : 'bg-warn-wash',
        className,
      )}
    >
      <Icon
        weight="fill"
        aria-hidden
        className={cx('size-4 shrink-0', finding.severity === 'error' ? 'text-stop' : 'text-warn')}
      />
      <span className="min-w-40 flex-1">{finding.message}</span>
      <FixButton finding={finding} />
    </div>
  );
}

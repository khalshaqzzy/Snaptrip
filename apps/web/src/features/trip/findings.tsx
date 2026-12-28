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

/** Clashes on the same day that no single press can solve. They often have one cause. */
export const clashesWith = (finding: Diagnostic, all: readonly Diagnostic[]) =>
  finding.severity === 'error' && !finding.quickFix && finding.dayId
    ? all.filter((d) => d.dayId === finding.dayId && !d.quickFix && d.severity === 'error')
    : [];

/** The next step for a finding: a fix in one press, or the one who can work it out. */
export function FixButton({ finding }: { finding: Diagnostic }) {
  const { doc, edit, findings } = useTrip();
  const { dayId } = finding;
  if (!finding.quickFix) {
    if (!dayId || finding.code === 'BOOKING_MISMATCH') return null;
    const small = { size: 'sm', variant: 'secondary', className: 'h-7 px-2.5 text-xs' } as const;
    if (finding.code === 'NO_LODGING_NIGHT') {
      return (
        <Button {...small} onClick={() => openDialog({ kind: 'add', dayId, type: 'stay' })}>
          Add a stay
        </Button>
      );
    }
    // One request solves several clashes together.
    const together = clashesWith(finding, findings);
    const many = together.length > 1;
    if (many && together[0]!.id !== finding.id) return null;
    const itemId = many ? null : (finding.itemIds.at(-1) ?? null);
    return (
      <Button
        {...small}
        onClick={() => askKoper(fixRequest(doc, finding, many), { dayId, itemId, send: true })}
      >
        {many ? `Ask Koper to fix all ${together.length}` : 'Ask Koper to fix it'}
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
export function fixRequest(doc: TripDocument, finding: Diagnostic, all = false): string {
  const day = `Day ${dayNumber(doc, finding.dayId)}`;
  if (finding.code === 'HIGH_COMMUTE_LOAD') return `Cut the travel on ${day}`;
  if (finding.code === 'STILL_FLYING') return `Fit ${day} around the landing of my flight`;
  const item = all ? undefined : doc.items[finding.itemIds.at(-1) ?? ''];
  return item ? `Find a time that works for ${item.label}` : `Fix the timing on ${day}`;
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

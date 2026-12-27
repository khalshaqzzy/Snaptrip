import {
  countTravelers,
  parseIdr,
  previewOps,
  type BriefKey,
  type BriefValues,
  type ModePreference,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import {
  CalendarBlankIcon,
  CarProfileIcon,
  CopyIcon,
  HeartIcon,
  MapPinIcon,
  NavigationArrowIcon,
  UsersIcon,
  WalletIcon,
} from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { dateSpan, formatIdr, plural } from '../../lib/format.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { CountField, Field, Input, Select } from '../../ui/fields.js';
import { Notice } from '../../ui/feedback.js';
import { Dialog } from '../../ui/overlay.js';
import { Segmented } from '../../ui/segmented.js';
import { MODE_LABELS, ORIGINS } from '../remix/setup.js';
import { closeDialog, openDialog, useDesk, useTrip } from './context.js';
import { useIsCopy } from './remix.js';

const PACES: Record<BriefValues['pace'], string> = {
  relaxed: 'Relaxed',
  balanced: 'Balanced',
  packed: 'Full days',
};

export function travelersText(doc: TripDocument): string {
  const { adults, children, infants } = doc.brief.travelers.value;
  const total = countTravelers(doc);
  if (!children && !infants) return plural(total, 'person', 'people');
  return [
    plural(adults, 'adult'),
    children ? plural(children, 'child', 'children') : null,
    infants ? plural(infants, 'infant') : null,
  ]
    .filter(Boolean)
    .join(', ');
}

/** The facts the plan is built on. What Koper assumed is marked, so it can be corrected. */
export function BriefChips({ className }: { className?: string }) {
  const { doc } = useTrip();
  const { brief } = doc;
  const copy = useIsCopy(doc.id);
  const chips: { key: BriefKey; icon: ReactNode; text: string | null; missing: string }[] = [
    {
      key: 'destinations',
      icon: <MapPinIcon />,
      text: brief.destinations.value.join(', ') || null,
      missing: 'Where to?',
    },
    {
      key: 'dates',
      icon: <CalendarBlankIcon />,
      text: brief.dates.value
        ? dateSpan(brief.dates.value.startDate, brief.dates.value.endDate)
        : null,
      missing: 'Add dates',
    },
    { key: 'travelers', icon: <UsersIcon />, text: travelersText(doc), missing: '' },
    {
      key: 'origin',
      icon: <NavigationArrowIcon />,
      text: brief.origin.value ? `From ${brief.origin.value}` : null,
      missing: 'Leaving from?',
    },
    {
      key: 'targetBudgetIdr',
      icon: <WalletIcon />,
      text:
        brief.targetBudgetIdr.value === null
          ? null
          : `${formatIdr(brief.targetBudgetIdr.value)} budget`,
      missing: 'Set a budget',
    },
    {
      key: 'transportPreference',
      icon: <CarProfileIcon />,
      text: MODE_LABELS[brief.transportPreference.value],
      missing: '',
    },
    {
      key: 'interests',
      icon: <HeartIcon />,
      text: brief.interests.value.length
        ? brief.interests.value.join(', ').replace(/^./, (c) => c.toUpperCase())
        : null,
      missing: 'Interests',
    },
  ];
  return (
    <ul
      className={cx(
        'rail flex gap-1.5 overflow-x-auto py-0.5 lg:flex-wrap lg:overflow-visible',
        className,
      )}
    >
      {copy && (
        <li className="shrink-0">
          <button
            type="button"
            onClick={() => openDialog({ kind: 'remix' })}
            className="hit flex h-8 items-center gap-1.5 rounded-full bg-paper px-3 text-sm font-medium shadow-card transition-colors hover:bg-well"
          >
            <CopyIcon className="size-4 text-slate" aria-hidden />
            Compare with the original
          </button>
        </li>
      )}
      {chips.map((c) => {
        const guess =
          c.text !== null &&
          brief[c.key].provenance === 'assumed' &&
          !(c.key === 'transportPreference' && brief.transportPreference.value === 'AUTO');
        return (
          <li key={c.key} className="shrink-0">
            <button
              type="button"
              onClick={() => openDialog({ kind: 'brief' })}
              className={cx(
                'hit flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors',
                c.text
                  ? 'bg-paper shadow-card hover:bg-well'
                  : 'text-slate ring-1 ring-edge/60 ring-inset hover:text-ink',
              )}
            >
              <span aria-hidden className="text-slate [&_svg]:size-4">
                {c.icon}
              </span>
              <span className="max-w-56 truncate">{c.text ?? c.missing}</span>
              {guess && <span className="text-xs text-warn">assumed</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function BriefDialog() {
  const open = useDesk((s) => s.dialog?.kind === 'brief');
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && closeDialog()}
      title="Trip details"
      size="lg"
    >
      {open && <BriefForm />}
    </Dialog>
  );
}

function BriefForm() {
  const { doc, live, edit, ledger } = useTrip();
  const { brief } = doc;
  const [form, setForm] = useState(() => ({
    title: brief.title.value,
    destinations: brief.destinations.value.join(', '),
    origin: brief.origin.value ?? '',
    startDate: brief.dates.value?.startDate ?? '',
    endDate: brief.dates.value?.endDate ?? '',
    ...brief.travelers.value,
    budget: brief.targetBudgetIdr.value === null ? '' : formatIdr(brief.targetBudgetIdr.value),
    interests: brief.interests.value.join(', '),
    pace: brief.pace.value,
    mode: brief.transportPreference.value,
  }));
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const list = (text: string) =>
    text
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
  const budget = parseIdr(form.budget, {
    travelers: form.adults + form.children + form.infants,
  });
  const errors = {
    title: form.title.trim() ? undefined : 'Give the trip a name',
    dates:
      Boolean(form.startDate) !== Boolean(form.endDate)
        ? 'Choose both dates'
        : form.endDate < form.startDate
          ? 'The last day is before the first day'
          : undefined,
    budget: form.budget.trim() && !budget.ok ? 'Write an amount such as 8,5 juta' : undefined,
  };

  const values: Partial<BriefValues> = {
    title: form.title.trim(),
    destinations: list(form.destinations),
    origin: form.origin.trim() || null,
    dates:
      form.startDate && form.endDate ? { startDate: form.startDate, endDate: form.endDate } : null,
    travelers: { adults: form.adults, children: form.children, infants: form.infants },
    targetBudgetIdr: budget.ok ? budget.amountIdr : null,
    interests: list(form.interests),
    pace: form.pace,
    transportPreference: form.mode,
  };
  const changed = (Object.keys(values) as BriefKey[]).filter(
    (key) =>
      JSON.stringify(values[key as keyof typeof values]) !== JSON.stringify(brief[key].value),
  );
  const patch = Object.fromEntries(
    changed.map((key) => [key, { value: values[key as keyof typeof values] }]),
  );
  const ops = [{ type: 'set_meta', patch } as Extract<TripOp, { type: 'set_meta' }>];
  const invalid = Object.values(errors).some(Boolean);
  const preview =
    changed.length && !invalid
      ? previewOps(doc, ops, { actor: 'user', baseVersion: doc.version, now: live.now }, live)
      : null;
  const notices = preview?.status === 'ok' ? preview.notices : [];
  const parked = notices.find((n) => n.kind === 'PARKED');
  const outdated = notices.some((n) => n.kind === 'OFFERS_OUTDATED');
  const assumed = (key: BriefKey) =>
    brief[key].provenance === 'assumed' && !changed.includes(key) && brief[key].value !== null
      ? 'Assumed by Koper'
      : undefined;

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (invalid) return;
        if (!changed.length || edit(ops, 'Trip details')) closeDialog();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Trip name" error={tried ? errors.title : undefined}>
          {(p) => (
            <Input {...p} value={form.title} onChange={(e) => set({ title: e.target.value })} />
          )}
        </Field>
        <Field label="Going to" hint={assumed('destinations')}>
          {(p) => (
            <Input
              {...p}
              placeholder="Bali, Lombok"
              value={form.destinations}
              onChange={(e) => set({ destinations: e.target.value })}
            />
          )}
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="First day" hint={assumed('dates')} error={errors.dates}>
          {(p) => (
            <Input
              {...p}
              type="date"
              value={form.startDate}
              onChange={(e) => set({ startDate: e.target.value })}
            />
          )}
        </Field>
        <Field label="Last day">
          {(p) => (
            <Input
              {...p}
              type="date"
              min={form.startDate}
              value={form.endDate}
              onChange={(e) => set({ endDate: e.target.value })}
            />
          )}
        </Field>
        <Field label="Leaving from" hint={assumed('origin')} className="max-sm:col-span-2">
          {(p) => (
            <>
              <Input
                {...p}
                list="origins"
                value={form.origin}
                onChange={(e) => set({ origin: e.target.value })}
              />
              <datalist id="origins">
                {ORIGINS.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            </>
          )}
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <CountField
          label="Adults"
          value={form.adults}
          min={1}
          max={9}
          onChange={(adults) => set({ adults })}
        />
        <CountField
          label="Children"
          value={form.children}
          min={0}
          max={8}
          onChange={(children) => set({ children })}
        />
        <CountField
          label="Infants"
          value={form.infants}
          min={0}
          max={4}
          onChange={(infants) => set({ infants })}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Budget for everyone"
          optional
          hint={budget.ok ? budget.interpretation : assumed('targetBudgetIdr')}
          error={errors.budget}
        >
          {(p) => (
            <Input
              {...p}
              placeholder="8,5 juta"
              value={form.budget}
              onChange={(e) => set({ budget: e.target.value })}
            />
          )}
        </Field>
        <Field label="Getting around">
          {(p) => (
            <Select
              {...p}
              value={form.mode}
              onChange={(e) => set({ mode: e.target.value as ModePreference })}
            >
              {Object.entries(MODE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Interests" optional hint={assumed('interests')}>
          {(p) => (
            <Input
              {...p}
              placeholder="Coffee, beaches, history"
              value={form.interests}
              onChange={(e) => set({ interests: e.target.value })}
            />
          )}
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">Pace</span>
          <Segmented
            label="Pace"
            fill
            value={form.pace}
            options={(Object.keys(PACES) as BriefValues['pace'][]).map((value) => ({
              value,
              label: PACES[value],
            }))}
            onChange={(pace) => set({ pace })}
          />
        </div>
      </div>
      {preview?.status === 'error' && <Notice tone="stop">{preview.error.message}</Notice>}
      {(parked || outdated || (changed.includes('travelers') && ledger.projectedIdr > 0)) && (
        <Notice title="What this changes">
          <ul className="flex flex-col gap-0.5">
            {parked?.kind === 'PARKED' && (
              <li>
                {plural(parked.itemIds.length, 'stop')} from the days you remove move to Not
                scheduled. Nothing is deleted.
              </li>
            )}
            {outdated && <li>Flight fares were for the old details and need a new search.</li>}
            {changed.includes('travelers') && ledger.projectedIdr > 0 && (
              <li>Prices stay as they are. Check the ones that depend on how many of you go.</li>
            )}
          </ul>
        </Notice>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onClick={closeDialog}>
          Cancel
        </Button>
        <Button type="submit">Save details</Button>
      </div>
    </form>
  );
}

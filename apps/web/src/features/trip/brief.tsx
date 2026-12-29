import {
  countTravelers,
  type Travelers,
  daysBetween,
  MAX_SETUP_DAYS,
  parseIdr,
  previewOps,
  titleForDays,
  type BriefKey,
  type BriefValues,
  type ModePreference,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { CopyIcon, PencilSimpleIcon, XIcon } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { data, errorText, persist } from '../../lib/data/client.js';
import { addDays, dateSpan, formatIdr, plural, shortIdr, shortSpan } from '../../lib/format.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { Fit } from '../../ui/fit.js';
import { CountField, Field, Input, Select } from '../../ui/fields.js';
import { Notice } from '../../ui/feedback.js';
import { Dialog } from '../../ui/overlay.js';
import { toast } from '../../ui/toast.js';
import { Segmented } from '../../ui/segmented.js';
import { WhenField } from '../../ui/when.js';
import { WhoField } from '../../ui/who.js';
import { usePlacePhoto } from '../explore/queries.js';
import { MODE_LABELS, ORIGINS, today } from '../remix/setup.js';
import { useReturnCheck } from './book.js';
import { closeDialog, openDialog, useDesk, useTrip } from './context.js';
import { useIsCopy } from './remix.js';

export const PACES: Record<BriefValues['pace'], string> = {
  relaxed: 'Relaxed',
  balanced: 'Balanced',
  packed: 'Full days',
};

/** “1 from day 4”. Nothing is said about days that are not in the trip. */
const partlyText = ({ people, fromDay, toDay }: NonNullable<Travelers['partly']>[number]) =>
  `${people} ${fromDay > 1 ? `from day ${fromDay}` : ''}${fromDay > 1 && toDay ? ' ' : ''}${toDay ? `until day ${toDay}` : ''}`;

export function travelersText(doc: TripDocument): string {
  const { adults, children, infants, partly } = doc.brief.travelers.value;
  const total = countTravelers(doc);
  const part = partly?.map(partlyText).join(', ');
  if (!children && !infants) {
    return `${plural(total, 'person', 'people')}${part ? ` (${part})` : ''}`;
  }
  return [
    plural(adults, 'adult'),
    children ? plural(children, 'child', 'children') : null,
    infants ? plural(infants, 'infant') : null,
    part,
  ]
    .filter(Boolean)
    .join(', ');
}

/** The facts the plan is built on, in one line. What is missing or only assumed stands apart. */
export function BriefLine({
  onPhoto,
  news,
  className,
}: {
  onPhoto: boolean;
  /** Koper's message about the copy is on screen and leads to the same comparison. */
  news: boolean;
  className?: string;
}) {
  const { doc, settling } = useTrip();
  const { brief } = doc;
  const copy = useIsCopy(doc.id);
  // The question after a booking site takes the place of that message.
  const returning = useReturnCheck().check !== null;
  const asked = useDesk((s) => (s.dialog?.kind === 'brief' ? s.dialog.dates : undefined));
  const dates = asked ?? brief.dates.value;
  const { value: budget } = brief.targetBudgetIdr;
  const { value: origin } = brief.origin;
  const { value: party } = brief.travelers;
  const facts: { key: BriefKey; text: string | null; short?: string; missing: string }[] = [
    { key: 'destinations', text: brief.destinations.value.join(', '), missing: 'Where to?' },
    {
      key: 'dates',
      text: dates && dateSpan(dates.startDate, dates.endDate),
      ...(dates && { short: shortSpan(dates.startDate, dates.endDate) }),
      missing: 'Add dates',
    },
    {
      key: 'travelers',
      text: travelersText(doc),
      short: plural(party.adults + party.children + party.infants, 'person', 'people'),
      missing: '',
    },
    { key: 'origin', text: origin && `from ${origin}`, missing: 'Leaving from?' },
  ];
  const guessed = (key: BriefKey) => brief[key].provenance === 'assumed';
  const known = facts.filter((f) => f.text && !guessed(f.key));
  /** The same facts in fewer words. What the traveler knows best goes first. */
  const say = (shorter: readonly BriefKey[], without?: BriefKey) =>
    sentence(
      known
        .filter((f) => f.key !== without)
        .map((f) => (shorter.includes(f.key) && f.short) || f.text)
        .join(', '),
    );
  const ways = [
    say([]),
    say(['dates']),
    say(['dates', 'travelers']),
    say(['dates'], 'origin'),
    say(['dates', 'travelers'], 'origin'),
  ];
  const candidates = [
    ...facts.filter((f) => !f.text || guessed(f.key)),
    // The cost next to the photo says when there is none, and leads to where it is set.
    ...((budget === null && !onPhoto) || (budget !== null && guessed('targetBudgetIdr'))
      ? [
          {
            key: 'targetBudgetIdr' as const,
            text: budget === null ? null : `${shortIdr(budget)} budget`,
            missing: 'Set a budget',
          },
        ]
      : []),
  ];
  // Everything Koper assumed is checked in one place, so it is one chip.
  const assumed = candidates.filter((f) => f.text);
  const open = [
    ...(assumed.length
      ? [
          {
            key: 'assumed',
            text: assumed.map((f) => ('short' in f && f.short) || f.text).join(', '),
            missing: '',
          },
        ]
      : []),
    // Koper is about to fill in what is missing.
    ...(settling && !doc.days.length ? [] : candidates.filter((f) => !f.text)),
  ];
  const edit = () => openDialog({ kind: 'brief' });
  return (
    <div data-fit className={cx('flex flex-wrap items-center gap-1.5 py-0.5', className)}>
      {known.length > 0 && (
        <button
          type="button"
          onClick={edit}
          className={cx(
            'hit group -ml-1.5 flex h-8 max-w-full min-w-0 items-center gap-2 rounded-md px-1.5 font-medium transition-colors duration-150',
            onPhoto
              ? 'text-white/90 hover:bg-white/14 hover:text-white'
              : 'font-semibold hover:bg-ink/5',
          )}
        >
          <span className="sr-only">Change trip details: </span>
          <Fit texts={ways} />
          <PencilSimpleIcon
            className={cx(
              'size-3.5 shrink-0 transition-transform duration-150 group-hover:scale-110',
              onPhoto ? 'text-white/75 group-hover:text-white' : 'text-slate group-hover:text-ink',
            )}
            aria-hidden
          />
        </button>
      )}
      {open.map((f) => (
        <button
          key={f.key}
          type="button"
          onClick={edit}
          className={cx(
            'hit flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap transition-colors',
            onPhoto
              ? 'bg-ink/40 text-white ring-1 ring-white/40 ring-inset backdrop-blur-xs hover:bg-ink/60'
              : f.text
                ? 'bg-well text-ink hover:bg-rule'
                : 'text-slate ring-1 ring-edge/60 ring-inset hover:text-ink',
          )}
        >
          {f.text ? sentence(f.text) : f.missing}
          {f.text && (
            <span className={cx('text-xs', onPhoto ? 'text-[#ffd55c]' : 'text-warn')}>assumed</span>
          )}
        </button>
      ))}
      {/* The dates come a moment later, and nothing below may move when they do. */}
      {settling && !doc.days.length && !dates && (
        <span
          className={cx(
            'flex h-8 animate-breathe items-center rounded-full px-3 text-sm font-medium',
            // As wide as what takes its place, so it is on the same line.
            origin ? 'min-w-38' : 'min-w-58',
            onPhoto ? 'bg-ink/45 ring-1 ring-white/40 ring-inset' : 'bg-well text-slate',
          )}
        >
          {origin ? 'Choosing dates' : 'Choosing dates and airport'}
        </span>
      )}
      {copy && (!news || returning) && (
        <button
          type="button"
          onClick={() => openDialog({ kind: 'remix' })}
          className={cx(
            'hit flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium whitespace-nowrap transition-colors',
            onPhoto
              ? 'bg-ink/40 text-white ring-1 ring-white/40 ring-inset backdrop-blur-xs hover:bg-ink/60'
              : 'bg-well text-ink hover:bg-rule',
          )}
        >
          <CopyIcon className={cx('size-4', !onPhoto && 'text-slate')} aria-hidden />
          Compare with the original
        </button>
      )}
    </div>
  );
}
const sentence = (text: string) => text.replace(/^./, (c) => c.toUpperCase());

export function BriefDialog() {
  const open = useDesk((s) => s.dialog?.kind === 'brief');
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && closeDialog()}
      title="Trip details"
      size="lg"
      footer={<BriefFoot />}
    >
      {open && <BriefForm />}
    </Dialog>
  );
}

const FORM = 'trip-details';

/** What Koper keeps in mind for this trip. It is not part of the form: removing one counts at once. */
function Wishes() {
  const { id } = useTrip();
  const client = useQueryClient();
  const key = ['wishes', id];
  const { data: wishes = [] } = useQuery({
    queryKey: key,
    queryFn: () => data().trips.wishes({ tripId: id }),
  });
  const forget = useMutation({
    mutationFn: (wishId: string) => persist(() => data().trips.forgetWish({ tripId: id, wishId })),
    onSuccess: (left) => client.setQueryData(key, left),
    onError: (error) => toast({ message: errorText(error), tone: 'problem' }),
  });
  if (!wishes.length) return null;
  return (
    <section aria-labelledby="wishes">
      <h3 id="wishes" className="text-sm font-semibold">
        Koper keeps in mind
      </h3>
      <ul className="mt-1.5 flex flex-col gap-1">
        {wishes.map(({ id: wishId, text }) => (
          <li
            key={wishId}
            className="flex min-h-9 items-center gap-2 rounded-md bg-mist py-1 pr-1.5 pl-3 text-sm"
          >
            <span className="min-w-0 flex-1">{text}</span>
            <IconButton
              size="sm"
              label={`Forget: ${text}`}
              title="Forget this"
              disabled={forget.isPending}
              onClick={() => forget.mutate(wishId)}
            >
              <XIcon weight="bold" />
            </IconButton>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BriefFoot() {
  const photo = usePlacePhoto(useTrip().doc.brief.destinations.value[0]);
  return (
    <>
      {photo?.credit && (
        <p className="mr-auto min-w-0 text-xs text-slate">Photo by {photo.credit}</p>
      )}
      <Button variant="quiet" onClick={closeDialog}>
        Cancel
      </Button>
      <Button type="submit" form={FORM}>
        Save details
      </Button>
    </>
  );
}

function BriefForm() {
  const { doc, live, edit, ledger } = useTrip();
  const { brief } = doc;
  const { value: dates } = brief.dates;
  const lengthOf = (d: typeof dates) =>
    d ? daysBetween(d.startDate, d.endDate) + 1 : doc.days.length || 3;
  const before = lengthOf(dates);
  // The dates of a booking file, to save with one click.
  const asked = useDesk((s) => (s.dialog?.kind === 'brief' ? s.dialog.dates : undefined)) ?? dates;
  const [form, setForm] = useState(() => ({
    title: brief.title.value,
    destinations: brief.destinations.value.join(', '),
    origin: brief.origin.value ?? '',
    startDate: asked?.startDate ?? '',
    days: lengthOf(asked),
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
    // Without a first day the length has nothing to count from.
    dates: !form.startDate && form.days !== before ? 'Choose the first day too' : undefined,
    budget: form.budget.trim() && !budget.ok ? 'Write an amount such as 8,5 juta' : undefined,
  };

  const { value: party } = brief.travelers;
  const people = form.adults + form.children + form.infants;
  const length = form.startDate ? form.days : 0;
  const values: Partial<BriefValues> = {
    // "4 days in Bali" counts along, unless the traveler is writing a name.
    title:
      length > 0 && form.title === brief.title.value
        ? titleForDays(form.title, length)
        : form.title.trim(),
    destinations: list(form.destinations),
    origin: form.origin.trim() || null,
    dates: form.startDate
      ? { startDate: form.startDate, endDate: addDays(form.startDate, form.days - 1) }
      : null,
    travelers: {
      adults: form.adults,
      children: form.children,
      infants: form.infants,
      // Who joins later was said for this group. Another number is said for the whole trip.
      ...(party.partly && people === countTravelers(doc) && { partly: party.partly }),
    },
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
      id={FORM}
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
      <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-3 sm:grid-cols-[minmax(0,1fr)_8.5rem_minmax(0,1fr)]">
        <WhenField
          start={form.startDate}
          days={form.days}
          min={today()}
          empty="No dates yet"
          clear="No dates"
          hint={assumed('dates')}
          error={errors.dates}
          onChange={(startDate) => set({ startDate })}
        />
        <CountField
          label="How long"
          unit="days"
          min={1}
          max={Math.max(MAX_SETUP_DAYS, before)}
          value={form.days}
          text={plural(form.days, 'day')}
          onChange={(days) => set({ days })}
        />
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
      <div className="grid gap-3 sm:grid-cols-2">
        <WhoField value={form} onChange={set} />
        <Field
          label="Budget for everyone"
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
        <Field label="Interests" hint={assumed('interests')} className="sm:col-span-2">
          {(p) => (
            <Input
              {...p}
              placeholder="Coffee, beaches, history"
              value={form.interests}
              onChange={(e) => set({ interests: e.target.value })}
            />
          )}
        </Field>
      </div>
      <Wishes />
      {preview?.status === 'error' && <Notice tone="stop">{preview.error.message}</Notice>}
      {(parked || outdated || (changed.includes('travelers') && ledger.projectedIdr > 0)) && (
        <Notice title="What this changes">
          <ul className="flex flex-col gap-0.5">
            {parked?.kind === 'PARKED' && (
              <li>
                {plural(parked.itemIds.length, 'stop')} outside the new dates{' '}
                {parked.itemIds.length === 1 ? 'moves' : 'move'} to Ideas. Nothing is deleted.
              </li>
            )}
            {outdated && <li>Flight fares were for the old details and need a new search.</li>}
            {changed.includes('travelers') && ledger.projectedIdr > 0 && (
              <li>Prices stay as they are. Check the ones that depend on how many of you go.</li>
            )}
          </ul>
        </Notice>
      )}
    </form>
  );
}

import { parseIdr, type ModePreference, type PublicStorySnapshot } from '@snaptrip/shared';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { intentText, useGate } from '../../app/session.js';
import { data, errorCode, errorText, queryClient } from '../../lib/data/client.js';
import { addDays, dateSpan, formatIdr, plural, shortIdr } from '../../lib/format.js';
import { useDraft } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { TripBar } from '../../ui/day.js';
import { Notice } from '../../ui/feedback.js';
import { CountField, Field, Input, Select, Textarea } from '../../ui/fields.js';
import { Dialog } from '../../ui/overlay.js';

export const MODE_LABELS: Record<ModePreference, string> = {
  AUTO: 'Best for each ride',
  DRIVE: 'Car or taxi',
  TRANSIT: 'Train and bus',
  TWO_WHEELER: 'Scooter or ojek',
  WALK: 'On foot',
  BICYCLE: 'Bicycle',
};
export const ORIGINS = [
  'Jakarta',
  'Bandung',
  'Surabaya',
  'Yogyakarta',
  'Semarang',
  'Medan',
  'Makassar',
  'Denpasar',
  'Bogor',
];

const COST_WAS = { actual: 'It cost', estimate: 'Estimated at', partial: 'At least' };

interface Draft {
  origin: string;
  startDate: string;
  adults: number;
  children: number;
  infants: number;
  budget: string;
  mode: ModePreference;
  note: string;
}
const EMPTY: Draft = {
  origin: '',
  startDate: '',
  adults: 2,
  children: 0,
  infants: 0,
  budget: '',
  mode: 'AUTO',
  note: '',
};
/** The cost of the trip in the short form travelers type, rounded to half a million. */
const budgetExample = (idr: number) =>
  `${(Math.max(1, Math.round(idr / 500_000)) / 2).toString().replace('.', ',')}jt`;
export const today = () => new Date().toLocaleDateString('en-CA');

/** Asks only what a copied plan cannot know, then starts adapting it. */
export function RemixSetup({
  story,
  open,
  onOpenChange,
}: {
  story: PublicStorySnapshot;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [stored, store] = useDraft(`draft:remix:${story.slug}`);
  const draft: Draft = { ...EMPTY, ...(stored && (JSON.parse(stored) as Partial<Draft>)) };
  const set = (patch: Partial<Draft>) => store(JSON.stringify({ ...draft, ...patch }));
  const [tried, setTried] = useState(false);
  // An amount is only wrong once it is finished.
  const [typing, setTyping] = useState(false);
  const gate = useGate();
  const navigate = useNavigate();

  const paying = draft.adults + draft.children;
  const people = paying + draft.infants;
  const budget = parseIdr(draft.budget, { travelers: people });
  const past = draft.startDate !== '' && draft.startDate < today();
  const errors = {
    origin: draft.origin.trim() ? undefined : 'Enter the city you leave from',
    startDate: !draft.startDate
      ? 'Choose the first day'
      : past
        ? 'Choose a day from today on'
        : undefined,
    budget:
      draft.budget.trim() && !budget.ok
        ? budget.reason === 'TOO_LARGE'
          ? 'That amount is too large'
          : 'Write an amount such as 5jt or 5.000.000'
        : budget.ok && budget.needsConfirmation && budget.suggestionIdr
          ? `That is only ${formatIdr(budget.amountIdr)}`
          : undefined,
  };
  const start = useMutation({
    mutationFn: (setup: Parameters<ReturnType<typeof data>['remix']['start']>[0]['setup']) =>
      data().remix.start({ slug: story.slug, setup }),
    onSuccess: ({ trip }) => {
      store('');
      queryClient.setQueryData(['trip', trip.id], trip);
      void queryClient.invalidateQueries({ queryKey: ['trips'] });
      void navigate(`/trip/${trip.id}`);
    },
  });
  const form = useRef<HTMLFormElement>(null);
  const submit = () => {
    if (start.isPending) return;
    setTried(true);
    if (errors.origin || errors.startDate || errors.budget) {
      requestAnimationFrame(() => {
        const first = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        first?.focus({ preventScroll: true });
        first?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
      return;
    }
    const setup = {
      origin: draft.origin.trim(),
      startDate: draft.startDate,
      travelers: { adults: draft.adults, children: draft.children, infants: draft.infants },
      targetBudgetIdr: budget.ok ? budget.amountIdr : null,
      transportPreference: draft.mode,
      note: draft.note.trim(),
    };
    gate(
      {
        ...intentText('remix'),
        action: { kind: 'remix', slug: story.slug, setup },
        returnTo: location.pathname,
      },
      () => start.mutate(setup),
    );
  };
  const startFresh = () => {
    const parts = [
      `${plural(story.durationDays, 'day')} in ${story.destinations.join(' and ')}`,
      `from ${draft.origin} for ${plural(people, 'person', 'people')}`,
      `starting ${draft.startDate}`,
      budget.ok && `max ${formatIdr(budget.amountIdr)}`,
      draft.note.trim(),
    ];
    sessionStorage.setItem('draft:prompt', parts.filter(Boolean).join(', '));
    void navigate('/');
  };

  const cost = story.costSummary;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Plan a similar trip"
      onOpenAutoFocus={(e) => {
        // A finger gets the whole form first, not a keyboard over half of it.
        if (matchMedia('(pointer: coarse)').matches) return;
        e.preventDefault();
        form.current?.querySelector<HTMLInputElement>('input')?.focus();
      }}
      footer={
        <>
          <p className="mr-auto text-sm text-slate max-md:hidden">
            You can change everything later
          </p>
          <Button variant="quiet" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button busy={start.isPending} onClick={submit} className="max-md:flex-1">
            Create my trip
          </Button>
        </>
      }
    >
      <form
        ref={form}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex flex-col gap-4"
      >
        <div className="rounded-lg bg-well px-3 py-2.5">
          <p className="font-semibold">{story.title}</p>
          <p className="text-sm text-slate">
            {story.destinations.join(', ')}, {plural(story.durationDays, 'day')}
          </p>
          <TripBar stops={story.days.map((d) => d.stops.length)} className="mt-2" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Leaving from" error={tried ? errors.origin : undefined}>
            {(p) => (
              <Input
                {...p}
                list="origins"
                autoComplete="address-level2"
                maxLength={100}
                placeholder="e.g. Jakarta"
                value={draft.origin}
                onChange={(e) => set({ origin: e.target.value })}
              />
            )}
          </Field>
          <datalist id="origins">
            {ORIGINS.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
          <Field
            label="First day"
            error={tried || past ? errors.startDate : undefined}
            hint={
              draft.startDate && !past
                ? dateSpan(draft.startDate, addDays(draft.startDate, story.durationDays - 1))
                : undefined
            }
          >
            {(p) => (
              <Input
                {...p}
                type="date"
                min={today()}
                value={draft.startDate}
                onChange={(e) => set({ startDate: e.target.value })}
              />
            )}
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <CountField
            label="Adults"
            min={1}
            max={9}
            value={draft.adults}
            onChange={(adults) => set({ adults })}
          />
          <CountField
            label="Children"
            min={0}
            max={8}
            value={draft.children}
            onChange={(children) => set({ children })}
          />
          <CountField
            label="Infants"
            min={0}
            max={4}
            value={draft.infants}
            onChange={(infants) => set({ infants })}
          />
        </div>
        <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
          <Field
            label="Budget for everyone"
            optional
            error={typing ? undefined : errors.budget}
            action={
              !typing && budget.ok && budget.needsConfirmation && budget.suggestionIdr ? (
                <Button
                  size="sm"
                  variant="soft"
                  onClick={() => set({ budget: formatIdr(budget.suggestionIdr!) })}
                >
                  Use {formatIdr(budget.suggestionIdr)}
                </Button>
              ) : undefined
            }
            hint={
              budget.ok
                ? budget.interpretation
                : cost
                  ? `${COST_WAS[cost.basis]} ${shortIdr(cost.perPersonIdr * paying)} for ${plural(paying, 'traveler')}${cost.byCategory.transport ? ', rides included' : ''}${draft.infants ? ', infants not included' : ''}`
                  : undefined
            }
          >
            {(p) => (
              <Input
                {...p}
                inputMode="text"
                placeholder={`e.g. ${budgetExample((cost?.perPersonIdr ?? 2_500_000) * paying)}`}
                value={draft.budget}
                onFocus={() => setTyping(true)}
                onBlur={() => setTyping(false)}
                onChange={(e) => set({ budget: e.target.value })}
              />
            )}
          </Field>
          <Field label="Getting around">
            {(p) => (
              <Select
                {...p}
                value={draft.mode}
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
        </div>
        <Field label="Anything to change?" optional>
          {(p) => (
            <Textarea
              {...p}
              maxLength={1000}
              rows={2}
              placeholder="e.g. fewer temples, one free afternoon"
              value={draft.note}
              onChange={(e) => set({ note: e.target.value })}
            />
          )}
        </Field>
        {start.isError &&
          (errorCode(start.error) === 'GONE' ? (
            <Notice
              tone="warn"
              role="alert"
              title="This trip was just taken offline"
              action={
                <Button size="sm" onClick={startFresh}>
                  Start a new trip
                </Button>
              }
            >
              You can still plan one with what you entered here.
            </Notice>
          ) : (
            <Notice tone="stop" role="alert">
              {errorText(start.error)}
            </Notice>
          ))}
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
          Create my trip
        </button>
      </form>
    </Dialog>
  );
}

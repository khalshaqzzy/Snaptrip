import { MAX_SETUP_DAYS, type ModePreference, type PublicStorySnapshot } from '@snaptrip/shared';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { askAfterRefusal, intentText, useGate } from '../../app/session.js';
import {
  data,
  errorCode,
  errorSentence,
  newId,
  persist,
  queryClient,
} from '../../lib/data/client.js';
import { plural, shortIdr } from '../../lib/format.js';
import { useDraft } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { TripBar } from '../../ui/day.js';
import { Notice } from '../../ui/feedback.js';
import { Field, Input, Select, Textarea } from '../../ui/fields.js';
import { Dialog } from '../../ui/overlay.js';
import { WhenField } from '../../ui/when.js';
import { WhoField } from '../../ui/who.js';
import { BudgetField } from '../new/budget.js';
import { budgetOf, keepDraft } from '../new/draft.js';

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
  const gate = useGate();
  const navigate = useNavigate();

  const paying = draft.adults + draft.children;
  const people = paying + draft.infants;
  const budget = budgetOf(draft.budget, people);
  const past = draft.startDate !== '' && draft.startDate < today();
  const errors = {
    origin: draft.origin.trim() ? undefined : 'Enter the city you leave from',
    startDate: !draft.startDate
      ? 'Choose the first day'
      : past
        ? 'Choose a day from today on'
        : undefined,
    budget: budget.error,
  };
  // The same choices sent again after an error lead to the copy that was already made.
  const attempt = useRef({ key: '', id: '' });
  const start = useMutation({
    mutationFn: (setup: Parameters<ReturnType<typeof data>['remix']['start']>[0]['setup']) => {
      const key = JSON.stringify(setup);
      if (attempt.current.key !== key) attempt.current = { key, id: newId('copy') };
      const clientRequestId = attempt.current.id;
      return persist(() => data().remix.start({ slug: story.slug, setup, clientRequestId }));
    },
    onSuccess: ({ trip }) => {
      attempt.current = { key: '', id: '' };
      store('');
      queryClient.setQueryData(['trip', trip.id], trip);
      void queryClient.invalidateQueries({ queryKey: ['trips'] });
      void navigate(`/trip/${trip.id}`, { viewTransition: true });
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
      targetBudgetIdr: budget.idr,
      transportPreference: draft.mode,
      note: draft.note.trim(),
    };
    const wish = {
      ...intentText('remix'),
      action: { kind: 'remix' as const, slug: story.slug, setup },
      returnTo: location.pathname,
    };
    gate(wish, () => start.mutate(setup, { onError: (error) => askAfterRefusal(error, wish) }));
  };
  const startFresh = () => {
    keepDraft({
      where: story.destinations[0]!,
      days: Math.min(MAX_SETUP_DAYS, story.durationDays),
      startDate: draft.startDate,
      adults: draft.adults,
      children: draft.children,
      infants: draft.infants,
      origin: draft.origin,
      budget: draft.budget,
      mode: draft.mode,
      note: draft.note,
    });
    void navigate('/new');
  };

  const cost = story.costSummary;
  return (
    <Dialog
      open={open}
      // The copy is on its way, and the page goes to it as soon as it is there.
      onOpenChange={(next) => (next || !start.isPending) && onOpenChange(next)}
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
          <Button variant="quiet" disabled={start.isPending} onClick={() => onOpenChange(false)}>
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
          <WhenField
            start={draft.startDate}
            days={story.durationDays}
            min={today()}
            empty="Choose dates"
            error={tried || past ? errors.startDate : undefined}
            onChange={(startDate) => set({ startDate })}
          />
        </div>
        <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
          <WhoField value={draft} onChange={set} />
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
        <BudgetField
          value={draft.budget}
          people={people}
          hint={
            cost
              ? `${COST_WAS[cost.basis]} ${shortIdr(cost.perPersonIdr * paying)} for ${plural(paying, 'traveler')}${cost.byCategory.flight ? '' : ', flights not included'}${cost.byCategory.transport ? ', rides included' : ''}${draft.infants ? ', infants not included' : ''}`
              : undefined
          }
          placeholder={`e.g. ${budgetExample((cost?.perPersonIdr ?? 2_500_000) * paying)}`}
          onChange={(next) => set({ budget: next })}
        />
        <Field label="Anything to change?">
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
          errorCode(start.error) !== 'UNAUTHORIZED' &&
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
              {errorSentence(start.error)}
            </Notice>
          ))}
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
          Create my trip
        </button>
      </form>
    </Dialog>
  );
}

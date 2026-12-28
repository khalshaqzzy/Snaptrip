import {
  countryIn,
  dayIn,
  MAX_SETUP_DAYS,
  monthIn,
  parseIdr,
  parseTripPrompt,
  placeName,
  wishesIn,
  type ModePreference,
  type TripSetup,
} from '@snaptrip/shared';
import { formatIdr } from '../../lib/format.js';
import { useDraft } from '../../lib/hooks.js';

/** The form as it was typed, kept in this tab until the trip is made. */
export interface Draft {
  where: string;
  /** What a sentence said when it named only a country. */
  country: string;
  startDate: string;
  /** Roughly when, so the calendar opens there. */
  around: string;
  days: number;
  adults: number;
  children: number;
  infants: number;
  origin: string;
  budget: string;
  likes: string[];
  pace: NonNullable<TripSetup['pace']>;
  mode: ModePreference;
  note: string;
}
const EMPTY: Draft = {
  where: '',
  country: '',
  startDate: '',
  around: '',
  days: 4,
  adults: 2,
  children: 0,
  infants: 0,
  origin: '',
  budget: '',
  likes: [],
  pace: 'balanced',
  mode: 'AUTO',
  note: '',
};
export const DRAFT_KEY = 'draft:new-trip';

export function useNewTrip() {
  const [stored, store] = useDraft(DRAFT_KEY);
  const draft: Draft = { ...EMPTY, ...(stored && (JSON.parse(stored) as Partial<Draft>)) };
  return {
    draft,
    set: (patch: Partial<Draft>) => store(JSON.stringify({ ...draft, ...patch })),
    /** The page keeps what it shows, because it is still on screen while the trip opens. */
    clear: () => sessionStorage.removeItem(DRAFT_KEY),
  };
}

/** Fills in the form from somewhere else, before going to it. */
export const keepDraft = (draft: Partial<Draft>) =>
  sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));

/** What a sentence says, put in the fields. The rest of it becomes the note. */
export function draftFromPrompt(prompt: string): Partial<Draft> {
  const said = parseTripPrompt(prompt);
  const startDate = said.dates?.startDate ?? dayIn(prompt, Date.now());
  const country = said.destination ? null : countryIn(prompt);
  const month = startDate ? null : monthIn(prompt);
  return {
    ...(said.destination && { where: said.destination }),
    ...(country && { country: country.name }),
    ...(startDate ? { startDate } : said.around && { around: said.around }),
    ...(said.days && { days: Math.min(MAX_SETUP_DAYS, said.days) }),
    ...said.party,
    ...(said.origin && { origin: said.origin }),
    ...(said.budgetIdr && { budget: formatIdr(said.budgetIdr) }),
    note:
      said.destination || country
        ? [
            month,
            // The form stops at the longest trip, so what was asked for is kept in words.
            said.tooLong && `${said.tooLong} days in all`,
            wishesIn(month ? prompt.replace(month, ' ') : prompt),
          ]
            .filter(Boolean)
            .join(', ')
        : prompt,
  };
}

export const peopleIn = (d: Pick<Draft, 'adults' | 'children' | 'infants'>) =>
  d.adults + d.children + d.infants;

export function budgetOf(text: string, travelers: number) {
  const budget = parseIdr(text, { travelers });
  const suggestion =
    budget.ok && budget.needsConfirmation && budget.suggestionIdr ? budget.suggestionIdr : null;
  const error = !text.trim()
    ? undefined
    : !budget.ok
      ? budget.reason === 'TOO_LARGE'
        ? 'That amount is too large'
        : 'Write an amount such as 5jt or 5.000.000'
      : suggestion
        ? `That is only ${formatIdr(budget.amountIdr)}`
        : undefined;
  return { idr: budget.ok ? budget.amountIdr : null, suggestion, error };
}

export function setupOf(draft: Draft): TripSetup {
  return {
    destination: placeName(draft.where),
    days: draft.days,
    startDate: draft.startDate || null,
    travelers: { adults: draft.adults, children: draft.children, infants: draft.infants },
    origin: placeName(draft.origin) || null,
    targetBudgetIdr: budgetOf(draft.budget, peopleIn(draft)).idr,
    interests: draft.likes,
    // The middle one is what everyone gets, so it says nothing about this traveler.
    pace: draft.pace === 'balanced' ? null : draft.pace,
    transportPreference: draft.mode,
    note: draft.note.trim(),
  };
}

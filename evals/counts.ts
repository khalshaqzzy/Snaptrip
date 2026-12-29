import type { Record_ } from './transcript.ts';

/** Why a model was asked without tools. */
export interface Untooled {
  /** The server ended the work: no time or steps were left, or Koper went in circles. */
  forced: number;
  /** The answer named an amount that is not in the plan, so it was written again. */
  corrected: number;
}

/** A proposal ends a turn too. Then the traveler is asked, and nothing was cut short. */
export function untooled({ models }: Pick<Record_, 'models'>): Untooled {
  const asked = models.filter((m) => !m.research);
  const found: Untooled = { forced: 0, corrected: 0 };
  asked.forEach((model, i) => {
    if (model.mayCall) return;
    const before = asked[i - 1];
    if (before && !before.calls?.length && before.text && before.finish === 'STOP') {
      found.corrected += 1;
    } else if (!(model.answers ?? []).some((a) => /WAITING:|The proposal does/.test(a))) {
      found.forced += 1;
    }
  });
  return found;
}

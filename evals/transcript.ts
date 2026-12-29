import type { Doc } from './kit.ts';
import type { Lib, Played, PlayedRun, Scenario } from './scenario.ts';

/** A finished conversation as `run.ts` writes it. */
export interface Record_ {
  scenario: string;
  trial: number;
  version: string;
  commit: string;
  usd: number;
  ms: number;
  notes: Record<string, any>;
  turns: Played[];
  models: import('./world.ts').ModelCall[];
  logs: string[];
}

const rupiah = (idr: number) => `Rp${Math.round(idr).toLocaleString('id-ID')}`;

/** The plan as lines of text, the same for both versions. */
export function outline(doc: Doc, lib: Lib): string {
  const items = Object.values<any>(doc.items);
  const line = (i: any) => {
    const price = lib.priceOf(doc, i);
    const flight = i.type === 'flight' ? ` (to ${i.endTime})` : '';
    const nights = i.type === 'stay' ? ` (${i.startDate} to ${i.endDate})` : '';
    return `  ${i.startTime ?? '--:--'} ${i.type}: ${i.label}${flight}${nights}${i.durationMin && i.type !== 'stay' ? `, ${i.durationMin} min` : ''}${price ? `, ${rupiah(price)}` : ''}${i.notes ? ` | note: ${i.notes}` : ''}`;
  };
  const { travelers, targetBudgetIdr, destinations } = doc.brief;
  const byTime = (a: any, b: any) => (a.startTime ?? '99').localeCompare(b.startTime ?? '99');
  const ideas = items.filter((i) => !i.dayId);
  return [
    `${destinations.value.join(', ') || 'no destination'}; ${travelers.value.adults} adults, ${travelers.value.children} children; budget ${targetBudgetIdr.value ? rupiah(targetBudgetIdr.value) : 'open'}; plan costs ${rupiah(lib.total(doc))}`,
    ...doc.days.flatMap((d: any, n: number) => [
      `Day ${n + 1}, ${new Date(d.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}`,
      ...items
        .filter((i) => i.dayId === d.id)
        .sort(byTime)
        .map(line),
    ]),
    ...(ideas.length ? ['Ideas, not planned', ...ideas.map(line)] : []),
  ].join('\n');
}

/** Formatting would tell a judge which version it reads. */
const plain = (text: string) =>
  text
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/gm, '- ')
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    .trim();

function spoken(run: PlayedRun): string[] {
  const receipt = run.proposal?.receipt;
  return [
    ...run.commentary.map((c) => `KOPER (while working): ${plain(c)}`),
    ...(run.text || run.headline
      ? [
          `KOPER: ${plain([run.headline, run.text].filter((t, i, all) => t && !all[1 - i]?.includes(t)).join('\n'))}`,
        ]
      : []),
    ...(run.question ?? []).map(
      (q) =>
        `KOPER ASKS: ${plain(q.text)}\n${q.choices.map((c) => `  ( ) ${plain(c)}`).join('\n')}`,
    ),
    ...(receipt
      ? [
          `KOPER PROPOSES AND WAITS: ${receipt.changes.map((c: any) => `${c.action} ${c.label}`).join('; ')}`,
          `THE TRAVELER ${run.proposal!.decision === 'approve' ? 'SAID YES' : 'SAID NO'}`,
        ]
      : []),
    ...(run.suggestions.length ? [`BUTTONS: ${run.suggestions.join(' | ')}`] : []),
    ...(run.error ? [`ERROR ON THE PAGE: ${run.error}`] : []),
  ];
}

export function transcript(scenario: Scenario, { turns, notes }: Record_, lib: Lib): string {
  const parts = [`THE PLAN AT THE START\n${outline(turns[0]!.before, lib)}`];
  for (const [n, turn] of turns.entries()) {
    const last = turns[n - 1]?.after;
    if (last && lib.changed(last, turn.before)) {
      parts.push(
        `(Between the messages the traveler changed the plan by hand.${notes.undone && scenario.id === 7 && n === 2 ? ' They took back the last change of Koper.' : ''} It is now:)\n${outline(turn.before, lib)}`,
      );
    }
    parts.push(
      [
        `--- MESSAGE ${n + 1} ---`,
        ...turn.runs.flatMap((run) => [
          `TRAVELER${run.joined ? ' (while Koper works)' : ''}: ${run.prompt}`,
          ...spoken(run),
        ]),
        ...(turn.undone ? ['(The traveler took this change back.)'] : []),
        lib.changed(turn.before, turn.after)
          ? `THE PLAN AFTER IT\n${outline(turn.after, lib)}`
          : '(The plan did not change.)',
      ].join('\n'),
    );
  }
  return parts.join('\n\n');
}

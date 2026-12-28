import type { RunEvent } from '@snaptrip/shared';
import type { Db } from '../core/db.js';
import type { Turn } from '../runs/turn.js';
import { quote } from './plan-view.js';
import { FIRST_STEP } from './progress.js';

const TURNS = 6;
const LONGEST = 700;
type Data<T extends RunEvent['type']> = Extract<RunEvent, { type: T }>['data'];

/** The last messages of a trip, as the traveler saw them and with what became of them. */
export class History {
  constructor(private readonly db: Db) {}

  /** Whether the message before this one was a first draft that the traveler cut short. */
  async leftOpen(turn: Turn): Promise<boolean> {
    const run = await this.db
      .selectFrom('agent_runs')
      .select(['id', 'status', 'undone'])
      .where('trip_id', '=', turn.tripId)
      .where('id', '<>', turn.id)
      .orderBy('seq', 'desc')
      .limit(1)
      .executeTakeFirst();
    if (run?.status !== 'stopped' || run.undone) return false;
    const plan = await this.db
      .selectFrom('run_events')
      .select('data')
      .where('run_id', '=', run.id)
      .where('type', '=', 'plan')
      .orderBy('seq', 'desc')
      .limit(1)
      .executeTakeFirst();
    return (plan?.data as Data<'plan'> | undefined)?.steps[0]?.label === FIRST_STEP;
  }

  /** Plain lines instead of a chat: the reasoning that belongs to old answers is not kept. */
  async before(turn: Turn): Promise<string[]> {
    const runs = await this.db
      .selectFrom('agent_runs')
      .select(['id', 'prompt', 'status', 'undone'])
      .where('trip_id', '=', turn.tripId)
      .where('id', '<>', turn.id)
      .where('ended_at', 'is not', null)
      .orderBy('seq', 'desc')
      .limit(TURNS)
      .execute();
    if (!runs.length) return [];
    const ids = runs.map((run) => run.id);
    const [events, proposals] = await Promise.all([
      this.db
        .selectFrom('run_events')
        .select(['run_id', 'type', 'data'])
        .where('run_id', 'in', ids)
        .where('type', 'in', ['text.delta', 'ask_user', 'run.finished', 'run.error'])
        .orderBy('run_id')
        .orderBy('seq')
        .execute(),
      this.db
        .selectFrom('approvals')
        .select(['run_id', 'status'])
        .where('run_id', 'in', ids)
        .execute(),
    ]);
    return runs.reverse().flatMap((run) => {
      const said: string[] = [];
      for (const { type, data } of events.filter((event) => event.run_id === run.id)) {
        if (type === 'text.delta') said.push((data as Data<'text.delta'>).text);
        if (type === 'ask_user') {
          const { question, choices } = data as Data<'ask_user'>;
          said.push(`${question} (${choices.map((c) => c.label).join(' / ')})`);
        }
        if (type === 'run.finished') said.unshift((data as Data<'run.finished'>).message ?? '');
        if (type === 'run.error') said.push((data as Data<'run.error'>).error.message);
      }
      const later = [
        ...(run.status === 'completed' ? [] : [`this answer was ${run.status}`]),
        ...(run.undone ? ['the traveler took these changes back'] : []),
        ...proposals
          .filter((p) => p.run_id === run.id)
          .map(
            (p) =>
              ({
                approved: 'the traveler approved the proposal',
                rejected: 'the traveler declined the proposal',
                pending: 'the proposal still waits for an answer',
                expired: 'the proposal is no longer open',
                stale: 'the proposal is no longer open',
              })[p.status],
          ),
      ];
      const answer = said.filter(Boolean).join(' ').slice(0, LONGEST);
      return [
        `Traveler: ${quote(run.prompt.slice(0, LONGEST))}`,
        `You: ${quote(answer)}${later.length ? ` (${later.join('; ')})` : ''}`,
      ];
    });
  }
}

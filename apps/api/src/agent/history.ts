import type { RunEvent, TripDocument } from '@snaptrip/shared';
import type { ChatMessage } from '../ai/chat-model.js';
import type { Db } from '../core/db.js';
import type { ShortNames, StoredMessage, StoredWish, Trials } from '../runs/transcript.js';
import type { Turn } from '../runs/turn.js';
import { FIRST_STEP } from './progress.js';

/** So many messages of a trip are remembered at all. */
const RUNS = 30;
/** Of the last ones Koper also sees what it did. The rest keeps the words. */
const IN_FULL = 4;
/** About 120,000 tokens. Before that, older messages lose what was done, then their middle. */
const MOST_CHARS = 420_000;
const WORDS = 4_000;

type Data<T extends RunEvent['type']> = Extract<RunEvent, { type: T }>['data'];

/** A plan that is kept from before an earlier message. */
export interface EarlierPlan {
  runId: string;
  prompt: string;
  doc: TripDocument;
}

export interface Memory {
  /** The conversation so far, as it goes back to the model. */
  messages: ChatMessage[];
  wishes: StoredWish[];
  names: ShortNames | null;
  /** Changes that were tried lately and not saved. */
  trials: Trials;
  /** The plans before the last messages, oldest first. */
  plans: EarlierPlan[];
}

interface Row {
  id: string;
  prompt: string;
  status: string;
  undone: unknown;
  transcript: StoredMessage[] | null;
  trials: Trials | null;
  turn_start: TripDocument | null;
}

/** What Koper still knows about a trip when a new message comes (ADR 0014). */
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

  async of(turn: Turn): Promise<Memory> {
    const [trip, found] = await Promise.all([
      this.db
        .selectFrom('trips')
        .select(['wishes', 'short_names'])
        .where('id', '=', turn.tripId)
        .executeTakeFirst(),
      this.db
        .selectFrom('agent_runs')
        .select(['id', 'prompt', 'status', 'undone', 'transcript', 'trials', 'turn_start'])
        .where('trip_id', '=', turn.tripId)
        .where('id', '<>', turn.id)
        .where('ended_at', 'is not', null)
        .orderBy('seq', 'desc')
        .limit(RUNS)
        .execute(),
    ]);
    const rows: Row[] = found.reverse();
    return {
      messages: await this.messages(rows),
      wishes: trip?.wishes ?? [],
      names: trip?.short_names ?? null,
      // Each run hands on what it got and did not use.
      trials: rows.findLast((row) => row.trials)?.trials ?? {},
      plans: rows.flatMap(({ id, prompt, turn_start: doc }) =>
        doc ? [{ runId: id, prompt, doc }] : [],
      ),
    };
  }

  private async messages(rows: Row[]): Promise<ChatMessage[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const [events, proposals] = await Promise.all([
      this.db
        .selectFrom('run_events')
        .select(['run_id', 'type', 'data'])
        .where('run_id', 'in', ids)
        .where('type', 'in', [
          'answer.started',
          'text.delta',
          'ask_user',
          'questions',
          'steering',
          'run.finished',
          'run.error',
        ])
        .orderBy('run_id')
        .orderBy('seq')
        .execute(),
      this.db
        .selectFrom('approvals')
        .select(['run_id', 'status'])
        .where('run_id', 'in', ids)
        .execute(),
    ]);
    // What was done is dropped for several messages at once. Dropping a little each time would
    // change the beginning of every conversation, and nothing of it could be cached.
    const full = Math.floor(Math.max(0, rows.length - IN_FULL) / IN_FULL) * IN_FULL;
    let room = MOST_CHARS;
    const turns = rows.map((row, i): ChatMessage[] => {
      const own = events.filter((event) => event.run_id === row.id);
      const fate = fateOf(
        row,
        proposals.filter((p) => p.run_id === row.id).map((p) => p.status),
      );
      const words = said(own);
      const joined = own.flatMap(({ type, data }) =>
        type === 'steering' && (data as Data<'steering'>).state === 'read'
          ? [(data as Data<'steering'>).prompt]
          : [],
      );
      const after: ChatMessage[] = fate.length
        ? [{ role: 'user', content: `(What became of this: ${fate.join('; ')}.)` }]
        : [];
      const whole = i >= full && row.transcript?.length ? toMessages(row.transcript, row.id) : null;
      return [
        { role: 'user', content: row.prompt },
        ...(whole ?? joined.map((prompt): ChatMessage => ({ role: 'user', content: prompt }))),
        ...(words && !(whole && endsItself(row.transcript!))
          ? [{ role: 'assistant' as const, content: words }]
          : []),
        ...after,
      ];
    });
    // The newest first: they matter most when there is no room for all.
    const kept: ChatMessage[][] = [];
    for (const turn of turns.reverse()) {
      room -= JSON.stringify(turn).length;
      if (room < 0) break;
      kept.unshift(turn);
    }
    return kept.flat();
  }
}

/** Whether the last words are in it: an answer, or a question to the traveler. */
const endsItself = (transcript: StoredMessage[]) => {
  const last = transcript.at(-1);
  if (last?.role === 'model') return !last.calls?.length;
  return last?.role === 'tool' && last.results.some(({ did }) => did.startsWith('Asked.'));
};

/** Real calls and their answers. Vertex AI wants signatures only for those of the turn under way. */
function toMessages(stored: StoredMessage[], runId: string): ChatMessage[] {
  let count = 0;
  let open: string[] = [];
  return stored.flatMap((message): ChatMessage[] => {
    if (message.role === 'user') return [{ role: 'user', content: message.text }];
    if (message.role === 'tool') {
      return message.results.map(({ name, did }, i) => ({
        role: 'tool',
        tool_call_id: open[i] ?? `${runId}-lost`,
        modelId: false,
        name,
        content: did,
      }));
    }
    const calls = message.calls ?? [];
    open = calls.map(() => `${runId}-${++count}`);
    return [
      {
        role: 'assistant',
        content: message.text,
        ...(calls.length && {
          tool_calls: calls.map(({ name, args }, i) => ({
            id: open[i]!,
            modelId: false,
            type: 'function' as const,
            function: { name, arguments: JSON.stringify(args) },
          })),
        }),
      },
    ];
  });
}

/** What the traveler read at the end of a run. */
function said(events: { type: RunEvent['type']; data: unknown }[]): string {
  const words: string[] = [];
  for (const { type, data } of events) {
    if (type === 'answer.started') words.length = 0;
    if (type === 'text.delta') words.push((data as Data<'text.delta'>).text);
    if (type === 'ask_user') {
      const { question, choices } = data as Data<'ask_user'>;
      words.push(`${question} (${choices.map((c) => c.label).join(' / ')})`);
    }
    if (type === 'questions') {
      const { intro, questions } = data as Data<'questions'>;
      if (intro) words.push(intro);
      for (const { question, choices } of questions) {
        words.push(`${question} (${choices.map((c) => c.label).join(' / ')})`);
      }
    }
    if (type === 'run.finished') words.unshift((data as Data<'run.finished'>).message ?? '');
    if (type === 'run.error') words.push((data as Data<'run.error'>).error.message);
  }
  return words.filter(Boolean).join('\n\n').slice(0, WORDS);
}

/** Without this Koper would believe in changes that no longer exist. */
function fateOf(row: Row, proposals: string[]): string[] {
  return [
    ...(row.status === 'completed' ? [] : [`this answer was ${row.status} before its end`]),
    ...(row.undone ? ['the traveler took all changes of this message back'] : []),
    ...proposals.map(
      (status) =>
        ({
          approved: 'the traveler approved the proposal, so it is in the plan',
          rejected: 'the traveler declined the proposal, so nothing of it is in the plan',
          pending: 'the proposal still waits for an answer and is not in the plan',
        })[status] ?? 'the proposal was never answered and is not in the plan',
    ),
  ];
}

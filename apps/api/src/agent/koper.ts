import {
  parseTripPrompt,
  SnaptripError,
  type RemixOrigin,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { unavailable, type ChatMessage, type ChatModel, type ToolCall } from '../ai/chat-model.js';
import type { Config } from '../config.js';
import { Keyed } from '../core/crypto.js';
import { Agent, type Finished } from '../runs/agent.js';
import type { Turn } from '../runs/turn.js';
import { unfounded, without } from './amounts.js';
import { draftHeadline, isIndonesian, nextSteps, readAnswer } from './answer.js';
import { freeDays, todayOf } from './changes.js';
import type { History } from './history.js';
import { dayOfWeek, moneyForModel, quote, stopForModel } from './plan-view.js';
import { isEmpty } from './progress.js';
import {
  correct,
  CUT_OFF,
  FINAL_ROUND,
  repair,
  REPEATED,
  SYSTEM_PROMPT,
  unplanned,
} from './prompt.js';
import { Toolbox, type Services } from './toolbox.js';
import { isTool, READS, TOOL_SPECS } from './tools.js';

const MOST_ROUNDS = 12;
const MOST_REPAIRS = 2;
const MOST_CUTS = 2;
const MOST_REPEATS = 3;
const AT_ONCE = 4;
/** After this Koper has to answer with what it has. The run itself ends later, by force. */
const WORK_MS = 3.5 * 60_000;
/** A first plan of ten days or more takes longer than any other message. */
const DRAFT_MS = 5 * 60_000;
/** What it thinks counts as well. */
const ROUND_TOKENS = 24_000;
const ANSWER_TOKENS = 10_000;
/** Coalesce thought summary deltas so PostgreSQL run_events stays lean during long runs. */
const THOUGHT_FLUSH_MS = 400;
const THOUGHT_FLUSH_CHARS = 180;
const THOUGHT_MIN_BREAK_CHARS = 60;
const THOUGHT_CHUNK_MAX = 4_000;
const THOUGHT_RUN_CAP = 12_000;

/**
 * One loop: the model asks for tools, gets their answers, and goes on until it writes to the
 * traveler. Nothing decides beforehand what kind of message it is. What the model may not do is
 * enforced where it happens, and what it says about the plan is checked before it is sent (ADR 0009).
 */
export class Koper extends Agent {
  private readonly keyed: Keyed;

  constructor(
    config: Config,
    private readonly model: ChatModel,
    private readonly history: History,
    private readonly services: Services,
  ) {
    super();
    this.keyed = new Keyed(config.sessionSecret);
  }

  async work(turn: Turn): Promise<Finished> {
    if (!this.model.ready) throw unavailable();
    const { doc: start, remix } = await turn.current();
    const unfinished = await this.history.leftOpen(turn);
    const tools = new Toolbox(turn, this.services, start, unfinished);
    await tools.progress.begin();
    const isDraft = isEmpty(start) && tools.progress.announced;
    if (turn.kind === 'remix') await tools.placeCopies();
    const messages: ChatMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: await this.opening(turn, tools, start, remix, unfinished) },
    ];
    let answer: string;
    try {
      answer = await this.loop(turn, tools, messages, isDraft);
    } catch (error) {
      if (isDraft && !turn.signal.aborted) await this.keepFacts(turn, tools);
      throw error;
    }
    return this.finish(turn, tools, start, await this.checked(turn, start, messages, answer));
  }

  /** Without the model a new trip still gets the facts of its first sentence, to go on with by hand. */
  private async keepFacts(turn: Turn, tools: Toolbox): Promise<void> {
    if ((await turn.current()).doc.brief.destinations.value.length) return;
    const said = parseTripPrompt(turn.prompt, this.services.runtime.now().getTime());
    if (!said.destination) return;
    const facts = {
      destination: said.destination,
      ...(said.others.length && { and_then: said.others.slice(0, 3) }),
      ...(said.origin && { origin: said.origin }),
      ...(said.dates && { start_date: said.dates.startDate }),
      ...(said.days && { days: said.days }),
      ...said.party,
      ...(said.budgetIdr && { budget_idr: said.budgetIdr }),
    };
    const change = { do: 'set_trip', ...facts, stated: Object.keys(facts) };
    await tools
      .run('edit_trip', JSON.stringify({ changes: [change] }))
      // What went wrong before is what the traveler has to hear.
      .catch((error: unknown) =>
        this.services.log.warn('facts not kept', { run: turn.id, reason: String(error) }),
      );
  }

  private async loop(
    turn: Turn,
    tools: Toolbox,
    messages: ChatMessage[],
    isDraft: boolean,
  ): Promise<string> {
    const late = performance.now() + (isDraft ? DRAFT_MS : WORK_MS);
    const seen = new Set<string>();
    const thoughts = new ThoughtRelay(turn);
    let [repairs, cuts, repeats] = [0, 0, 0];
    let unfilled = Infinity;
    for (let round = 1; ; round++) {
      const forced =
        round >= MOST_ROUNDS ||
        performance.now() > late ||
        cuts >= MOST_CUTS ||
        repeats >= MOST_REPEATS;
      if (forced) messages.push({ role: 'user', content: FINAL_ROUND });
      const last = forced || turn.held;
      const { message, finish } = await this.ask(turn, messages, !last, thoughts);
      if (finish === 'content_filter') {
        throw new SnaptripError('VALIDATION', 'Koper cannot help with this. Try other words');
      }
      if (last) {
        messages.push(message);
        return message.content;
      }
      if (finish === 'length') {
        // What was cut off is not sent back either: half a call is not a valid message.
        cuts += 1;
        messages.push({ role: 'user', content: CUT_OFF });
        continue;
      }
      messages.push(message);
      if (message.tool_calls) {
        const results = await this.runCalls(turn, tools, message.tool_calls, seen);
        messages.push(...results.messages);
        repeats += results.repeats;
        if (tools.asked) return '';
        continue;
      }
      if (tools.edited && repairs < MOST_REPAIRS) {
        const problems = await tools.newProblems();
        if (problems.length) {
          repairs += 1;
          messages.push({ role: 'user', content: repair(problems) });
          continue;
        }
      }
      if (isDraft) {
        // An empty day in a first plan reads as if the place had nothing to see. As long as every
        // answer fills some of them, the rest is asked for as well.
        const empty = freeDays((await turn.current()).doc);
        if (empty.length && empty.length < unfilled) {
          unfilled = empty.length;
          messages.push({ role: 'user', content: unplanned(empty) });
          continue;
        }
      }
      return message.content;
    }
  }

  private async ask(
    turn: Turn,
    messages: ChatMessage[],
    mayCall: boolean,
    thoughts?: ThoughtRelay,
  ) {
    thoughts?.nextRound();
    try {
      const answer = await this.model.ask({
        messages,
        tools: TOOL_SPECS,
        mayCall,
        maxTokens: mayCall ? ROUND_TOKENS : ANSWER_TOKENS,
        userTag: this.keyed.hash('model', turn.ownerId),
        signal: turn.signal,
        ...(thoughts && { onThought: (delta, reset) => thoughts.push(delta, reset) }),
        onRetry: (data) => turn.emit({ type: 'retrying', data }),
      });
      await thoughts?.flush();
      turn.tokens.input += answer.usage.input;
      turn.tokens.output += answer.usage.output;
      return answer;
    } finally {
      thoughts?.clearPending();
    }
  }

  /** Amounts come from the plan. One that does not is put right, or else left out. */
  private async checked(
    turn: Turn,
    before: TripDocument,
    messages: ChatMessage[],
    answer: string,
  ): Promise<string> {
    const read = messages.flatMap((m) =>
      m.role === 'user' || m.role === 'tool' ? [m.content] : [],
    );
    const wrongIn = async (text: string) =>
      unfounded(text, { before, now: (await turn.current()).doc, read });
    const wrong = await wrongIn(answer);
    if (!wrong.length) return answer;
    const { doc } = await turn.current();
    try {
      const { message } = await this.ask(
        turn,
        [...messages, { role: 'user', content: correct(wrong, moneyForModel(doc)) }],
        false,
      );
      if (message.content.trim()) answer = message.content;
    } catch (error) {
      if (turn.signal.aborted) throw error;
    }
    const still = await wrongIn(answer);
    if (still.length) {
      this.services.log.warn('amounts left out', { run: turn.id, count: still.length });
    }
    return without(answer, still);
  }

  /** Lookups run next to each other, changes one after the other. Every call gets its answer. */
  private async runCalls(
    turn: Turn,
    tools: Toolbox,
    calls: ToolCall[],
    seen: Set<string>,
  ): Promise<{ messages: ChatMessage[]; repeats: number }> {
    const answers = new Map<ToolCall, string>();
    let repeats = 0;
    const one = async (call: ToolCall) => {
      const { name, arguments: given } = call.function;
      if (tools.asked || turn.held) return void answers.set(call, 'Not run: your turn is ending.');
      const key = `${name} ${given}`;
      if (seen.has(key) && name !== 'read_trip') {
        repeats += 1;
        return void answers.set(call, REPEATED);
      }
      seen.add(key);
      const { news } = tools;
      answers.set(call, await tools.run(name, given));
      // The plan is another one now, so the same question can have another answer.
      if (tools.news !== news) seen.clear();
    };
    const isRead = ({ function: { name } }: ToolCall) => isTool(name) && READS.has(name);
    for (let i = 0; i < calls.length;) {
      const group = [calls[i]!];
      while (
        isRead(group[0]!) &&
        group.length < AT_ONCE &&
        calls[i + group.length] &&
        isRead(calls[i + group.length]!)
      ) {
        group.push(calls[i + group.length]!);
      }
      await Promise.all(group.map(one));
      i += group.length;
    }
    return {
      repeats,
      messages: calls.map((call) => ({
        role: 'tool',
        tool_call_id: call.id,
        ...(call.modelId !== undefined && { modelId: call.modelId }),
        name: call.function.name,
        content: answers.get(call)!,
      })),
    };
  }

  /** Everything about this trip and this message. The instructions before it never change. */
  private async opening(
    turn: Turn,
    tools: Toolbox,
    start: TripDocument,
    remix: RemixOrigin | null,
    unfinished: boolean,
  ): Promise<string> {
    const [earlier, plan] = await Promise.all([
      this.history.before(turn),
      isEmpty(start) ? tools.overview() : this.lookedAt(turn, tools),
    ]);
    const today = todayOf(this.services.runtime.iso());
    const free = unfinished ? freeDays(start) : [];
    const { scope } = turn;
    const item = scope?.itemId ? start.items[scope.itemId] : undefined;
    const day = start.days.findIndex((d) => d.id === scope?.dayId) + 1;
    const about = [
      ...(item ? [`stop ${tools.names.stop(item.id)}`] : []),
      ...(day && !item ? [`Day ${day}`] : []),
    ];
    return [
      `Today is ${dayOfWeek(today)} ${today}.`,
      `<plan>\n${plan}\n</plan>`,
      ...(earlier.length ? [`<earlier_messages>\n${earlier.join('\n')}\n</earlier_messages>`] : []),
      ...(turn.kind === 'remix' && remix ? [copied(remix)] : []),
      ...(turn.declined.length
        ? [
            `The traveler declined this proposal: ${declined(start, turn.declined, tools)}. Keep what it would have changed as it is, and solve what it was for in another way.`,
          ]
        : []),
      ...(turn.resumes ? ['Your last answer to this message was interrupted. Go on with it.'] : []),
      ...(free.length
        ? [
            `The traveler stopped your first draft to write this message. Do what it asks, then plan the days that are still empty in the same turn: ${free.map((n) => `Day ${n}`).join(', ')}. Leave them only if the message says so.`,
          ]
        : []),
      ...(about.length ? [`The message was sent from ${about.join('')}.`] : []),
      `Message of the traveler:\n${turn.prompt}`,
    ].join('\n\n');
  }

  /** Reading a plan checks its rides and hours, which can take a moment, so the page hears of it. */
  private async lookedAt(turn: Turn, tools: Toolbox): Promise<string> {
    const callId = this.services.runtime.id('call');
    const tool = 'read_trip';
    await turn.emit({
      type: 'tool.started',
      data: { callId, tool, label: 'Looking at your plan' },
    });
    const plan = await tools.overview();
    const summary = 'Looked at your plan';
    await turn.emit({ type: 'tool.finished', data: { callId, tool, outcome: 'ok', summary } });
    return plan;
  }

  private async finish(
    turn: Turn,
    tools: Toolbox,
    start: TripDocument,
    written: string,
  ): Promise<Finished> {
    const { doc, remix } = await turn.current();
    if (turn.kind === 'remix' && remix) await turn.noteRemix(Object.keys(remix.originals));
    if (tools.asked) return { headline: 'One question first', suggestions: [] };
    await tools.progress.finish(doc);
    const answer = readAnswer(written);
    const { suggestions } = answer;
    let { headline, text } = answer;
    const draft = isEmpty(start) && !isEmpty(doc);
    const indonesian = isIndonesian(turn.prompt);
    if (draft && !text && !turn.held) {
      // One sentence about a whole plan is a remark, not a headline.
      text = headline ?? '';
      headline = draftHeadline(doc, indonesian);
    }
    // The start of a sentence that follows in full right below says nothing by itself.
    if (answer.cut && tools.edited && !draft) headline = null;
    if (text) await turn.emit({ type: 'text.delta', data: { text } });
    const empty = tools.edited
      ? indonesian
        ? 'Rencanamu sudah diperbarui'
        : 'Your plan is updated'
      : 'I have no answer to this. Try other words';
    return {
      headline: headline ?? empty,
      // Shown once the traveler has said yes: what is left to do then.
      suggestions: turn.held
        ? suggestions.slice(0, 1)
        : nextSteps(doc, suggestions, {
            draft,
            indonesian,
            copy: turn.kind === 'remix',
            edited: tools.edited,
            fares: tools.searchedFlights,
          }),
    };
  }
}

/** What the traveler copied, and what is left to do with it. */
function copied({ source }: RemixOrigin): string {
  const costs = Object.entries(source.costs?.byCategory ?? {})
    .map(([name, idr]) => `${name} ${idr}`)
    .join(', ');
  return [
    `This plan was just copied from the published trip ${quote(source.title)}. Its facts are the ones the traveler gave for their own trip. Make it theirs in this turn:`,
    '- search flights and use a fare, unless none is needed; plan the way over land otherwise. Take the fare whose hours keep the stops of the first and the last day, also when it costs somewhat more, as long as the budget allows it. If every fare costs stops, say so',
    '- set the price of each stay with set_stay for these dates and this group',
    '- give every activity and meal a cost with change_stop, several in one call',
    '- keep the stops: people copy a trip for them. Change one only when it is closed, cannot be reached, or does not fit the dates, the budget or the message, and give the reason in "why"',
    ...(costs ? [`The original cost per person, in rupiah, for orientation only: ${costs}.`] : []),
  ].join('\n');
}

function declined(doc: TripDocument, ops: TripOp[], tools: Toolbox): string {
  const words = ops.map((op) => {
    const what = op.type.replace('_', ' ');
    if ('itemId' in op && doc.items[op.itemId]) {
      return `${what} (${stopForModel(doc, doc.items[op.itemId]!, tools.names)})`;
    }
    if (op.type === 'set_meta') return `new ${Object.keys(op.patch).join(', ')}`;
    if (op.type === 'upsert_booking') {
      const item = Object.values(doc.items).find((i) => i.bookingId === op.bookingId);
      return `new price${item ? ` of ${tools.names.stop(item.id)}` : ''}`;
    }
    return what;
  });
  return [...new Set(words)].join('; ');
}

/**
 * Coalesces streamed Gemini thought summary chunks into compact `thought.delta` events so
 * `run_events` does not incur a PostgreSQL write per token. Never touches opaque signatures.
 */
export class ThoughtRelay {
  private buffer = '';
  private emitted = 0;
  private fresh = true;
  private resetNext = false;
  private lastFlush = 0;
  private roundEmitted = 0;

  constructor(private readonly turn: Pick<Turn, 'emit'>) {}

  nextRound(): void {
    this.buffer = '';
    this.fresh = true;
    this.resetNext = false;
    this.roundEmitted = 0;
    this.lastFlush = performance.now();
  }

  clearPending(): void {
    this.buffer = '';
  }

  async push(delta: string, reset = false): Promise<void> {
    if (reset) {
      this.buffer = '';
      if (this.roundEmitted > 0) {
        this.emitted = Math.max(0, this.emitted - this.roundEmitted);
        this.roundEmitted = 0;
        this.resetNext = true;
      }
      if (!delta) return;
    }
    if (!delta || this.emitted >= THOUGHT_RUN_CAP) return;
    this.buffer += delta;
    const now = performance.now();
    const shouldFlush =
      this.buffer.length >= THOUGHT_FLUSH_CHARS ||
      (this.buffer.length >= THOUGHT_MIN_BREAK_CHARS && this.buffer.includes('\n\n')) ||
      now - this.lastFlush >= THOUGHT_FLUSH_MS;
    if (shouldFlush) await this.flush();
  }

  async flush(): Promise<void> {
    if (!this.buffer) {
      // A retry that produced zero thought chunks still has to clear the failed attempt's text.
      if (this.resetNext) {
        this.resetNext = false;
        this.fresh = true;
        await this.turn.emit({ type: 'thought.delta', data: { text: '', reset: true } });
      }
      return;
    }
    const remaining = THOUGHT_RUN_CAP - this.emitted;
    if (remaining <= 0) {
      this.buffer = '';
      if (this.resetNext) {
        this.resetNext = false;
        this.fresh = true;
        await this.turn.emit({ type: 'thought.delta', data: { text: '', reset: true } });
      }
      return;
    }
    let text = safeSlice(this.buffer, remaining, this.buffer.length > remaining);
    this.buffer = '';
    if (!text) {
      if (this.resetNext) {
        this.resetNext = false;
        this.fresh = true;
        await this.turn.emit({ type: 'thought.delta', data: { text: '', reset: true } });
      }
      return;
    }
    while (text.length > 0) {
      const piece = safeSlice(text, THOUGHT_CHUNK_MAX, false);
      if (!piece) break;
      text = text.slice(piece.length);
      const data: { text: string; fresh?: boolean; reset?: boolean } = { text: piece };
      if (this.resetNext) {
        data.reset = true;
        this.resetNext = false;
        this.fresh = false;
      } else if (this.fresh) {
        data.fresh = true;
        this.fresh = false;
      }
      await this.turn.emit({ type: 'thought.delta', data });
      this.emitted += piece.length;
      this.roundEmitted += piece.length;
      this.lastFlush = performance.now();
    }
  }
}

/** Slices without splitting a UTF-16 surrogate pair (which PostgreSQL jsonb rejects with 22P05). */
function safeSlice(text: string, max: number, trimBoundary: boolean): string {
  if (text.length <= max) return text;
  let end = max;
  // High surrogate at the cut point would leave an unpaired code unit.
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  if (trimBoundary && end > 40) {
    const breakAt = Math.max(text.lastIndexOf('\n\n', end), text.lastIndexOf(' ', end));
    if (breakAt > end * 0.7) end = breakAt;
  }
  return text.slice(0, Math.max(0, end));
}

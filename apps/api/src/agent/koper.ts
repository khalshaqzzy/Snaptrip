import {
  parseTripPrompt,
  plainText,
  SnaptripError,
  type RemixOrigin,
  type TripDocument,
} from '@snaptrip/shared';
import { unavailable, type ChatMessage, type ChatModel, type ToolCall } from '../ai/chat-model.js';
import type { Config } from '../config.js';
import { Keyed } from '../core/crypto.js';
import { Agent, type Finished } from '../runs/agent.js';
import type { StoredMessage } from '../runs/transcript.js';
import type { Joined, Turn } from '../runs/turn.js';
import { unfounded, without } from './amounts.js';
import { draftHeadline, isIndonesian, nextSteps, readAnswer, tidyWords } from './answer.js';
import { freeDays, todayOf } from './changes.js';
import type { History, Memory } from './history.js';
import { dayOfWeek, moneyForModel, opsInWords, quote } from './plan-view.js';
import { isEmpty } from './progress.js';
import {
  CIRCLES,
  correct,
  CUT_OFF,
  DRAFT,
  EMPTY,
  joinedWords,
  lastRound,
  nearEnd,
  NOT_NOW,
  openSteps,
  repair,
  REPEATED,
  SYSTEM_PROMPT,
  unplanned,
  type Ending,
} from './prompt.js';
import { Toolbox, type Services } from './toolbox.js';
import { isTool, READS, TOOL_SPECS } from './tools.js';

/** The limits only catch a run that got lost. A long one ends because Koper is done (ADR 0014). */
const MOST_ROUNDS = 60;
const WORK_MS = 12 * 60_000;
/** From here on Koper knows that the end is near. */
const NEAR_ROUNDS = 8;
const NEAR_MS = 2.5 * 60_000;
/** And from here on it can only save what it has. */
const SAVE_ROUNDS = 2;
const SAVE_MS = 60_000;
const SAVES: ReadonlySet<string> = new Set(['edit_trip', 'use_trial', 'update_plan', 'ask_user']);
const MOST_REPAIRS = 2;
const MOST_CUTS = 2;
const AT_ONCE = 6;
/** What it thinks counts as well. */
const ROUND_TOKENS = 32_000;
const ANSWER_TOKENS = 12_000;
/** Trials that are remembered for later messages. */
const MOST_TRIALS = 8;
/** Coalesce thought summary deltas so PostgreSQL run_events stays lean during long runs. */
const THOUGHT_FLUSH_MS = 400;
const THOUGHT_FLUSH_CHARS = 180;
const THOUGHT_MIN_BREAK_CHARS = 60;
const THOUGHT_CHUNK_MAX = 4_000;
const THOUGHT_RUN_CAP = 60_000;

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
    const [unfinished, memory] = await Promise.all([
      this.history.leftOpen(turn),
      this.history.of(turn),
    ]);
    const tools = new Toolbox(turn, this.services, start, unfinished, memory);
    await tools.progress.begin();
    if (turn.kind === 'remix') await tools.placeCopies();
    const talk = new Talk(turn, tools, start, memory);
    talk.tell(await this.opening(turn, tools, start, remix, unfinished));
    const relay = new AnswerRelay(turn, tools, talk);
    let answer: string;
    try {
      answer = await this.checked(turn, talk, await this.loop(turn, tools, talk, start, relay));
      if (!tools.asked) await talk.answered(answer);
    } catch (error) {
      if (isEmpty(start) && tools.progress.announced && !turn.signal.aborted) {
        await this.keepFacts(turn, tools);
      }
      throw error;
    }
    return this.finish(turn, tools, start, answer, relay);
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
    talk: Talk,
    start: TripDocument,
    relay: AnswerRelay,
  ): Promise<string> {
    const late = performance.now() + WORK_MS;
    const seen = new Set<string>();
    const thoughts = new ThoughtRelay(turn);
    let [repairs, cuts, circles] = [0, 0, 0];
    let [warned, reminded, nudged] = [false, false, false];
    let unfilled = Infinity;
    const { announced } = tools.progress;
    for (let round = 1; ; round++) {
      const left = MOST_ROUNDS - round;
      const time = late - performance.now();
      const ending: Ending | null =
        left <= 0 || time <= 0
          ? 'time'
          : cuts >= MOST_CUTS
            ? 'cuts'
            : circles > 1
              ? 'circles'
              : null;
      const last = ending !== null || turn.held;
      let joined = await turn.takeJoined({ last });
      while (joined.length) {
        talk.join(joined, turn.held);
        joined = last ? await turn.takeJoined({ last }) : [];
      }
      if (ending) talk.tell(lastRound(ending));
      // An answer is shown while it is written, unless it is known by now that Koper has more to do.
      const steps = tools.progress;
      const goesOn =
        !last &&
        ((!steps.isOurs && steps.open.length > 0 && !reminded) ||
          (tools.edited && repairs < MOST_REPAIRS && (await tools.newProblems()).length > 0));
      const mayShow = !isEmpty(start) && !goesOn;
      await relay.begin(mayShow);
      const { message, finish } = await this.ask(turn, talk.messages, !last, thoughts, relay);
      if (finish === 'content_filter') {
        throw new SnaptripError('VALIDATION', 'Koper cannot help with this. Try other words');
      }
      if (last) return message.content;
      if (finish === 'length') {
        // What was cut off is not sent back either: half a call is not a valid message.
        cuts += 1;
        await relay.drop();
        talk.tell(CUT_OFF);
        continue;
      }
      talk.messages.push(message);
      if (message.tool_calls) {
        await relay.drop();
        await talk.comment(spoken(message));
        const onlySaves = left <= SAVE_ROUNDS || time <= SAVE_MS;
        const { results, repeats } = await this.runCalls(
          turn,
          tools,
          message.tool_calls,
          seen,
          onlySaves,
        );
        const notes: string[] = [];
        if (!tools.asked && !turn.held) {
          const byHand = await tools.changedByHand();
          if (byHand) {
            seen.clear();
            notes.push(byHand);
          }
          circles = repeats === results.length ? circles + 1 : 0;
          if (circles === 1) notes.push(CIRCLES);
          if (!warned && (left <= NEAR_ROUNDS || time <= NEAR_MS)) {
            warned = true;
            notes.push(nearEnd(Math.min(left, NEAR_ROUNDS)));
          }
        }
        await talk.did(message.content, message.tool_calls, results, notes);
        if (tools.asked) return '';
        for (const prompt of tools.unread.splice(0)) {
          talk.join([{ requestId: '', prompt, scope: null }], false);
        }
        continue;
      }
      // Nothing it wrote was shown yet, so it can still look after what it left behind.
      if (tools.edited && repairs < MOST_REPAIRS) {
        const problems = await tools.newProblems();
        if (problems.length) {
          repairs += 1;
          talk.tell(repair(problems));
          continue;
        }
      }
      if (isEmpty(start) && tools.edited) {
        // An empty day in a first plan reads as if the place had nothing to see. As long as every
        // answer fills some of them, the rest is asked for as well.
        const { doc } = await turn.current();
        const empty = freeDays(doc);
        const filled = doc.days.length - empty.length;
        // One stop for an empty trip can be all that was asked for.
        const drafts = announced ? filled > 0 : filled > 1;
        if (drafts && empty.length && empty.length < unfilled) {
          unfilled = empty.length;
          talk.tell(unplanned(empty));
          continue;
        }
      }
      const { open, isOurs } = tools.progress;
      if (!isOurs && open.length && !reminded) {
        reminded = true;
        talk.tell(openSteps(open));
        continue;
      }
      if (!message.content.trim() && !nudged) {
        nudged = true;
        talk.messages.pop();
        talk.tell(EMPTY);
        continue;
      }
      // Whatever is written after this needs an answer of its own.
      const more = await turn.takeJoined({ last: true });
      if (!more.length) return message.content;
      talk.join(more, false);
    }
  }

  private async ask(
    turn: Turn,
    messages: ChatMessage[],
    mayCall: boolean,
    thoughts?: ThoughtRelay,
    relay?: AnswerRelay,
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
        ...(relay && { onText: (delta, reset) => relay.push(delta, reset) }),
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
  private async checked(turn: Turn, talk: Talk, answer: string): Promise<string> {
    const wrong = await talk.unfounded(answer);
    if (!wrong.length) return answer;
    const { doc } = await turn.current();
    try {
      const { message } = await this.ask(
        turn,
        [
          ...talk.messages,
          // The last round is not among the messages yet when it was the forced one.
          ...(talk.endsWith(answer) ? [] : [{ role: 'assistant' as const, content: answer }]),
          { role: 'user', content: correct(wrong, moneyForModel(doc)) },
        ],
        false,
      );
      if (message.content.trim()) answer = message.content;
    } catch (error) {
      if (turn.signal.aborted) throw error;
    }
    const still = await talk.unfounded(answer);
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
    onlySaves: boolean,
  ): Promise<{ results: Result[]; repeats: number }> {
    const answers = new Map<ToolCall, Result>();
    let repeats = 0;
    const one = async (call: ToolCall) => {
      const { name, arguments: given } = call.function;
      const not = (text: string) => void answers.set(call, { text, did: text });
      if (tools.asked || turn.held) return not('Not run: your turn is ending.');
      if (onlySaves && !SAVES.has(name)) return not(NOT_NOW);
      const key = `${name} ${question(given)}`;
      if (seen.has(key)) {
        repeats += 1;
        if (name !== 'read_trip') return not(REPEATED);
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
    return { repeats, results: calls.map((call) => answers.get(call)!) };
  }

  /** Everything about this trip and this message. The instructions before it never change. */
  private async opening(
    turn: Turn,
    tools: Toolbox,
    start: TripDocument,
    remix: RemixOrigin | null,
    unfinished: boolean,
  ): Promise<string> {
    const empty = isEmpty(start);
    const plan = await (empty ? tools.overview() : this.lookedAt(turn, tools));
    const earlier = tools.earlierPlans();
    const wishes = tools.wishLines();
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
      ...(wishes.length ? [`Keep in mind for this trip:\n${wishes.join('\n')}`] : []),
      ...(earlier.length ? [`Earlier plans, for look_back:\n${earlier.join('\n')}`] : []),
      ...(empty || free.length ? [DRAFT] : []),
      ...(turn.kind === 'remix' && remix ? [copied(remix)] : []),
      ...(turn.declined.length
        ? [
            `The traveler declined this proposal: ${opsInWords(start, turn.declined, tools.names)}. Keep what it would have changed as it is, and solve what it was for in another way.`,
          ]
        : []),
      ...(turn.resumes ? ['Your last answer to this message was interrupted. Go on with it.'] : []),
      ...(free.length
        ? [
            `The traveler stopped your first draft to write this message. Do what it asks, then plan the days that are still empty in the same turn: ${free.map((n) => `Day ${n}`).join(', ')}. Leave them only if the message says so.`,
          ]
        : []),
      ...(about.length
        ? [`The message was sent from ${about.join('')}, so “this” and “here” mean that.`]
        : []),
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
    relay: AnswerRelay,
  ): Promise<Finished> {
    const { doc, remix } = await turn.current();
    if (turn.kind === 'remix' && remix) await turn.noteRemix(Object.keys(remix.originals));
    if (tools.asked) {
      return {
        headline: isIndonesian(tools.asked) ? 'Sekarang pilihan Anda' : 'Over to you',
        suggestions: [],
      };
    }
    await tools.progress.finish(doc);
    const answer = readAnswer(written);
    const words = async (marked: string) => plainText((await tools.linked(marked)).text).trim();
    const suggestions = await Promise.all(answer.suggestions.map(words));
    const linked = await tools.linked(answer.text);
    let { text } = linked;
    let headline = answer.headline && (await words(answer.headline));
    const draft = isEmpty(start) && !isEmpty(doc);
    const indonesian = isIndonesian(written || turn.prompt);
    if (draft && !text && !turn.held) {
      // One sentence about a whole plan is a remark, not a headline.
      text = headline ?? '';
      headline = draftHeadline(doc, indonesian);
    }
    // The start of a sentence that follows in full right below says nothing by itself.
    if (answer.cut && tools.edited && !draft) headline = null;
    await relay.finish(text, headline, linked.event);
    const empty = tools.edited
      ? indonesian
        ? 'Rencanamu sudah diperbarui'
        : 'Your plan is updated'
      : 'I have no answer to this. Try other words';
    return {
      headline: headline || empty,
      // Shown once the traveler has said yes: what is left to do then.
      suggestions: turn.held
        ? suggestions.filter((step) => !SAYS_YES.test(step)).slice(0, 1)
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

/** The proposal has a button for this already. */
const SAYS_YES = /\b(?:approve|accept|confirm|setuju\w*|terima)\b/i;

/**
 * Shows an answer while the model writes it, one whole line at a time and only as far as its amounts
 * hold. What is shown is what the finished answer would show, worked out from the lines so far.
 */
class AnswerRelay {
  private written = '';
  private shown = '';
  private open = false;
  private held = true;

  constructor(
    private readonly turn: Turn,
    private readonly tools: Toolbox,
    private readonly talk: Talk,
  ) {}

  /** The model is asked once more, so nothing it wrote before is the answer. */
  async begin(mayShow: boolean): Promise<void> {
    await this.drop();
    this.held = !mayShow;
  }

  async push(delta: string, reset = false): Promise<void> {
    if (reset) {
      const { held } = this;
      await this.drop();
      this.held = held;
      return;
    }
    this.written += delta;
    if (this.held || !delta.includes('\n')) return;
    const lines = this.written.slice(0, this.written.lastIndexOf('\n'));
    const answer = readAnswer(lines);
    if (!answer.headline) return;
    // A first line that is no headline is sorted out at the end, and so is a wrong amount.
    if (answer.cut || (await this.talk.unfounded(lines)).length) {
      this.held = true;
      return;
    }
    const { text, event } = await this.tools.linked(answer.text);
    if (!text.startsWith(this.shown)) {
      this.held = true;
      return;
    }
    if (!this.open) await this.start(plainText((await this.tools.linked(answer.headline)).text));
    await this.show(text, event);
  }

  /** What was shown is not the answer after all. */
  async drop(): Promise<void> {
    if (this.open) await this.start(null);
    this.open = false;
    this.held = true;
    this.written = '';
  }

  /** The rest of the answer, or all of it when it became another one. */
  async finish(text: string, headline: string | null, event: Linked['event']): Promise<void> {
    if (this.open && !text.startsWith(this.shown)) await this.start(headline);
    await this.show(text, event);
  }

  private async start(headline: string | null): Promise<void> {
    this.open = true;
    this.shown = '';
    const data = { headline: headline?.trim() || null };
    await this.turn.emit({ type: 'answer.started', data });
  }

  private async show(text: string, event: Linked['event']): Promise<void> {
    const more = text.slice(this.shown.length);
    if (!more) return;
    this.shown = text;
    await this.turn.emit(...(event ? [event] : []), { type: 'text.delta', data: { text: more } });
  }
}
type Linked = Awaited<ReturnType<Toolbox['linked']>>;

interface Result {
  text: string;
  /** The part that later messages of the trip may still see. */
  did: string;
}

/** The conversation of one turn: what the model reads, and what is stored of it. */
class Talk {
  readonly messages: ChatMessage[];
  private readonly stored: StoredMessage[] = [];
  /** Where this turn begins. What tools said before it can be outdated. */
  private readonly own: number;

  constructor(
    private readonly turn: Turn,
    private readonly tools: Toolbox,
    private readonly before: TripDocument,
    memory: Memory,
  ) {
    this.messages = [{ role: 'system', content: SYSTEM_PROMPT }, ...memory.messages];
    this.own = this.messages.length;
  }

  /** Words of the server. Later messages do not need them. */
  tell(content: string): void {
    this.messages.push({ role: 'user', content });
  }

  /** Something the traveler wrote while Koper was working. */
  join(joined: Joined[], held: boolean): void {
    for (const { prompt, scope } of joined) {
      const stop = scope?.itemId ? ` about ${this.tools.names.stop(scope.itemId)}` : '';
      this.tell(joinedWords(prompt, stop, held));
      this.stored.push({ role: 'user', text: prompt });
    }
  }

  /** Stored after every step, so that a crash leaves what was done until then. */
  async did(text: string, calls: ToolCall[], results: Result[], notes: string[]): Promise<void> {
    calls.forEach((call, i) => {
      const last = i === calls.length - 1;
      this.messages.push({
        role: 'tool',
        tool_call_id: call.id,
        ...(call.modelId !== undefined && { modelId: call.modelId }),
        name: call.function.name,
        content: [results[i]!.text, ...(last ? notes : [])].join('\n\n'),
      });
    });
    this.stored.push(
      {
        role: 'model',
        text,
        calls: calls.map(({ function: { name, arguments: given } }) => ({
          name,
          args: read(given),
        })),
      },
      {
        role: 'tool',
        results: results.map(({ did }, i) => ({ name: calls[i]!.function.name, did })),
      },
    );
    await this.keep();
  }

  async answered(text: string): Promise<void> {
    if (text.trim()) this.stored.push({ role: 'model', text });
    await this.keep();
  }

  /** The last words beside a call. Said again with the next one, they are no news. */
  private lastComment = '';

  /** What Koper says beside its calls is shown at once. A sentence with a wrong amount is not. */
  async comment(content: string): Promise<void> {
    const said = tidyWords(content);
    if (!said) return;
    const right = without(said, await this.unfounded(said), { headline: false }).trim();
    const { text, event } = await this.tools.linked(right);
    if (!text.trim() || text === this.lastComment) return;
    this.lastComment = text;
    await this.turn.emit(...(event ? [event] : []), {
      type: 'commentary',
      data: { text: text.slice(0, 4_000) },
    });
  }

  /** Amounts that neither the plan nor anything read in this turn says. */
  async unfounded(text: string): Promise<string[]> {
    const read = this.messages.flatMap((m, i) =>
      m.role === 'user' || (m.role === 'tool' && i >= this.own) ? [m.content] : [],
    );
    return unfounded(text, { before: this.before, now: (await this.turn.current()).doc, read });
  }

  endsWith(answer: string): boolean {
    const last = this.messages.at(-1);
    return last?.role === 'assistant' && last.content === answer;
  }

  private keep(): Promise<void> {
    const trials = Object.fromEntries(Object.entries(this.tools.trials).slice(-MOST_TRIALS));
    return this.turn.keep({ transcript: this.stored, trials, names: this.tools.names.stored() });
  }
}

/** What Koper says to the traveler beside its calls, in the message itself or with a call. */
function spoken({ content, tool_calls: calls = [] }: { content: string; tool_calls?: ToolCall[] }) {
  const said = calls.map((call) => read(call.function.arguments).say);
  const words = [content, ...said].map((text) => (typeof text === 'string' ? text.trim() : ''));
  return [...new Set(words)].filter(Boolean).join('\n\n');
}

/** The input of a call as it is stored; one that was no JSON was not run either. */
function read(given: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(given);
    return value && typeof value === 'object' && !Array.isArray(value) ? { ...value } : {};
  } catch {
    return {};
  }
}

/** A call without the words around it: asking the same with other words is still the same. */
function question(given: string): string {
  const { say: _, doing: __, ...asked } = read(given);
  return Object.keys(asked).length ? JSON.stringify(asked) : '';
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

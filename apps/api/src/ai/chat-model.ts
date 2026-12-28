import { SnaptripError } from '@snaptrip/shared';
import OpenAI from 'openai';
import type { Config } from '../config.js';
import type { Log } from '../core/log.js';
import type { Runtime } from '../core/runtime.js';
import type { Web } from '../core/web.js';
import type { Spend } from './spend.js';

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}
/** Goes back to the model as it came. Without the reasoning DeepSeek answers 400. */
export interface AssistantMessage {
  role: 'assistant';
  content: string;
  reasoning_content?: string;
  tool_calls?: ToolCall[];
}
export type ContentPart =
  { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'tool'; tool_call_id: string; content: string }
  | AssistantMessage;

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}
export interface Question {
  messages: (ChatMessage | { role: 'user'; content: ContentPart[] })[];
  tools?: ToolSpec[];
  /** false keeps the list of tools, which is part of the cached beginning, but allows no call. */
  mayCall?: boolean;
  json?: boolean;
  maxTokens: number;
  /** Not an account id: a hash that only separates one traveler from another. */
  userTag: string;
  signal: AbortSignal;
  /** Told before another try, and once there are no more, so that waiting has a reason. */
  onRetry?: (retry: Retry) => Promise<void>;
}
export interface Retry {
  state: 'waiting' | 'over';
  attempt: number;
  of: number;
}
export interface Answer {
  message: AssistantMessage;
  /** `length` means cut off, and so do its tool calls. */
  finish: 'stop' | 'tool_calls' | 'length' | 'content_filter';
  usage: { input: number; output: number };
}

/** Dollars per million tokens, at the time of day when they cost most. */
const PRICE = { inputCached: 0.006, input: 0.3, output: 1.2 };
const PAUSES_MS = [800, 3_000];
const TRIES = PAUSES_MS.length + 1;
const LONGEST_PAUSE_MS = 8_000;
/** Without a byte for this long the connection is lost. Waiting in line, DeepSeek sends comments. */
const SILENCE_MS = 30_000;
/** Longer than this in line, and another try is no worse. */
const FIRST_WORD_MS = 75_000;

interface Delta {
  content?: string | null;
  reasoning_content?: string | null;
  tool_calls?: {
    index: number;
    id?: string;
    function?: { name?: string; arguments?: string };
  }[];
}
interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
}
/** Worth asking again: nothing of the answer was used yet. */
class TryAgain extends Error {
  constructor(
    readonly reason: string,
    readonly afterMs?: number,
  ) {
    super('The model did not answer');
  }
}

/** The model Koper thinks with: DeepSeek, over the Chat Completions format of OpenAI (ADR 0007). */
export class ChatModel {
  readonly ready: boolean;

  constructor(
    private readonly web: Web,
    private readonly config: Config,
    private readonly runtime: Runtime,
    private readonly log: Log,
    private readonly spend: Spend,
  ) {
    this.ready = config.deepseek.apiKey !== '';
  }

  /** `heard` is called for every byte, also for the comments that the library keeps to itself. */
  private clientFor(heard: () => void): OpenAI {
    const { apiKey, baseUrl } = this.config.deepseek;
    return new OpenAI({
      apiKey,
      baseURL: baseUrl,
      // Tried again here, where it is known how much time is left.
      maxRetries: 0,
      timeout: FIRST_WORD_MS,
      logLevel: 'off',
      fetch: async (url, init) => {
        const address = url instanceof Request ? url.url : url.toString();
        const answer = await this.web.fetch(address, init as RequestInit);
        const listening = new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, next) {
            heard();
            next.enqueue(chunk);
          },
        });
        return new Response(answer.body?.pipeThrough(listening) ?? null, answer);
      },
    });
  }

  /** One complete answer. Its text is handed out whole, so a second try never shows. */
  async ask(question: Question): Promise<Answer> {
    if (!this.ready) throw unavailable();
    for (let attempt = 0; ; attempt++) {
      await this.spend.check(question.userTag);
      try {
        const answer = await this.once(question);
        if (attempt) await question.onRetry?.({ state: 'over', attempt: attempt + 1, of: TRIES });
        return answer;
      } catch (error) {
        question.signal.throwIfAborted();
        const again = error instanceof TryAgain;
        // 401 is a wrong key and 402 an empty account: the owner has to see which.
        const reason = again ? error.reason : error instanceof Error ? String(error.cause) : '';
        this.log.warn('model failed', { attempt, final: !again, reason });
        if (!again) throw error;
        const pause = PAUSES_MS[attempt];
        if (pause === undefined) {
          throw new SnaptripError(
            'UPSTREAM_DEGRADED',
            'Koper is very busy right now. Try again in a minute',
          );
        }
        const wait = Math.min(LONGEST_PAUSE_MS, Math.max(pause, error.afterMs ?? 0));
        await question.onRetry?.({ state: 'waiting', attempt: attempt + 2, of: TRIES });
        await this.runtime.pause(wait, question.signal);
      }
    }
  }

  private async once(question: Question): Promise<Answer> {
    const { messages, tools, mayCall = true, maxTokens, userTag } = question;
    const { model, effort } = this.config.deepseek;
    const silence = new AbortController();
    let timer = setTimeout(() => silence.abort(), SILENCE_MS);
    const inLine = setTimeout(() => silence.abort(), FIRST_WORD_MS);
    const heard = () => {
      clearTimeout(timer);
      timer = setTimeout(() => silence.abort(), SILENCE_MS);
    };
    const message: AssistantMessage = { role: 'assistant', content: '' };
    const calls: ToolCall[] = [];
    let finish: string | null = null;
    let usage: Usage | null = null;
    let answering = false;
    try {
      const body = {
        model,
        messages,
        ...(tools && {
          tools: tools.map((tool) => ({ type: 'function', function: tool })),
          tool_choice: mayCall ? 'auto' : 'none',
        }),
        ...(question.json && { response_format: { type: 'json_object' } }),
        stream: true,
        stream_options: { include_usage: true },
        reasoning_effort: effort,
        max_tokens: maxTokens,
        user_id: userTag,
      };
      const stream = await this.clientFor(heard).chat.completions.create(
        // `none`, `max`, `user_id` and the reasoning are DeepSeek's additions to the format.
        body as unknown as OpenAI.ChatCompletionCreateParamsStreaming,
        { signal: AbortSignal.any([question.signal, silence.signal]) },
      );
      for await (const chunk of stream) {
        clearTimeout(inLine);
        answering = true;
        usage = (chunk.usage as Usage | null | undefined) ?? usage;
        const [choice] = chunk.choices;
        if (!choice) continue;
        finish = choice.finish_reason ?? finish;
        const delta = choice.delta as Delta;
        message.content += delta.content ?? '';
        if (delta.reasoning_content) {
          message.reasoning_content = (message.reasoning_content ?? '') + delta.reasoning_content;
        }
        for (const part of delta.tool_calls ?? []) {
          const call = (calls[part.index] ??= {
            id: part.id ?? this.runtime.id('call'),
            type: 'function',
            function: { name: part.function?.name ?? '', arguments: '' },
          });
          call.function.arguments += part.function?.arguments ?? '';
        }
      }
    } catch (error) {
      if (!isRefusal(error)) throw translate(error);
      finish = 'content_filter';
    } finally {
      clearTimeout(timer);
      clearTimeout(inLine);
      if (answering) await this.pay(question, message, calls, usage);
    }
    const made = calls.filter(Boolean);
    if (made.length) message.tool_calls = made;
    const tokens = count(question, message, usage);
    if (finish === 'length' || finish === 'content_filter') {
      return { message, finish, usage: tokens };
    }
    // The stream broke off, or the service ran out of machines.
    if (finish !== 'stop' && finish !== 'tool_calls') throw new TryAgain(finish ?? 'cut off');
    return { message, finish: made.length ? 'tool_calls' : 'stop', usage: tokens };
  }

  /** An answer that was stopped has no usage, so it is estimated: it costs money all the same. */
  private async pay(
    question: Question,
    message: AssistantMessage,
    calls: ToolCall[],
    usage: Usage | null,
  ): Promise<void> {
    const { input, output } = count(question, { ...message, tool_calls: calls }, usage);
    const cached = usage?.prompt_cache_hit_tokens ?? 0;
    const usd =
      ((input - cached) * PRICE.input + cached * PRICE.inputCached + output * PRICE.output) / 1e6;
    try {
      await this.spend.add(usd, question.userTag);
    } catch (error) {
      this.log.error('spending not recorded', error);
    }
  }
}

/** Most of what a picture can cost. Its bytes say nothing about it. */
const PICTURE_TOKENS = 1_024;

function count(question: Question, message: AssistantMessage, usage: Usage | null) {
  const guess = (value: unknown) => {
    let pictures = 0;
    const text = JSON.stringify(value, (key, inner: unknown) => {
      if (key !== 'image_url') return inner;
      pictures += 1;
      return undefined;
    });
    return Math.ceil(text.length / 4) + pictures * PICTURE_TOKENS;
  };
  return {
    input: usage?.prompt_tokens ?? guess(question.messages),
    output: usage?.completion_tokens ?? guess(message),
  };
}

/** An empty account, a wrong key or a request it does not accept. Asking again changes nothing. */
export class ModelRefused extends SnaptripError {
  constructor(readonly status?: number) {
    super(
      'UPSTREAM_DEGRADED',
      'Koper is not available right now. You can still edit the plan by hand',
    );
  }
}
export const unavailable = () => new ModelRefused();

/** DeepSeek checks what it is sent, and says so with the status of a mistake. */
const isRefusal = (error: unknown) =>
  error instanceof OpenAI.APIError && error.status === 400 && /content.+risk/i.test(error.message);

function translate(error: unknown): unknown {
  // A stop, silence, a lost connection, or a stream that ended in the middle.
  if (!(error instanceof OpenAI.APIError) || error.status === undefined) {
    return new TryAgain(error instanceof Error ? error.name : 'unknown');
  }
  const { status } = error;
  if (status === 429 || status >= 500) {
    const seconds = Number((error.headers as Headers | undefined)?.get('retry-after'));
    return new TryAgain(`status ${status}`, Number.isFinite(seconds) ? seconds * 1000 : undefined);
  }
  // 402 is an empty account, 401 a wrong key, 400 and 422 a mistake of ours. None gets better.
  return Object.assign(new ModelRefused(status), { cause: `status ${status}` });
}

import { SnaptripError } from '@snaptrip/shared';
import type { Config } from '../config.js';
import type { Log } from '../core/log.js';
import type { Runtime } from '../core/runtime.js';
import type { Web } from '../core/web.js';
import { authErrorCode, isPermanentAuthError, type CloudAuth } from './cloud-auth.js';
import type { Spend } from './spend.js';

export interface ToolCall {
  id: string;
  /** True when the model itself supplied an id on `functionCall` (echoed on `functionResponse`). */
  modelId?: boolean;
  type: 'function';
  function: { name: string; arguments: string };
}

/** Raw non-thought part returned by Vertex AI, kept in memory to preserve `thoughtSignature`. */
export interface ModelPart {
  text?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  thoughtSignature?: string;
}

/** Goes back to the model as it came. Without `thoughtSignature` Vertex AI answers 400. */
export interface AssistantMessage {
  role: 'assistant';
  content: string;
  /** Opaque provider parts for this run only. Never stored, logged or sent to the browser. */
  parts?: ModelPart[];
  tool_calls?: ToolCall[];
}

export type ContentPart =
  { type: 'text'; text: string } | { type: 'file'; mimeType: string; data: string };

export type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'tool'; tool_call_id: string; modelId?: boolean; name: string; content: string }
  | AssistantMessage;

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface Grounding {
  citations: { title: string; url: string }[];
  searchSuggestionsHtml: string | null;
  queries: number;
}

export interface Question {
  messages: (ChatMessage | { role: 'user'; content: ContentPart[] })[];
  tools?: ToolSpec[];
  /** false keeps the list of tools, which is part of the cached prefix, but allows no call. */
  mayCall?: boolean;
  /** Uses Google Search grounding. Cannot be combined with custom tools or JSON schema. */
  search?: boolean;
  json?: boolean;
  responseSchema?: Record<string, unknown>;
  maxTokens: number;
  /** Not an account id: a hash that only separates one traveler from another. */
  userTag: string;
  signal: AbortSignal;
  /** Streamed thought summary chunks when enabled. `reset` clears a retried attempt's text. */
  onThought?: (delta: string, reset?: boolean) => Promise<void>;
  /** The words of the answer as they come. `reset`: what came so far is void, another try follows. */
  onText?: (delta: string, reset?: boolean) => Promise<void>;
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
  grounding?: Grounding;
}

/** Dollars per million tokens and per search query, on conservative Vertex AI list rates. */
const PRICE = { inputCached: 0.15, input: 1.5, output: 7.5, searchQuery: 0.014 };
const PAUSES_MS = [800, 3_000];
const TRIES = PAUSES_MS.length + 1;
const LONGEST_PAUSE_MS = 8_000;
/** Without a byte for this long after streaming starts, the connection is lost. */
const SILENCE_MS = 30_000;
/** Longer than this before the first chunk (including thinking/search), and another try is no worse. */
const FIRST_WORD_MS = 75_000;

const BLOCKED_REASONS = new Set([
  'SAFETY',
  'RECITATION',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
  'IMAGE_SAFETY',
  'IMAGE_PROHIBITED_CONTENT',
]);

interface VertexPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
  inlineData?: { mimeType: string; data: string };
}

interface VertexContent {
  role: 'user' | 'model';
  parts: VertexPart[];
}

interface VertexUsage {
  promptTokenCount?: number;
  cachedContentTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
}

interface VertexGrounding {
  groundingChunks?: { web?: { uri?: string; title?: string } }[];
  searchEntryPoint?: { renderedContent?: string };
  webSearchQueries?: string[];
}

interface VertexChunk {
  candidates?: {
    content?: { parts?: VertexPart[] };
    finishReason?: string;
    groundingMetadata?: VertexGrounding;
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: VertexUsage;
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

/** The model Koper thinks with: Gemini on Vertex AI (`streamGenerateContent`, ADR 0012). */
export class ChatModel {
  readonly ready: boolean;

  constructor(
    private readonly web: Web,
    private readonly auth: CloudAuth,
    private readonly config: Config,
    private readonly runtime: Runtime,
    private readonly log: Log,
    private readonly spend: Spend,
  ) {
    this.ready = config.vertex.project !== '';
  }

  /** One complete answer. Its words can be followed with `onText`, which says when a try is void. */
  async ask(question: Question): Promise<Answer> {
    if (!this.ready) throw unavailable();
    for (let attempt = 0; ; attempt++) {
      await this.spend.check(question.userTag);
      let emittedThought = false;
      const forwardThought = question.onThought
        ? async (delta: string) => {
            emittedThought = true;
            await question.onThought!(delta, false);
          }
        : undefined;
      try {
        if (attempt && question.onThought) await question.onThought('', true);
        const answer = await this.once(question, forwardThought);
        if (attempt) await question.onRetry?.({ state: 'over', attempt: attempt + 1, of: TRIES });
        return answer;
      } catch (error) {
        question.signal.throwIfAborted();
        const again = error instanceof TryAgain;
        const reason = again ? error.reason : error instanceof Error ? String(error.cause) : '';
        this.log.warn('model failed', { attempt, final: !again, reason });
        if (!again) throw error;
        if (emittedThought && question.onThought) await question.onThought('', true);
        await question.onText?.('', true);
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

  private async once(
    question: Question,
    onThought?: (delta: string) => Promise<void>,
  ): Promise<Answer> {
    const token = await this.auth.token().catch((error: unknown) => {
      const code = authErrorCode(error);
      if (isPermanentAuthError(error)) {
        throw Object.assign(new ModelRefused(), { cause: `auth:${code}` });
      }
      throw new TryAgain(`auth:${code}`);
    });
    const silence = new AbortController();
    // Wait up to FIRST_WORD_MS for the first byte (calls without includeThoughts send nothing while
    // thinking/searching); arm SILENCE_MS only once streaming bytes begin arriving.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const inLine = setTimeout(() => silence.abort(), FIRST_WORD_MS);
    const heard = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => silence.abort(), SILENCE_MS);
    };
    const message: AssistantMessage = { role: 'assistant', content: '' };
    const rawParts: ModelPart[] = [];
    const calls: ToolCall[] = [];
    let finishReason: string | null = null;
    let blocked = false;
    let usage: VertexUsage | null = null;
    let answering = false;
    let thoughtChars = 0;
    const citations = new Map<string, string>();
    let searchSuggestionsHtml: string | null = null;
    const queries = new Set<string>();

    const handleLine = async (rawLine: string) => {
      const payload = parseSseLine(rawLine);
      if (!payload) return;
      clearTimeout(inLine);
      answering = true;
      const chunk = JSON.parse(payload) as VertexChunk;
      if (chunk.usageMetadata) usage = chunk.usageMetadata;
      if (chunk.promptFeedback?.blockReason) blocked = true;
      const cand = chunk.candidates?.[0];
      if (!cand) return;
      if (cand.finishReason) finishReason = cand.finishReason;
      if (cand.groundingMetadata) {
        for (const entry of cand.groundingMetadata.groundingChunks ?? []) {
          const uri = entry.web?.uri;
          if (uri && isHttpUrl(uri) && !citations.has(uri)) {
            citations.set(uri, entry.web?.title?.trim() || uri);
          }
        }
        const rendered = cand.groundingMetadata.searchEntryPoint?.renderedContent?.trim();
        if (rendered) {
          searchSuggestionsHtml = rendered;
        }
        for (const q of cand.groundingMetadata.webSearchQueries ?? []) {
          if (q.trim()) queries.add(q.trim());
        }
      }
      for (const part of cand.content?.parts ?? []) {
        if (part.thought) {
          if (typeof part.text === 'string' && part.text) {
            thoughtChars += part.text.length;
            await onThought?.(part.text);
          }
          continue;
        }
        if (part.functionCall) {
          const hasModelId = Boolean(part.functionCall.id);
          const id = part.functionCall.id ?? this.runtime.id('call');
          const normalized: ModelPart = {
            functionCall: {
              ...(hasModelId ? { id: part.functionCall.id } : {}),
              name: part.functionCall.name,
              args: part.functionCall.args ?? {},
            },
            ...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}),
          };
          rawParts.push(normalized);
          calls.push({
            id,
            modelId: hasModelId,
            type: 'function',
            function: {
              name: part.functionCall.name,
              arguments: JSON.stringify(part.functionCall.args ?? {}),
            },
          });
        } else if (typeof part.text === 'string') {
          message.content += part.text;
          if (part.text) await question.onText?.(part.text);
          const prev = rawParts.at(-1);
          if (
            !part.thoughtSignature &&
            prev &&
            typeof prev.text === 'string' &&
            !prev.functionCall &&
            !prev.thoughtSignature
          ) {
            prev.text += part.text;
          } else {
            rawParts.push({
              text: part.text,
              ...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}),
            });
          }
        } else if (part.thoughtSignature) {
          rawParts.push({ thoughtSignature: part.thoughtSignature });
        }
      }
    };

    try {
      const response = await this.web.fetch(this.endpoint(), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(this.bodyOf(question)),
        signal: AbortSignal.any([question.signal, silence.signal]),
      });
      if (!response.ok) throw statusError(response);
      if (!response.body) throw new TryAgain('empty stream');

      const monitored = response.body.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, next) {
            heard();
            next.enqueue(chunk);
          },
        }),
      );
      const decoder = new TextDecoder();
      let buffer = '';
      const reader = monitored.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop() ?? '';
          for (const rawLine of lines) await handleLine(rawLine);
        }
        const trailing = buffer + decoder.decode();
        if (trailing) {
          for (const rawLine of trailing.split(/\r?\n/)) await handleLine(rawLine);
        }
      } finally {
        reader.releaseLock();
      }
    } catch (error) {
      if (error instanceof TryAgain || error instanceof ModelRefused) throw error;
      if (question.signal.aborted) throw error;
      throw new TryAgain(error instanceof Error ? error.name : 'unknown');
    } finally {
      if (timer) clearTimeout(timer);
      clearTimeout(inLine);
      if (answering) {
        const searchCount = question.search ? Math.max(1, queries.size) : 0;
        await this.pay(question, message, calls, usage, searchCount, thoughtChars);
      }
    }

    if (rawParts.length) message.parts = rawParts;
    if (calls.length) message.tool_calls = calls;
    const tokens = count(question, message, usage, thoughtChars);
    if (blocked || (finishReason && BLOCKED_REASONS.has(finishReason))) {
      return { message, finish: 'content_filter', usage: tokens };
    }
    if (finishReason === 'MAX_TOKENS') {
      return { message, finish: 'length', usage: tokens };
    }
    if (finishReason === 'MALFORMED_FUNCTION_CALL') {
      throw new TryAgain('malformed_function_call');
    }
    // The stream broke off, or the service ended unexpectedly.
    if (finishReason !== 'STOP') throw new TryAgain(finishReason ?? 'cut off');

    const grounding: Grounding | undefined = question.search
      ? {
          citations: [...citations.entries()].map(([url, title]) => ({ title, url })),
          searchSuggestionsHtml,
          queries: Math.max(citations.size ? 1 : 0, queries.size),
        }
      : undefined;

    return {
      message,
      finish: calls.length ? 'tool_calls' : 'stop',
      usage: tokens,
      ...(grounding && { grounding }),
    };
  }

  private endpoint(): string {
    const { project, location, model } = this.config.vertex;
    const host =
      location === 'global'
        ? 'https://aiplatform.googleapis.com'
        : `https://${location}-aiplatform.googleapis.com`;
    return `${host}/v1/projects/${encodeURIComponent(project)}/locations/${encodeURIComponent(location)}/publishers/google/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  }

  private bodyOf(question: Question): Record<string, unknown> {
    const { messages, tools, mayCall = true, search, json, responseSchema, maxTokens } = question;
    const systemTexts: string[] = [];
    const contents: VertexContent[] = [];

    // Vertex AI rejects mixing `functionResponse` and plain `text` in the same `user` turn (400).
    const pushUser = (parts: VertexPart[], isTool = false) => {
      if (!parts.length) return;
      const last = contents.at(-1);
      const lastIsTool = Boolean(last?.parts.some((p) => p.functionResponse));
      if (last?.role === 'user' && lastIsTool === isTool) last.parts.push(...parts);
      else contents.push({ role: 'user', parts });
    };

    for (const msg of messages) {
      if (msg.role === 'system') {
        systemTexts.push(msg.content);
      } else if (msg.role === 'user') {
        if (typeof msg.content === 'string') {
          pushUser([{ text: msg.content }]);
        } else {
          pushUser(
            msg.content.map((part): VertexPart =>
              part.type === 'text'
                ? { text: part.text }
                : { inlineData: { mimeType: part.mimeType, data: part.data } },
            ),
          );
        }
      } else if (msg.role === 'assistant') {
        const parts: VertexPart[] = msg.parts?.length
          ? msg.parts
          : [
              ...(msg.content ? [{ text: msg.content }] : []),
              ...(msg.tool_calls ?? []).map((call) => ({
                functionCall: {
                  ...(call.modelId !== false ? { id: call.id } : {}),
                  name: call.function.name,
                  args: safeParseObject(call.function.arguments),
                },
              })),
            ];
        if (parts.length) contents.push({ role: 'model', parts });
      } else if (msg.role === 'tool') {
        pushUser(
          [
            {
              functionResponse: {
                ...(msg.modelId !== false && msg.tool_call_id ? { id: msg.tool_call_id } : {}),
                name: msg.name,
                response: { result: msg.content },
              },
            },
          ],
          true,
        );
      }
    }

    const thinkingLevel = this.config.vertex.thinkingLevel.toUpperCase();
    const generationConfig: Record<string, unknown> = {
      maxOutputTokens: maxTokens,
      thinkingConfig: {
        thinkingLevel,
        ...(question.onThought && { includeThoughts: true }),
      },
      ...(json && !search && { responseMimeType: 'application/json' }),
      ...(responseSchema && !search && { responseJsonSchema: cleanSchema(responseSchema) }),
    };

    return {
      ...(systemTexts.length && {
        systemInstruction: { parts: [{ text: systemTexts.join('\n\n') }] },
      }),
      contents,
      ...(search
        ? { tools: [{ googleSearch: {} }] }
        : tools?.length
          ? {
              tools: [
                {
                  functionDeclarations: tools.map((tool) => ({
                    name: tool.name,
                    description: tool.description,
                    parametersJsonSchema: cleanSchema(tool.parameters),
                  })),
                },
              ],
              toolConfig: { functionCallingConfig: { mode: mayCall ? 'AUTO' : 'NONE' } },
            }
          : {}),
      generationConfig,
    };
  }

  /** An answer that was stopped has no usage, so it is estimated: it costs money all the same. */
  private async pay(
    question: Question,
    message: AssistantMessage,
    calls: ToolCall[],
    usage: VertexUsage | null,
    searchQueries: number,
    thoughtChars: number,
  ): Promise<void> {
    const { input, output } = count(
      question,
      { ...message, tool_calls: calls },
      usage,
      thoughtChars,
    );
    const cached = usage?.cachedContentTokenCount ?? 0;
    const usd =
      (Math.max(0, input - cached) * PRICE.input +
        cached * PRICE.inputCached +
        output * PRICE.output) /
        1e6 +
      searchQueries * PRICE.searchQuery;
    try {
      await this.spend.add(usd, question.userTag);
    } catch (error) {
      this.log.error('spending not recorded', error);
    }
  }
}

/** Conservative estimate for an image or PDF when an aborted run reports no usage. */
const FILE_TOKENS = 2_048;

function count(
  question: Question,
  message: AssistantMessage,
  usage: VertexUsage | null,
  thoughtChars = 0,
) {
  const guess = (value: unknown) => {
    let files = 0;
    const text = JSON.stringify(value, (key, inner: unknown) => {
      if (key !== 'data') return inner;
      files += 1;
      return undefined;
    });
    return Math.ceil(text.length / 4) + files * FILE_TOKENS;
  };
  const outputFromUsage =
    usage?.candidatesTokenCount !== undefined || usage?.thoughtsTokenCount !== undefined
      ? (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0)
      : undefined;
  return {
    input: usage?.promptTokenCount ?? guess(question.messages),
    output: outputFromUsage ?? guess(message) + Math.ceil(thoughtChars / 4),
  };
}

function isHttpUrl(uri: string): boolean {
  if (!URL.canParse(uri)) return false;
  const { protocol } = new URL(uri);
  return protocol === 'http:' || protocol === 'https:';
}

function parseSseLine(rawLine: string): string | null {
  const line = rawLine.trim();
  if (!line.startsWith('data:')) return null;
  const payload = line.slice(5).trim();
  if (!payload || payload === '[DONE]') return null;
  return payload;
}

function safeParseObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Strips JSON Schema keywords that Vertex AI rejects while keeping strict Zod checks server-side. */
function cleanSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(visit);
    if (!node || typeof node !== 'object') return node;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (key === '$schema') continue;
      if (key === 'maxItems' && typeof value === 'number' && value > 40) continue;
      out[key] = visit(value);
    }
    return out;
  };
  return visit(schema) as Record<string, unknown>;
}

/** A wrong key, missing permission or a request Vertex AI rejects. Asking again changes nothing. */
export class ModelRefused extends SnaptripError {
  constructor(readonly status?: number) {
    super(
      'UPSTREAM_DEGRADED',
      'Koper is not available right now. You can still edit the plan by hand',
    );
  }
}

export const unavailable = () => new ModelRefused();

function statusError(response: Response): Error {
  const { status } = response;
  if (status === 429 || status >= 500) {
    const seconds = Number(response.headers.get('retry-after'));
    return new TryAgain(`status ${status}`, Number.isFinite(seconds) ? seconds * 1000 : undefined);
  }
  return Object.assign(new ModelRefused(status), { cause: `status ${status}` });
}

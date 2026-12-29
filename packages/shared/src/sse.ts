import { z } from 'zod';
import { ApiErrorSchema, IdSchema, IsoInstantSchema, TravelModeSchema } from './common.js';
import { ApprovalReasonSchema } from './ops.js';
import { StoredReceiptSchema } from './receipt.js';
import { OfferSchema } from './trip.js';

export const AskUserSchema = z.strictObject({
  questionId: IdSchema,
  question: z.string().max(500),
  choices: z
    .array(
      z.strictObject({ id: IdSchema, label: z.string().max(200), detail: z.string().nullable() }),
    )
    .min(2)
    .max(4),
  /** The choice the assistant would make. Nothing is chosen for the traveler. */
  suggestedId: IdSchema.optional(),
});

/** Several questions at once, each with what an answer would mean. Newer than `ask_user`. */
export const QuestionsSchema = z.strictObject({
  questionId: IdSchema,
  /** What was found out before asking. */
  intro: z.string().nullable(),
  questions: z
    .array(
      z.strictObject({
        id: IdSchema,
        question: z.string().max(500),
        /** Several choices can be true at once. */
        multiple: z.boolean(),
        choices: z
          .array(
            z.strictObject({
              id: IdSchema,
              label: z.string().max(200),
              detail: z.string().nullable(),
              /** Worked out by trying the choice on the plan, never by the model. */
              effect: z
                .strictObject({ deltaIdr: z.int(), changes: z.int().min(0), needsYes: z.boolean() })
                .nullable(),
            }),
          )
          .min(2)
          .max(4),
        suggestedId: IdSchema.optional(),
      }),
    )
    .min(1)
    .max(3),
});
export type Questions = z.infer<typeof QuestionsSchema>;

/**
 * What `[[id|label]]` in an answer points to. A time names rides and plans only: the minutes are
 * Google's, so the page asks for them and nothing stores them.
 */
export const ReferencesSchema = z.strictObject({
  stops: z.array(z.strictObject({ id: IdSchema, itemId: IdSchema })),
  times: z.array(
    z.strictObject({
      id: IdSchema,
      /** One ride, all rides of a day, or of the whole trip. */
      rides: z.discriminatedUnion('of', [
        z.strictObject({ of: z.literal('ride'), fromItemId: IdSchema, toItemId: IdSchema }),
        z.strictObject({ of: z.literal('day'), day: z.int().min(1) }),
        z.strictObject({ of: z.literal('trip') }),
      ]),
      /** Another way to travel than the planned one. */
      mode: TravelModeSchema.exclude(['CUSTOM']).nullable(),
      /** The run whose plan at its start is compared with; null when nothing is compared. */
      beforeRunId: IdSchema.nullable(),
    }),
  ),
});
export type References = z.infer<typeof ReferencesSchema>;

/** Payloads are stored for replay, so none of them may carry Google Places or Routes content. */
export const RUN_EVENT_PAYLOADS = {
  plan: z.strictObject({
    steps: z.array(
      z.strictObject({
        id: IdSchema,
        label: z.string(),
        status: z.enum(['pending', 'active', 'done', 'skipped']),
      }),
    ),
  }),
  'tool.started': z.strictObject({ callId: IdSchema, tool: z.string(), label: z.string() }),
  'tool.finished': z.strictObject({
    callId: IdSchema,
    tool: z.string(),
    outcome: z.enum(['ok', 'degraded', 'failed']),
    summary: z.string(),
  }),
  'ops.applied': z.strictObject({
    turnId: IdSchema,
    mutationId: IdSchema,
    version: z.int(),
    receipt: StoredReceiptSchema,
  }),
  'approval.requested': z.strictObject({
    approvalId: IdSchema,
    reasons: z.array(ApprovalReasonSchema).min(1),
    receipt: StoredReceiptSchema,
  }),
  ask_user: AskUserSchema,
  questions: QuestionsSchema,
  /** What the assistant says while it works, before its answer. */
  commentary: z.strictObject({ text: z.string().min(1).max(4_000) }),
  /** A message that the traveler sent into this run. `id` is the request id of the browser. */
  steering: z.strictObject({
    id: IdSchema,
    prompt: z.string(),
    state: z.enum(['queued', 'read']),
  }),
  /** Comes right before the text whose `[[…]]` it explains. */
  references: ReferencesSchema,
  flight_offers: z.strictObject({
    offers: z.array(OfferSchema).max(5),
    source: z.enum(['live', 'cached', 'unavailable']),
  }),
  research_citations: z.strictObject({
    citations: z.array(z.strictObject({ title: z.string(), url: z.url({ protocol: /^https?$/ }) })),
    /** Google's Search Suggestions markup, shown unmodified in a sandbox. */
    searchSuggestionsHtml: z.string().nullable().optional(),
  }),
  /** Streamed thought summary chunks while the model plans. Never holds opaque signatures. */
  'thought.delta': z.strictObject({
    text: z.string().max(4_000),
    /** Starts a new reasoning round/section. */
    fresh: z.boolean().optional(),
    /** Replaces the current round's buffered thought after an upstream retry. */
    reset: z.boolean().optional(),
  }),
  /** The model did not answer and is asked again. `over` says that it did, or that it was given up. */
  retrying: z.strictObject({
    state: z.enum(['waiting', 'over']),
    /** Which try comes next, counted from 1. */
    attempt: z.int().min(1),
    of: z.int().min(1),
  }),
  /** An answer begins, with its headline. What was written before it in this run is void. */
  'answer.started': z.strictObject({ headline: z.string().nullable() }),
  'text.delta': z.strictObject({ text: z.string() }),
  heartbeat: z.strictObject({ at: IsoInstantSchema }),
  'run.finished': z.strictObject({
    status: z.enum(['completed', 'stopped', 'interrupted']),
    receipt: StoredReceiptSchema.nullable(),
    message: z.string().nullable(),
    suggestions: z.array(z.string()).max(2),
    /** The version of the trip that the message is about. Runs from before this field have none. */
    version: z.int().min(0).optional(),
  }),
  'run.error': z.strictObject({ error: ApiErrorSchema, retryable: z.boolean() }),
} as const;

export type RunEventType = keyof typeof RUN_EVENT_PAYLOADS;
export type RunEvent = {
  [T in RunEventType]: {
    runId: string;
    seq: number;
    type: T;
    data: z.infer<(typeof RUN_EVENT_PAYLOADS)[T]>;
  };
}[RunEventType];

const EnvelopeSchema = z.strictObject({
  runId: IdSchema,
  seq: z.int().min(1),
  type: z.string(),
  data: z.unknown(),
});

const isKnown = (value: unknown): boolean =>
  !(typeof value === 'object' && value !== null && 'type' in value) ||
  Object.hasOwn(RUN_EVENT_PAYLOADS, String(value.type));

export function parseRunEvent(value: unknown): RunEvent {
  const envelope = EnvelopeSchema.parse(value);
  if (!Object.hasOwn(RUN_EVENT_PAYLOADS, envelope.type)) {
    throw new Error(`Unknown run event type: ${envelope.type}`);
  }
  const type = envelope.type as RunEventType;
  return { ...envelope, type, data: RUN_EVENT_PAYLOADS[type].parse(envelope.data) } as RunEvent;
}

export function isTerminal(event: RunEvent): boolean {
  return event.type === 'run.finished' || event.type === 'run.error';
}

export function encodeRunEvent(event: RunEvent): string {
  return `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

/** Incremental `text/event-stream` decoder. Chunks may split anywhere, even inside a character. */
export class SseDecoder {
  private readonly text = new TextDecoder();
  private buffer = '';
  private data: string[] = [];

  push(chunk: Uint8Array | string): RunEvent[] {
    this.buffer += typeof chunk === 'string' ? chunk : this.text.decode(chunk, { stream: true });
    const events: RunEvent[] = [];
    for (;;) {
      const match = /\r\n|\n|\r/.exec(this.buffer);
      if (!match) break;
      // A trailing CR may be the first half of a CRLF split across chunks.
      if (match[0] === '\r' && match.index === this.buffer.length - 1) break;
      const line = this.buffer.slice(0, match.index);
      this.buffer = this.buffer.slice(match.index + match[0].length);
      if (line === '') {
        const value: unknown = this.data.length ? JSON.parse(this.data.join('\n')) : null;
        // A page that was open during a release does not know the newest events. The rest still counts.
        if (value !== null && isKnown(value)) events.push(parseRunEvent(value));
        this.data = [];
      } else if (line.startsWith('data:')) {
        this.data.push(line.slice(line[5] === ' ' ? 6 : 5));
      }
    }
    return events;
  }
}

/** Drops events already seen, which a reconnect with `Last-Event-ID` can repeat. */
export class RunCursor {
  constructor(public lastSeq = 0) {}

  accept(event: RunEvent): boolean {
    if (event.seq <= this.lastSeq) return false;
    this.lastSeq = event.seq;
    return true;
  }
}

/** `[[r1|the ride]]` in a text: a stop, or a time that the page fills in. */
const REFERENCE = /\[\[([A-Za-z0-9_:.-]{1,40})(?:\|([^\]|]*))?\]\]/g;
export type TextPart = { text: string } | { id: string; label: string };

/** A text cut into plain words and references. */
export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let at = 0;
  for (const match of text.matchAll(REFERENCE)) {
    if (match.index > at) parts.push({ text: text.slice(at, match.index) });
    parts.push({ id: match[1]!, label: match[2] ?? '' });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
/** The words alone, for places that cannot show a link. */
export const plainText = (text: string): string =>
  textParts(text)
    .map((part) => ('text' in part ? part.text : part.label))
    .join('');

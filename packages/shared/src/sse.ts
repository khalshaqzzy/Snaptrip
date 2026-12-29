import { z } from 'zod';
import { ApiErrorSchema, IdSchema, IsoInstantSchema } from './common.js';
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

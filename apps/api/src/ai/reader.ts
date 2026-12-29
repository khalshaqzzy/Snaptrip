import type { Config } from '../config.js';
import { Keyed } from '../core/crypto.js';
import type { ChatModel, ContentPart } from './chat-model.js';

export type Part = { text: string } | { file: Buffer; mimeType: string };
export interface ReaderQuestion {
  system: string;
  parts: Part[];
  /** The answer has to be JSON of this shape. Checked again with Zod after reading. */
  schema: Record<string, unknown>;
  maxTokens: number;
  /** Whose question it is: nobody can use up the money of a day alone. */
  userId: string;
  signal: AbortSignal;
}
export interface ReaderAnswer {
  text: string;
}

/** The model will not look at this. That says something about the file, not about the service. */
export class Refused extends Error {}

/** Reads what is not text: booking files and photos. It gets no tools. */
export abstract class Reader {
  abstract readonly ready: boolean;
  abstract ask(question: ReaderQuestion): Promise<ReaderAnswer>;
}

/**
 * Shows pictures and PDFs directly to Gemini on Vertex AI with strict JSON Schema output,
 * without tools or intermediate OCR (ADR 0012).
 */
export class ModelReader extends Reader {
  readonly ready: boolean;
  private readonly keyed: Keyed;

  constructor(
    private readonly model: ChatModel,
    config: Config,
  ) {
    super();
    this.ready = model.ready;
    this.keyed = new Keyed(config.sessionSecret);
  }

  async ask({ system, parts, schema, maxTokens, userId, signal }: ReaderQuestion) {
    const who = this.keyed.hash('model', userId);
    const content = parts.map(shown);
    const ask = async () => {
      const { message, finish } = await this.model.ask({
        messages: [
          { role: 'system', content: system },
          { role: 'user', content },
        ],
        json: true,
        responseSchema: schema,
        maxTokens,
        userTag: who,
        signal,
      });
      if (finish === 'content_filter') throw new Refused('The model refused the question');
      return message.content;
    };
    // Now and then an answer in this mode is empty. The second one is not.
    return { text: (await ask()).trim() || (await ask()) };
  }
}

const shown = (part: Part): ContentPart =>
  'text' in part
    ? { type: 'text', text: part.text }
    : { type: 'file', mimeType: part.mimeType, data: part.file.toString('base64') };

import { SnaptripError } from '@snaptrip/shared';
import { z } from 'zod';
import type { Config } from '../config.js';
import { Keyed } from '../core/crypto.js';
import type { Runtime } from '../core/runtime.js';
import type { Web } from '../core/web.js';
import type { ChatModel, ContentPart } from './chat-model.js';
import type { Spend } from './spend.js';

export type Part = { text: string } | { file: Buffer; mimeType: string };
export interface ReaderQuestion {
  system: string;
  parts: Part[];
  /** The answer has to be JSON of this shape. It is asked for, not enforced: check what comes. */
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

const PRICE_PER_PAGE_USD = 0.000225;
const PDF = 'application/pdf';
/** Only a few files are read at once for one account, and each takes seconds. */
const BUSY_PAUSES_MS = [2_000, 5_000, 8_000];
/** Now and then a page full of text comes back with none. Asked again, it is there. */
const BLANK_TRIES = 3;
const BLANK_LETTERS = 12;

const PagesSchema = z.object({
  pages: z.array(z.object({ index: z.int(), text: z.string() })).min(1),
});
/** Where a piece of text was on the page, which nobody asks for. */
const POSITIONS = /<｜box｜>.*?<｜\/box｜>|<｜\/?[a-z_]+｜>/gs;

/**
 * Shows pictures to the model Koper thinks with. The text of a PDF is recognized page by page before,
 * by a service that keeps no copy of the file (ADR 0011).
 */
export class ModelReader extends Reader {
  readonly ready: boolean;
  private readonly keyed: Keyed;

  constructor(
    private readonly model: ChatModel,
    private readonly web: Web,
    private readonly config: Config,
    private readonly spend: Spend,
    private readonly runtime: Runtime,
  ) {
    super();
    this.ready = model.ready;
    this.keyed = new Keyed(config.sessionSecret);
  }

  async ask({ system, parts, schema, maxTokens, userId, signal }: ReaderQuestion) {
    const who = this.keyed.hash('model', userId);
    const content = await Promise.all(parts.map((part) => this.shown(part, who, signal)));
    const ask = async () => {
      const { message, finish } = await this.model.ask({
        messages: [
          {
            role: 'system',
            content: `${system}\nAnswer only with JSON that fits this JSON Schema:\n${JSON.stringify(schema)}`,
          },
          { role: 'user', content },
        ],
        json: true,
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

  private async shown(part: Part, who: string, signal: AbortSignal): Promise<ContentPart> {
    if ('text' in part) return { type: 'text', text: part.text };
    if (part.mimeType === PDF) {
      return { type: 'text', text: await this.textOf(part.file, who, signal) };
    }
    const url = `data:${part.mimeType};base64,${part.file.toString('base64')}`;
    return { type: 'image_url', image_url: { url } };
  }

  private async textOf(pdf: Buffer, who: string, signal: AbortSignal): Promise<string> {
    await this.spend.check(who);
    let pages: string[] = [];
    for (let tries = 0; tries < BLANK_TRIES; tries++) {
      pages = await this.pagesOf(pdf, who, signal);
      if (pages.join('').replace(/[^\p{L}\d]/gu, '').length >= BLANK_LETTERS) break;
    }
    return pages.map((text, i) => `Page ${i + 1}:\n${text}`).join('\n\n');
  }

  /** The text of each page, in order. */
  private async pagesOf(pdf: Buffer, who: string, signal: AbortSignal): Promise<string[]> {
    const { apiKey, baseUrl } = this.config.deepseek;
    const body = new FormData();
    body.set('purpose', 'text_recognition');
    // The name can hold the name of a person, so it stays here.
    body.set('file', new Blob([new Uint8Array(pdf)], { type: PDF }), 'booking.pdf');
    const send = () =>
      this.web.fetch(`${baseUrl}/v1/tools/ocr`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body,
        signal,
      });
    let answer = await send();
    for (const pause of BUSY_PAUSES_MS) {
      if (answer.status !== 429 && answer.status !== 503) break;
      await this.runtime.pause(pause, signal);
      answer = await send();
    }
    // It has to answer before it knows the outcome, so a failure can come with status 200.
    const read = PagesSchema.safeParse(answer.ok ? await answer.json() : null);
    if (!read.success) {
      throw Object.assign(
        new SnaptripError('UPSTREAM_DEGRADED', 'The text of this file cannot be read right now'),
        { cause: `status ${answer.status}` },
      );
    }
    const { pages } = read.data;
    await this.spend.add(pages.length * PRICE_PER_PAGE_USD, who);
    return pages
      .sort((a, b) => a.index - b.index)
      .map(({ text }) => text.replace(POSITIONS, '').trim());
  }
}

import { GoogleGenAI } from '@google/genai';
import type { Config } from '../config.js';
import { Keyed } from '../core/crypto.js';
import type { Log } from '../core/log.js';
import type { Spend } from './spend.js';

export type Part = { text: string } | { file: Buffer; mimeType: string };
export interface GeminiQuestion {
  system: string;
  parts: Part[];
  /** The answer has to be JSON of this shape. */
  schema?: Record<string, unknown>;
  /** Looks things up with Google Search. Cannot be combined with a schema. */
  search?: boolean;
  maxTokens: number;
  /** Whose question it is: nobody can use up the money of a day alone. */
  userId: string;
  signal: AbortSignal;
}
export interface GeminiAnswer {
  text: string;
  citations: { title: string; url: string }[];
  /** Has to be shown unchanged next to what was found. */
  searchSuggestionsHtml: string | null;
}

/** For what DeepSeek cannot do: files, pictures and Google Search. It gets no tools of ours. */
export abstract class Gemini {
  abstract readonly ready: boolean;
  abstract ask(question: GeminiQuestion): Promise<GeminiAnswer>;
}

/** Dollars per million tokens and per search, estimated on the high side. */
const PRICE = { input: 0.3, output: 2.5, search: 0.035 };

/** A page or picture is a few hundred tokens; a file has up to twenty. */
const FILE_TOKENS = 6_000;

export class VertexGemini extends Gemini {
  readonly ready: boolean;
  private client: GoogleGenAI | null = null;
  private readonly keyed: Keyed;

  constructor(
    private readonly config: Config,
    private readonly spend: Spend,
    private readonly log: Log,
  ) {
    super();
    this.ready = config.vertex.project !== '';
    this.keyed = new Keyed(config.sessionSecret);
  }

  async ask({ system, parts, schema, search, maxTokens, userId, signal }: GeminiQuestion) {
    const who = this.keyed.hash('model', userId);
    await this.spend.check(who);
    const { project, location, model } = this.config.vertex;
    this.client ??= new GoogleGenAI({ vertexai: true, project, location });
    // Counted before the answer: one that never comes costs money all the same.
    const question = JSON.stringify(parts.filter((part) => 'text' in part)).length / 4;
    const files = parts.filter((part) => 'file' in part).length * FILE_TOKENS;
    await this.count(who, ((question + files) * PRICE.input) / 1e6 + (search ? PRICE.search : 0));
    const answer = await this.client.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: parts.map((part) =>
            'text' in part
              ? part
              : { inlineData: { data: part.file.toString('base64'), mimeType: part.mimeType } },
          ),
        },
      ],
      config: {
        systemInstruction: system,
        maxOutputTokens: maxTokens,
        abortSignal: signal,
        ...(schema && { responseMimeType: 'application/json', responseJsonSchema: schema }),
        ...(search && { tools: [{ googleSearch: {} }] }),
      },
    });
    const used = answer.usageMetadata;
    const output = (used?.candidatesTokenCount ?? 0) + (used?.thoughtsTokenCount ?? 0);
    await this.count(who, (output * PRICE.output) / 1e6);
    const found = answer.candidates?.[0]?.groundingMetadata;
    return {
      text: answer.text ?? '',
      citations: (found?.groundingChunks ?? []).flatMap(({ web }) =>
        web?.uri ? { title: web.title ?? web.uri, url: web.uri } : [],
      ),
      searchSuggestionsHtml: found?.searchEntryPoint?.renderedContent ?? null,
    };
  }

  /** An answer that was paid for is not thrown away because it could not be counted. */
  private async count(who: string, usd: number): Promise<void> {
    await this.spend
      .add(usd, who)
      .catch((error: unknown) => this.log.error('spending not recorded', error));
  }
}

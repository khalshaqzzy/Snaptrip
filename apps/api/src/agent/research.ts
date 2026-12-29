import type { ChatModel } from '../ai/chat-model.js';
import type { Config } from '../config.js';
import { Keyed } from '../core/crypto.js';
import { RESEARCH_PROMPT } from './prompt.js';

export interface Finding {
  text: string;
  /** Only the pages grounded by Google Search. */
  sources: { title: string; url: string }[];
  /** Google's Search Suggestions markup, shown unmodified when present. */
  searchSuggestionsHtml: string | null;
}

/** The answer is short. The rest is for the thought before it. */
const MOST_TOKENS = 6_000;
const NOTHING: Finding = {
  text: 'Nothing useful was found about this.',
  sources: [],
  searchSuggestionsHtml: null,
};

/**
 * Answers one question from the web via Gemini Grounding with Google Search. It runs in a
 * separate call without custom tools, so untrusted web content reaches nobody who could act on it.
 */
export class Research {
  readonly ready: boolean;
  private readonly keyed: Keyed;

  constructor(
    private readonly model: ChatModel,
    config: Config,
  ) {
    this.ready = model.ready;
    this.keyed = new Keyed(config.sessionSecret);
  }

  async lookUp(
    question: string,
    about: string,
    userId: string,
    signal: AbortSignal,
  ): Promise<Finding> {
    const who = this.keyed.hash('model', userId);
    const { message, finish, grounding } = await this.model.ask({
      messages: [
        { role: 'system', content: RESEARCH_PROMPT },
        { role: 'user', content: [question, about].filter(Boolean).join('\n\n') },
      ],
      search: true,
      maxTokens: MOST_TOKENS,
      userTag: who,
      signal,
    });
    if (finish === 'content_filter') return NOTHING;
    const sources = grounding?.citations ?? [];
    const searchSuggestionsHtml = grounding?.searchSuggestionsHtml ?? null;
    const text = message.content.trim();
    const grounded =
      sources.length > 0 || ((grounding?.queries ?? 0) > 0 && Boolean(searchSuggestionsHtml));
    // Without a grounded search result it is only what the model believes.
    if (!grounded || !text) return NOTHING;
    return {
      text,
      sources,
      searchSuggestionsHtml,
    };
  }
}

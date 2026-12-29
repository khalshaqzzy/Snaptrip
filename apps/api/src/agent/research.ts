import type { ChatModel } from '../ai/chat-model.js';
import type { WebPage, WebSearch } from '../ai/web-search.js';
import type { Config } from '../config.js';
import { Keyed } from '../core/crypto.js';
import { RESEARCH_PROMPT } from './prompt.js';

export interface Finding {
  text: string;
  /** Only the pages that the text rests on. */
  sources: { title: string; url: string }[];
}

/** The answer is short. The rest is for the thought before it. */
const MOST_TOKENS = 6_000;
const NOTHING: Finding = { text: 'Nothing useful was found about this.', sources: [] };
/** "[1]" or "[1, 3]", and also "[1, May 2026]", which a model likes to write. */
const MARK = /\s*\[(\d+(?:\s*,\s*\d+(?=\s*[,\]]))*)(?:,[^\]]*)?\]/g;

/**
 * Answers one question from the web. What pages say is read by a question of its own that has no
 * tools, so a page that gives orders reaches nobody who could follow them.
 */
export class Research {
  readonly ready: boolean;
  private readonly keyed: Keyed;

  constructor(
    private readonly search: WebSearch,
    private readonly model: ChatModel,
    config: Config,
  ) {
    this.ready = search.ready;
    this.keyed = new Keyed(config.sessionSecret);
  }

  async lookUp(
    question: string,
    about: string,
    userId: string,
    signal: AbortSignal,
  ): Promise<Finding> {
    const who = this.keyed.hash('model', userId);
    const pages = await this.search.find(question, who, signal);
    if (!pages.length) return NOTHING;
    const { message } = await this.model.ask({
      messages: [
        { role: 'system', content: RESEARCH_PROMPT },
        { role: 'user', content: [question, about, ...pages.map(asText)].join('\n\n') },
      ],
      maxTokens: MOST_TOKENS,
      userTag: who,
      signal,
    });
    const used = new Set<WebPage>();
    for (const [, numbers] of message.content.matchAll(MARK)) {
      for (const n of numbers!.split(',')) {
        const page = pages[Number(n) - 1];
        if (page) used.add(page);
      }
    }
    // Without a source it is only what the model believes.
    if (!used.size) return NOTHING;
    return {
      text: message.content.replace(MARK, '').trim(),
      sources: [...used].map(({ title, url }) => ({ title, url })),
    };
  }
}

const asText = ({ title, site, date, text }: WebPage, i: number) =>
  `[${i + 1}] ${title} (${site}${date ? `, ${date}` : ''})\n${text}`;

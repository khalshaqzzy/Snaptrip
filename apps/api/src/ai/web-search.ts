import { SnaptripError } from '@snaptrip/shared';
import { z } from 'zod';
import type { Config } from '../config.js';
import type { Web } from '../core/web.js';
import type { Spend } from './spend.js';

export interface WebPage {
  title: string;
  url: string;
  site: string;
  /** Day it was published, when the page says so. */
  date: string | null;
  /** The part of the page that is about the question. */
  text: string;
}

const PRICE_USD = 0.00075;
const TIMEOUT_MS = 8_000;
/** Shops of tours repeat each other, so more are asked for than are used. */
const ASKED = 12;
const MOST_PAGES = 6;
/** The service calls 1.5 and more good. Below this a page is about something else. */
const LEAST_SCORE = 1;
const MOST_TEXT = 1_500;

const AnswerSchema = z.object({
  results: z.array(
    z.object({
      title: z.string(),
      url: z.url({ protocol: /^https?$/ }),
      summary: z.string(),
      rerank_score: z.number().catch(LEAST_SCORE),
      site_name: z.string().nullish().catch(null),
      date: z.string().nullish().catch(null),
    }),
  ),
});

/** Pages about a question, from the search service of DeepSeek (ADR 0011). */
export class WebSearch {
  readonly ready: boolean;

  constructor(
    private readonly web: Web,
    private readonly config: Config,
    private readonly spend: Spend,
  ) {
    this.ready = config.deepseek.apiKey !== '';
  }

  /** In the languages the traveler and Koper write in, and one page of each site. */
  async find(query: string, who: string, signal: AbortSignal): Promise<WebPage[]> {
    await this.spend.check(who);
    const { apiKey, baseUrl } = this.config.deepseek;
    const answer = await this.web.fetch(`${baseUrl}/v1/tools/search`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: `${query} lang:id,en`, ori_question: query, count: ASKED }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    if (!answer.ok) {
      throw Object.assign(
        new SnaptripError('UPSTREAM_DEGRADED', 'The web cannot be searched right now'),
        { cause: `status ${answer.status}` },
      );
    }
    await this.spend.add(PRICE_USD, who);
    const { results } = AnswerSchema.parse(await answer.json());
    const sites = new Set<string>();
    return results
      .filter(({ url, summary, rerank_score: score }) => {
        const { hostname } = new URL(url);
        const use = score >= LEAST_SCORE && summary.trim() !== '' && !sites.has(hostname);
        if (use) sites.add(hostname);
        return use;
      })
      .slice(0, MOST_PAGES)
      .map(({ title, url, summary, site_name: site, date }) => ({
        title: title.trim() || new URL(url).hostname,
        // The service adds a mark for the part of the page.
        url: url.replace(/#\d+$/, ''),
        site: site ?? new URL(url).hostname,
        date: date?.slice(0, 10) ?? null,
        text: summary.slice(0, MOST_TEXT),
      }));
  }
}

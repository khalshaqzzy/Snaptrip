import { Gemini, type GeminiAnswer, type GeminiQuestion } from '../../src/ai/gemini.js';

/** Says what the test wants and remembers what it was asked. */
export class FakeGemini extends Gemini {
  ready = true;
  asked: GeminiQuestion[] = [];
  reply: (question: GeminiQuestion) => Partial<GeminiAnswer> | Promise<Partial<GeminiAnswer>> =
    () => {
      throw new Error('The test did not expect a question');
    };

  async ask(question: GeminiQuestion): Promise<GeminiAnswer> {
    this.asked.push(question);
    return {
      text: '',
      citations: [],
      searchSuggestionsHtml: null,
      ...(await this.reply(question)),
    };
  }
}

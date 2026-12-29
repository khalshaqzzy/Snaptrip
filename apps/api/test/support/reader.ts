import { Reader, type ReaderAnswer, type ReaderQuestion } from '../../src/ai/reader.js';

/** Says what the test wants and remembers what it was asked. */
export class FakeReader extends Reader {
  ready = true;
  asked: ReaderQuestion[] = [];
  reply: (question: ReaderQuestion) => Partial<ReaderAnswer> | Promise<Partial<ReaderAnswer>> =
    () => {
      throw new Error('The test did not expect a question');
    };

  async ask(question: ReaderQuestion): Promise<ReaderAnswer> {
    this.asked.push(question);
    return {
      text: '',
      ...(await this.reply(question)),
    };
  }
}

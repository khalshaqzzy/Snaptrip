import { beforeEach, describe, expect, it } from 'vitest';
import { ChatModel } from '../../src/ai/chat-model.js';
import { ModelReader, Refused, type Part } from '../../src/ai/reader.js';
import type { Spend } from '../../src/ai/spend.js';
import { readConfig } from '../../src/config.js';
import type { Log } from '../../src/core/log.js';
import { Runtime } from '../../src/core/runtime.js';
import { fakeChatModel } from '../support/chat-model.js';
import { FakeWeb } from '../support/web.js';

const config = readConfig({ DEEPSEEK_API_KEY: 'a-test-key', SESSION_SECRET: 'x'.repeat(32) });
let web: FakeWeb;
let spent: number;
let reader: ModelReader;

beforeEach(() => {
  web = new FakeWeb();
  spent = 0;
  const spend = {
    check: () => Promise.resolve(),
    add: (usd: number) => {
      spent += usd;
      return Promise.resolve();
    },
  } as unknown as Spend;
  const log = { warn: () => {}, error: () => {} } as unknown as Log;
  const runtime = new Runtime();
  runtime.pause = () => Promise.resolve();
  reader = new ModelReader(
    new ChatModel(web, config, runtime, log, spend),
    web,
    config,
    spend,
    runtime,
  );
});

const ask = (...parts: Part[]) =>
  reader.ask({
    system: 'Read it.',
    parts,
    schema: { type: 'object' },
    maxTokens: 100,
    userId: 'ana',
    signal: AbortSignal.timeout(5_000),
  });
const pdf = { file: Buffer.from('%PDF-'), mimeType: 'application/pdf' };

describe('reading files', () => {
  it('shows a picture to the model, without tools or an account', async () => {
    const asked = fakeChatModel(web, { text: '{"a":1}' });
    const file = Buffer.from('picture');
    expect(await ask({ text: 'Photo 1:' }, { file, mimeType: 'image/jpeg' })).toEqual({
      text: '{"a":1}',
    });
    const [question] = asked;
    expect(question!.messages[1]!.content).toEqual([
      { type: 'text', text: 'Photo 1:' },
      {
        type: 'image_url',
        image_url: { url: `data:image/jpeg;base64,${file.toString('base64')}` },
      },
    ]);
    expect(question).toMatchObject({
      response_format: { type: 'json_object' },
      reasoning_effort: 'high',
    });
    expect(question!.messages[0]!.content).toContain('JSON Schema:\n{"type":"object"}');
    expect(question!.tools).toBeUndefined();
    expect(JSON.stringify(question)).not.toContain('ana"');
  });

  it('recognizes the text of a PDF first and keeps the pages apart', async () => {
    web.on('/v1/tools/ocr', () => ({
      pages: [
        { index: 0, text: '<｜ref｜>Hotel<｜/ref｜><｜box｜>[[5, 4, 9, 9]]<｜/box｜> Ubud' },
        { index: 1, text: 'Total Rp 900.000' },
      ],
    }));
    const asked = fakeChatModel(web, { text: '{}' });
    await ask(pdf);
    expect(asked[0]!.messages[1]!.content).toEqual([
      { type: 'text', text: 'Page 1:\nHotel Ubud\n\nPage 2:\nTotal Rp 900.000' },
    ]);
    expect(spent).toBeGreaterThan(0.00045);
  });

  it('asks again for a PDF that comes back without its text', async () => {
    const texts = ['', '---', 'Contoh Rail, Surabaya to Malang'];
    web.on('/v1/tools/ocr', () => ({ pages: [{ index: 0, text: texts.shift()! }] }));
    const asked = fakeChatModel(web, { text: '{}' });
    await ask(pdf);
    expect(asked[0]!.messages[1]!.content).toEqual([
      { type: 'text', text: 'Page 1:\nContoh Rail, Surabaya to Malang' },
    ]);
    // A page can really be empty, and then the answer is about that.
    web.on('/v1/tools/ocr', () => ({ pages: [{ index: 0, text: '' }] }));
    web.calls = [];
    fakeChatModel(web, { text: '{}' });
    await ask(pdf);
    expect(web.to('/ocr')).toHaveLength(3);
  });

  it('says so when the text cannot be recognized, also with status 200', async () => {
    const asked = fakeChatModel(web, { text: '{}' });
    web.on('/v1/tools/ocr', () => ({ error: { message: 'OCR did not finish in time' } }));
    await expect(ask(pdf)).rejects.toMatchObject({ code: 'UPSTREAM_DEGRADED' });
    web.calls = [];
    web.on('/v1/tools/ocr', () => new Response('busy', { status: 429 }));
    await expect(ask(pdf)).rejects.toMatchObject({ code: 'UPSTREAM_DEGRADED' });
    expect(web.to('/ocr')).toHaveLength(4);
    expect(asked).toHaveLength(0);
  });

  it('asks once more when the answer is empty', async () => {
    const asked = fakeChatModel(web, { text: '   ' }, { text: '{}' });
    expect(await ask({ text: 'x' })).toEqual({ text: '{}' });
    expect(asked).toHaveLength(2);
  });

  it('tells a refusal from a failure', async () => {
    fakeChatModel(web, { text: '', finish: 'content_filter' });
    await expect(ask({ text: 'x' })).rejects.toBeInstanceOf(Refused);
    const risk = { error: { message: 'Content Exists Risk', type: 'invalid_request_error' } };
    const asked = fakeChatModel(web, () => Response.json(risk, { status: 400 }));
    await expect(ask({ text: 'x' })).rejects.toBeInstanceOf(Refused);
    expect(asked).toHaveLength(1);
    fakeChatModel(web, () => Response.json({ error: { message: 'Wrong' } }, { status: 400 }));
    await expect(ask({ text: 'x' })).rejects.toMatchObject({ code: 'UPSTREAM_DEGRADED' });
  });
});

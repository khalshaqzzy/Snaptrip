import { beforeEach, describe, expect, it } from 'vitest';
import { ChatModel } from '../../src/ai/chat-model.js';
import type { CloudAuth } from '../../src/ai/cloud-auth.js';
import { ModelReader, Refused, type Part } from '../../src/ai/reader.js';
import type { Spend } from '../../src/ai/spend.js';
import { readConfig } from '../../src/config.js';
import type { Log } from '../../src/core/log.js';
import { Runtime } from '../../src/core/runtime.js';
import { fakeChatModel } from '../support/chat-model.js';
import { FakeWeb } from '../support/web.js';

const config = readConfig({ GOOGLE_CLOUD_PROJECT: 'test-project', SESSION_SECRET: 'x'.repeat(32) });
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
  const auth: CloudAuth = { token: () => Promise.resolve('test-token') };
  const log = { warn: () => {}, error: () => {} } as unknown as Log;
  const runtime = new Runtime();
  runtime.pause = () => Promise.resolve();
  reader = new ModelReader(new ChatModel(web, auth, config, runtime, log, spend), config);
});

const ask = (...parts: Part[]) =>
  reader.ask({
    system: 'Read it.',
    parts,
    schema: { type: 'object', properties: { a: { type: 'integer' } } },
    maxTokens: 100,
    userId: 'ana',
    signal: AbortSignal.timeout(5_000),
  });
const pdf = { file: Buffer.from('%PDF-1.7'), mimeType: 'application/pdf' };

describe('reading files', () => {
  it('shows a picture directly to Vertex AI with responseJsonSchema, without tools or an account', async () => {
    const asked = fakeChatModel(web, { text: '{"a":1}' });
    const file = Buffer.from('picture');
    expect(await ask({ text: 'Photo 1:' }, { file, mimeType: 'image/jpeg' })).toEqual({
      text: '{"a":1}',
    });
    const [question] = asked;
    expect(question!.contents[0]!.parts).toEqual([
      { text: 'Photo 1:' },
      { inlineData: { mimeType: 'image/jpeg', data: file.toString('base64') } },
    ]);
    expect(question!.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      responseJsonSchema: { type: 'object', properties: { a: { type: 'integer' } } },
      thinkingConfig: { thinkingLevel: 'MEDIUM' },
    });
    expect(question!.generationConfig?.thinkingConfig?.includeThoughts).toBeUndefined();
    expect(question!.tools).toBeUndefined();
    expect(JSON.stringify(question)).not.toContain('ana"');
    expect(spent).toBeGreaterThan(0);
  });

  it('sends a PDF natively as inlineData without calling a separate OCR endpoint', async () => {
    const asked = fakeChatModel(web, { text: '{"a":2}' });
    expect(await ask(pdf, { text: 'Read the bookings.' })).toEqual({ text: '{"a":2}' });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.contents[0]!.parts).toEqual([
      { inlineData: { mimeType: 'application/pdf', data: pdf.file.toString('base64') } },
      { text: 'Read the bookings.' },
    ]);
  });

  it('asks once more when the answer is empty', async () => {
    const asked = fakeChatModel(web, { text: '   ' }, { text: '{}' });
    expect(await ask({ text: 'x' })).toEqual({ text: '{}' });
    expect(asked).toHaveLength(2);
  });

  it('tells a safety refusal from an upstream failure', async () => {
    fakeChatModel(web, { text: '', finish: 'SAFETY' });
    await expect(ask({ text: 'x' })).rejects.toBeInstanceOf(Refused);
    fakeChatModel(web, { blockReason: 'PROHIBITED_CONTENT' });
    await expect(ask({ text: 'x' })).rejects.toBeInstanceOf(Refused);
    fakeChatModel(web, () => Response.json({ error: { message: 'Invalid' } }, { status: 400 }));
    await expect(ask({ text: 'x' })).rejects.toMatchObject({ code: 'UPSTREAM_DEGRADED' });
  });
});

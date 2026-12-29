import { beforeEach, describe, expect, it } from 'vitest';
import { ThoughtRelay } from '../../src/agent/koper.js';
import { ChatModel, ModelRefused, type ChatMessage } from '../../src/ai/chat-model.js';
import { isPermanentAuthError, type CloudAuth } from '../../src/ai/cloud-auth.js';
import type { Spend } from '../../src/ai/spend.js';
import { readConfig } from '../../src/config.js';
import type { Log } from '../../src/core/log.js';
import { Runtime } from '../../src/core/runtime.js';
import { fakeChatModel } from '../support/chat-model.js';
import { FakeWeb } from '../support/web.js';

const config = readConfig({ GOOGLE_CLOUD_PROJECT: 'snaptrip-dev', SESSION_SECRET: 'x'.repeat(32) });
let web: FakeWeb;
let spent: number;
let model: ChatModel;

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
  const auth: CloudAuth = { token: () => Promise.resolve('test-bearer') };
  const log = { warn: () => {}, error: () => {} } as unknown as Log;
  const runtime = new Runtime();
  runtime.pause = () => Promise.resolve();
  model = new ChatModel(web, auth, config, runtime, log, spend);
});

describe('ChatModel on Vertex AI', () => {
  it('streams thought summaries, preserves opaque thoughtSignature across parallel tool calls, and respects mayCall=false', async () => {
    const asked = fakeChatModel(
      web,
      {
        thought: '**Planning**\n\nChecking places and flights.',
        signature: 'opaque_sig_round_1',
        calls: [
          ['search_flights', {}],
          ['search_places', { names: ['Ubud'] }],
        ],
      },
      {
        thought: '**Wrapping up**\n\nWriting final answer.',
        text: 'Ready',
      },
    );
    const thoughts: { delta: string; reset?: boolean }[] = [];
    const messages: ChatMessage[] = [
      { role: 'system', content: 'System prompt' },
      { role: 'user', content: 'Plan Bali' },
    ];
    const tools = [
      { name: 'search_flights', description: 'Fares', parameters: { type: 'object' } },
      { name: 'search_places', description: 'Places', parameters: { type: 'object' } },
    ];
    const first = await model.ask({
      messages,
      tools,
      mayCall: true,
      maxTokens: 4_000,
      userTag: 'u1',
      signal: AbortSignal.timeout(5_000),
      onThought: async (delta, reset) => {
        thoughts.push({ delta, reset });
      },
    });
    expect(first.finish).toBe('tool_calls');
    expect(first.message.content).toBe('');
    expect(first.message.tool_calls).toHaveLength(2);
    expect(thoughts.map((t) => t.delta).join('')).toBe(
      '**Planning**\n\nChecking places and flights.',
    );
    expect(asked[0]!.generationConfig?.thinkingConfig).toEqual({
      thinkingLevel: 'MEDIUM',
      includeThoughts: true,
    });
    expect(asked[0]!.toolConfig).toEqual({ functionCallingConfig: { mode: 'AUTO' } });

    messages.push(
      first.message,
      {
        role: 'tool',
        tool_call_id: first.message.tool_calls![0]!.id,
        name: 'search_flights',
        content: 'o1',
      },
      {
        role: 'tool',
        tool_call_id: first.message.tool_calls![1]!.id,
        name: 'search_places',
        content: 'p1',
      },
      { role: 'user', content: 'Answer now.' },
    );
    const second = await model.ask({
      messages,
      tools,
      mayCall: false,
      maxTokens: 2_000,
      userTag: 'u1',
      signal: AbortSignal.timeout(5_000),
    });
    expect(second.finish).toBe('stop');
    expect(second.message.content).toBe('Ready');
    expect(asked[1]!.toolConfig).toEqual({ functionCallingConfig: { mode: 'NONE' } });
    // Model turn echoed with opaque thoughtSignature, and no `thought: true` summary parts.
    const modelTurn = asked[1]!.contents.find((c) => c.role === 'model')!;
    expect(modelTurn.parts[0]!.thoughtSignature).toBe('opaque_sig_round_1');
    expect(modelTurn.parts.some((p) => p.thought)).toBe(false);
    // Consecutive tool answers grouped into one user turn, kept separate from following user text.
    const toolTurn = asked[1]!.contents.at(-2)!;
    expect(toolTurn.role).toBe('user');
    expect(toolTurn.parts.map((p) => p.functionResponse?.name)).toEqual([
      'search_flights',
      'search_places',
    ]);
    expect(asked[1]!.contents.at(-1)).toEqual({ role: 'user', parts: [{ text: 'Answer now.' }] });
    // Includes prompt + cached + output + thoughts tokens in Spend.
    expect(spent).toBeGreaterThan(0);
  });

  it('supports Google Search grounding and captures citations and Search Suggestions', async () => {
    const asked = fakeChatModel(web, {
      text: 'Nyepi is on 8 March 2027.',
      grounding: {
        citations: [
          { title: 'Calendar', url: 'https://example.test/nyepi' },
          { title: 'Duplicate', url: 'https://example.test/nyepi' },
        ],
        searchSuggestionsHtml: '<div>nyepi 2027</div>',
        queries: ['nyepi bali 2027'],
      },
    });
    const answer = await model.ask({
      messages: [{ role: 'user', content: 'When is Nyepi?' }],
      search: true,
      maxTokens: 2_000,
      userTag: 'u1',
      signal: AbortSignal.timeout(5_000),
    });
    expect(asked[0]!.tools).toEqual([{ googleSearch: {} }]);
    expect(answer.grounding).toEqual({
      citations: [{ title: 'Calendar', url: 'https://example.test/nyepi' }],
      searchSuggestionsHtml: '<div>nyepi 2027</div>',
      queries: 1,
    });
  });

  it('retries 429 and resets partial thoughts, but refuses 403 immediately', async () => {
    const asked = fakeChatModel(web, () => new Response('rate limited', { status: 429 }), {
      thought: 'Clean retry',
      text: 'Done',
    });
    const events: { delta: string; reset?: boolean }[] = [];
    const answer = await model.ask({
      messages: [{ role: 'user', content: 'Hi' }],
      maxTokens: 1_000,
      userTag: 'u1',
      signal: AbortSignal.timeout(5_000),
      onThought: async (delta, reset) => {
        events.push({ delta, reset });
      },
    });
    expect(asked).toHaveLength(2);
    expect(answer.message.content).toBe('Done');
    expect(events.some((e) => e.reset)).toBe(true);

    fakeChatModel(web, () => new Response('forbidden', { status: 403 }));
    await expect(
      model.ask({
        messages: [{ role: 'user', content: 'Hi' }],
        maxTokens: 1_000,
        userTag: 'u1',
        signal: AbortSignal.timeout(5_000),
      }),
    ).rejects.toBeInstanceOf(ModelRefused);
  });

  it('hands out the words of an answer as they come, and says when a try is void', async () => {
    // The first stream ends in the middle, without a reason to stop.
    const half =
      'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Half"}]}}]}\n\n';
    fakeChatModel(
      web,
      () => new Response(half, { headers: { 'content-type': 'text/event-stream' } }),
      { text: 'A whole answer, in more than one piece' },
    );
    let words = '';
    const resets: string[] = [];
    await model.ask({
      messages: [{ role: 'user', content: 'Hi' }],
      maxTokens: 1_000,
      userTag: 'u1',
      signal: AbortSignal.timeout(5_000),
      onText: async (delta, reset) => {
        if (reset) resets.push(words);
        words = reset ? '' : words + delta;
      },
    });
    expect(resets).toEqual(['Half']);
    expect(words).toBe('A whole answer, in more than one piece');
  });

  it('retries transient auth failures and refuses permanent credential errors', async () => {
    let tries = 0;
    const transientAuth: CloudAuth = {
      token: async () => {
        if (++tries === 1) throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
        return 'ok-token';
      },
    };
    const log = { warn: () => {}, error: () => {} } as unknown as Log;
    const runtime = new Runtime();
    runtime.pause = () => Promise.resolve();
    const spend = {
      check: () => Promise.resolve(),
      add: () => Promise.resolve(),
    } as unknown as Spend;
    const transientModel = new ChatModel(web, transientAuth, config, runtime, log, spend);
    fakeChatModel(web, { text: 'Recovered' });
    const recovered = await transientModel.ask({
      messages: [{ role: 'user', content: 'Hi' }],
      maxTokens: 500,
      userTag: 'u1',
      signal: AbortSignal.timeout(5_000),
    });
    expect(recovered.message.content).toBe('Recovered');
    expect(tries).toBe(2);

    const permanentAuth: CloudAuth = {
      token: async () => {
        throw Object.assign(new Error('Could not load the default credentials'), {
          code: 'ENOENT',
        });
      },
    };
    const permanentModel = new ChatModel(web, permanentAuth, config, runtime, log, spend);
    await expect(
      permanentModel.ask({
        messages: [{ role: 'user', content: 'Hi' }],
        maxTokens: 500,
        userTag: 'u1',
        signal: AbortSignal.timeout(5_000),
      }),
    ).rejects.toBeInstanceOf(ModelRefused);
  });

  it('flushes a final SSE frame without trailing newline and skips malformed citation URLs', async () => {
    const payload = JSON.stringify({
      candidates: [
        {
          content: { role: 'model', parts: [{ text: 'Trailing ok' }] },
          finishReason: 'STOP',
          groundingMetadata: {
            groundingChunks: [
              { web: { title: 'Bad', uri: 'https://bad url' } },
              { web: { title: 'Good', uri: 'https://good.example/info' } },
            ],
          },
        },
      ],
    });
    fakeChatModel(
      web,
      () => new Response(`data: ${payload}`, { headers: { 'content-type': 'text/event-stream' } }),
    );
    const answer = await model.ask({
      messages: [{ role: 'user', content: 'Info?' }],
      search: true,
      maxTokens: 500,
      userTag: 'u1',
      signal: AbortSignal.timeout(5_000),
    });
    expect(answer.message.content).toBe('Trailing ok');
    expect(answer.grounding?.citations).toEqual([
      { title: 'Good', url: 'https://good.example/info' },
    ]);
  });

  it('omits functionResponse.id when the model omits functionCall.id and ignores whitespace Search Suggestions', async () => {
    const noIdFrame = JSON.stringify({
      candidates: [
        {
          content: {
            role: 'model',
            parts: [{ functionCall: { name: 'read_trip', args: {} } }],
          },
          finishReason: 'STOP',
          groundingMetadata: {
            searchEntryPoint: { renderedContent: '   \n\t  ' },
          },
        },
      ],
    });
    const asked = fakeChatModel(
      web,
      () =>
        new Response(`data: ${noIdFrame}\n\n`, {
          headers: { 'content-type': 'text/event-stream' },
        }),
      { text: 'All read.' },
    );
    const messages: ChatMessage[] = [{ role: 'user', content: 'Check trip' }];
    const r1 = await model.ask({
      messages,
      maxTokens: 500,
      userTag: 'u1',
      signal: AbortSignal.timeout(5_000),
    });
    expect(r1.grounding?.searchSuggestionsHtml).toBeUndefined();
    const call = r1.message.tool_calls?.[0];
    expect(call?.modelId).toBe(false);
    messages.push(r1.message, {
      role: 'tool',
      tool_call_id: call!.id,
      modelId: call!.modelId,
      name: call!.function.name,
      content: '{"ok":true}',
    });
    await model.ask({
      messages,
      maxTokens: 500,
      userTag: 'u1',
      signal: AbortSignal.timeout(5_000),
    });
    const sent = asked[1] as {
      contents: Array<{
        role: string;
        parts: Array<{ functionCall?: { id?: string }; functionResponse?: { id?: string } }>;
      }>;
    };
    const modelTurn = sent.contents.find((c) => c.role === 'model');
    const toolTurn = sent.contents.find((c) => c.parts.some((p) => p.functionResponse));
    expect(modelTurn?.parts[0]?.functionCall).not.toHaveProperty('id');
    expect(toolTurn?.parts[0]?.functionResponse).not.toHaveProperty('id');
  });

  it('classifies corrupt credential shapes as permanent and HTTP 408 as transient', () => {
    expect(isPermanentAuthError(new Error('Invalid JSON key file: bad syntax'))).toBe(true);
    expect(
      isPermanentAuthError(new Error('Unable to find credentials in current environment')),
    ).toBe(true);
    expect(isPermanentAuthError({ code: 'MISSING_CREDENTIALS' })).toBe(true);
    expect(isPermanentAuthError({ code: 'ERR_OSSL_UNSUPPORTED' })).toBe(true);
    expect(isPermanentAuthError({ response: { status: 408 } })).toBe(false);
    expect(isPermanentAuthError({ response: { status: 429 } })).toBe(false);
    expect(isPermanentAuthError({ response: { status: 503 } })).toBe(false);
  });

  it('ThoughtRelay preserves UTF-16 surrogate pairs, respects paragraph break threshold, and resets retries cleanly', async () => {
    const emitted: Array<{ text: string; fresh?: boolean; reset?: boolean }> = [];
    const relay = new ThoughtRelay({
      emit: (event) => {
        if (event.type === 'thought.delta') emitted.push(event.data);
        return Promise.resolve();
      },
    });
    // Short heading + paragraph break below THOUGHT_MIN_BREAK_CHARS (60) waits until flush/size.
    relay.nextRound();
    await relay.push('**Plan**\n\nShort');
    expect(emitted).toHaveLength(0);
    await relay.flush();
    expect(emitted).toEqual([{ text: '**Plan**\n\nShort', fresh: true }]);

    // Aborted retry followed by zero-thought completion emits empty reset.
    await relay.push('', true);
    await relay.flush();
    expect(emitted.at(-1)).toEqual({ text: '', reset: true });

    // Remaining 1 code unit with a 2-unit emoji + pending reset does not split surrogates and still resets.
    emitted.length = 0;
    const edgeRelay = new ThoughtRelay({
      emit: (event) => {
        if (event.type === 'thought.delta') emitted.push(event.data);
        return Promise.resolve();
      },
    });
    edgeRelay.nextRound();
    await edgeRelay.push(`${'a'.repeat(3_999)}🌴${'x'.repeat(55_998)}`);
    await edgeRelay.flush();
    edgeRelay.nextRound();
    await edgeRelay.push('y');
    await edgeRelay.flush();
    await edgeRelay.push('🌴', true);
    await edgeRelay.flush();
    expect(emitted.at(-1)).toEqual({ text: '', reset: true });
    for (const chunk of emitted) {
      expect(chunk.text).not.toMatch(
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
      );
    }
  });
});

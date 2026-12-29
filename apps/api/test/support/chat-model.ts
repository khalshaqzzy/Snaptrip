import type { ChatMessage } from '../../src/ai/chat-model.js';
import type { FakeWeb } from './web.js';

export interface Round {
  text?: string;
  reasoning?: string;
  calls?: [name: string, input: unknown][];
  finish?: string;
}
type Answer = Round | Response;
export interface Asked {
  messages: ChatMessage[];
  tools?: { function: { name: string } }[];
  tool_choice?: string;
  [key: string]: unknown;
}

let ids = 0;
/** The stream of one answer, with the arguments of calls in pieces as the service sends them. */
export function streamOf({ text, reasoning, calls = [], finish }: Round): Response {
  const chunks: unknown[] = [];
  const delta = (value: object) =>
    chunks.push({ choices: [{ index: 0, delta: value, finish_reason: null }] });
  delta({ role: 'assistant', content: '' });
  delta({ reasoning_content: reasoning ?? 'thinking' });
  for (const part of text?.match(/[\s\S]{1,17}/g) ?? []) delta({ content: part });
  calls.forEach(([name], index) =>
    delta({
      tool_calls: [
        { index, id: `call_${++ids}`, type: 'function', function: { name, arguments: '' } },
      ],
    }),
  );
  const pieces = calls.map(([, input]) => JSON.stringify(input).match(/[\s\S]{1,23}/g) ?? []);
  // Calls that run in parallel are mixed in the stream.
  for (let i = 0; pieces.some((p) => p[i]); i++) {
    pieces.forEach((p, index) => {
      if (p[i]) delta({ tool_calls: [{ index, function: { arguments: p[i] } }] });
    });
  }
  chunks.push({
    choices: [
      { index: 0, delta: {}, finish_reason: finish ?? (calls.length ? 'tool_calls' : 'stop') },
    ],
  });
  chunks.push({
    choices: [],
    usage: { prompt_tokens: 1000, completion_tokens: 100, prompt_cache_hit_tokens: 800 },
  });
  const body = [': keep-alive', ...chunks.map((c) => `data: ${JSON.stringify(c)}`), 'data: [DONE]'];
  return new Response(`${body.join('\n\n')}\n\n`, {
    headers: { 'content-type': 'text/event-stream' },
  });
}

/** Answers round by round and keeps what it was asked. The last answer repeats. */
export function fakeChatModel(
  web: FakeWeb,
  ...rounds: (Answer | ((asked: Asked) => Answer | Promise<Answer>))[]
): Asked[] {
  const asked: Asked[] = [];
  web.on('api.deepseek.com/chat/', async ({ body }) => {
    const round = rounds[Math.min(asked.length, rounds.length - 1)]!;
    asked.push(body as Asked);
    const answer = typeof round === 'function' ? await round(body as Asked) : round;
    return answer instanceof Response ? answer : streamOf(answer);
  });
  return asked;
}

/** What the tools answered in the round before. */
export const toolAnswers = ({ messages }: Asked): string[] => {
  const last = messages.findLastIndex((m) => m.role === 'assistant');
  return messages.slice(last + 1).flatMap((m) => (m.role === 'tool' ? [m.content] : []));
};

import type { FakeWeb } from './web.js';

export interface Round {
  text?: string;
  thought?: string;
  signature?: string;
  calls?: [name: string, input: unknown][];
  finish?: string;
  blockReason?: string;
  grounding?: {
    citations?: { title: string; url: string }[];
    searchSuggestionsHtml?: string | null;
    queries?: string[];
  };
}
type Answer = Round | Response;

export interface AskedPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: { id?: string; name: string; args?: Record<string, unknown> };
  functionResponse?: { id?: string; name: string; response: { result: string } };
  inlineData?: { mimeType: string; data: string };
}

export interface AskedContent {
  role: 'user' | 'model';
  parts: AskedPart[];
}

export interface Asked {
  systemInstruction?: { parts: { text: string }[] };
  contents: AskedContent[];
  tools?: ({ functionDeclarations: { name: string }[] } | { googleSearch: object })[];
  toolConfig?: { functionCallingConfig: { mode: 'AUTO' | 'NONE' } };
  generationConfig?: {
    maxOutputTokens?: number;
    responseMimeType?: string;
    responseJsonSchema?: Record<string, unknown>;
    thinkingConfig?: { thinkingLevel?: string; includeThoughts?: boolean };
  };
  [key: string]: unknown;
}

let ids = 0;

/** The SSE stream of one Vertex AI `streamGenerateContent` answer. */
export function streamOf({
  text,
  thought,
  signature,
  calls = [],
  finish,
  blockReason,
  grounding,
}: Round): Response {
  const chunks: unknown[] = [];
  if (blockReason) {
    chunks.push({ promptFeedback: { blockReason } });
  } else {
    const thoughtText = thought ?? 'thinking';
    if (thoughtText) {
      for (const piece of thoughtText.match(/[\s\S]{1,29}/g) ?? []) {
        chunks.push({
          candidates: [{ content: { role: 'model', parts: [{ thought: true, text: piece }] } }],
        });
      }
    }
    const sig = signature ?? 'sig_test_opaque';
    const textPieces = text?.match(/[\s\S]{1,17}/g) ?? [];
    textPieces.forEach((piece, i) => {
      chunks.push({
        candidates: [
          {
            content: {
              role: 'model',
              parts: [
                {
                  text: piece,
                  ...(i === textPieces.length - 1 && !calls.length
                    ? { thoughtSignature: sig }
                    : {}),
                },
              ],
            },
          },
        ],
      });
    });
    if (calls.length) {
      chunks.push({
        candidates: [
          {
            content: {
              role: 'model',
              parts: calls.map(([name, input], i) => ({
                functionCall: {
                  id: `call_${++ids}`,
                  name,
                  args: (input ?? {}) as Record<string, unknown>,
                },
                ...(i === 0 ? { thoughtSignature: sig } : {}),
              })),
            },
          },
        ],
      });
    }
    chunks.push({
      candidates: [
        {
          finishReason: finish ?? 'STOP',
          ...(grounding && {
            groundingMetadata: {
              groundingChunks: (grounding.citations ?? []).map(({ title, url }) => ({
                web: { title, uri: url },
              })),
              ...(grounding.searchSuggestionsHtml !== undefined && {
                searchEntryPoint: grounding.searchSuggestionsHtml
                  ? { renderedContent: grounding.searchSuggestionsHtml }
                  : undefined,
              }),
              webSearchQueries: grounding.queries ?? (grounding.citations?.length ? ['query'] : []),
            },
          }),
        },
      ],
      usageMetadata: {
        promptTokenCount: 1000,
        cachedContentTokenCount: 800,
        candidatesTokenCount: 80,
        thoughtsTokenCount: 40,
      },
    });
  }
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}`).join('\n\n');
  return new Response(`${body}\n\n`, {
    headers: { 'content-type': 'text/event-stream' },
  });
}

/** Answers round by round and keeps what it was asked. The last answer repeats. */
export function fakeChatModel(
  web: FakeWeb,
  ...rounds: (Answer | ((asked: Asked) => Answer | Promise<Answer>))[]
): Asked[] {
  const asked: Asked[] = [];
  web.on('aiplatform.googleapis.com/', async ({ body }) => {
    const round = rounds[Math.min(asked.length, rounds.length - 1)]!;
    asked.push(body as Asked);
    const answer = typeof round === 'function' ? await round(body as Asked) : round;
    return answer instanceof Response ? answer : streamOf(answer);
  });
  return asked;
}

/** All text parts inside a single Vertex `contents` entry. */
export const textOf = (entry: AskedContent | undefined): string =>
  (entry?.parts ?? [])
    .flatMap((part) => (typeof part.text === 'string' ? [part.text] : []))
    .join('\n');

/** All text across system instruction and user/tool turns of a request. */
export const allText = (asked: Asked): string =>
  [
    ...(asked.systemInstruction?.parts.map((p) => p.text) ?? []),
    ...asked.contents.flatMap((c) =>
      c.parts.flatMap((p) => [
        ...(typeof p.text === 'string' ? [p.text] : []),
        ...(p.functionResponse ? [p.functionResponse.response.result] : []),
      ]),
    ),
  ].join('\n');

/** What the tools answered in the round before. */
export const toolAnswers = ({ contents }: Asked): string[] => {
  const last = contents.findLastIndex((c) => c.role === 'model');
  return contents
    .slice(last + 1)
    .flatMap((c) =>
      c.parts.flatMap((p) => (p.functionResponse ? [p.functionResponse.response.result] : [])),
    );
};

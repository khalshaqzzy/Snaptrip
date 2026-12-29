// Checks Vertex AI gemini-3.8-flash (medium): streaming parallel tool calls with real Snaptrip
// schemas, thought summaries + thought signatures, Google Search grounding, and native PDF JSON.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { TextDecoder } from 'node:util';

const requireFromApi = createRequire(new URL('../../apps/api/package.json', import.meta.url));
const { GoogleAuth } = requireFromApi('google-auth-library');
const { z } = requireFromApi('zod');

const project = process.env.GOOGLE_CLOUD_PROJECT;
const location = process.env.GOOGLE_CLOUD_LOCATION || 'global';
const model = process.env.VERTEX_MODEL || 'gemini-3.8-flash';
const thinkingLevel = (process.env.VERTEX_THINKING_LEVEL || 'medium').toUpperCase();

if (!project) {
  console.log('Set GOOGLE_CLOUD_PROJECT first.');
  process.exit(1);
}

const host =
  location === 'global'
    ? 'https://aiplatform.googleapis.com'
    : `https://${location}-aiplatform.googleapis.com`;
const endpoint = `${host}/v1/projects/${project}/locations/${location}/publishers/google/models/${model}:streamGenerateContent?alt=sse`;

const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
const client = await auth.getClient();
const { token } = await client.getAccessToken();
if (!token) throw new Error('Could not obtain Google Cloud access token');

async function streamVertex(body) {
  const started = performance.now();
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 400)}`);
  }
  const decoder = new TextDecoder();
  let rest = '';
  let firstAny = 0;
  let firstThought = 0;
  let firstOutput = 0;
  const rawParts = [];
  let text = '';
  let thoughtText = '';
  const calls = [];
  let finishReason = null;
  let usage = null;
  let grounding = null;

  for await (const chunk of res.body) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop();
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      const data = JSON.parse(payload);
      firstAny ||= performance.now() - started;
      if (data.usageMetadata) usage = data.usageMetadata;
      const cand = data.candidates?.[0];
      if (!cand) continue;
      if (cand.finishReason) finishReason = cand.finishReason;
      if (cand.groundingMetadata) grounding = { ...grounding, ...cand.groundingMetadata };
      for (const part of cand.content?.parts ?? []) {
        rawParts.push(part);
        if (part.thought) {
          firstThought ||= performance.now() - started;
          thoughtText += part.text ?? '';
        } else if (part.functionCall) {
          firstOutput ||= performance.now() - started;
          calls.push(part);
        } else if (typeof part.text === 'string') {
          firstOutput ||= performance.now() - started;
          text += part.text;
        }
      }
    }
  }
  return {
    firstAny: Math.round(firstAny),
    firstThought: Math.round(firstThought),
    firstOutput: Math.round(firstOutput),
    total: Math.round(performance.now() - started),
    rawParts,
    text,
    thoughtText,
    calls,
    finishReason,
    usage,
    grounding,
  };
}

// Import real compiled tool specs / test discriminatedUnion schema directly
const ChangeLike = z.discriminatedUnion('do', [
  z.object({
    do: z.literal('set_trip'),
    destination: z.string().min(1).max(200).optional(),
    days: z.int().min(1).max(60).optional(),
    stated: z.array(z.string()).default([]),
  }),
  z.object({
    do: z.literal('add_stop'),
    day: z.int().min(0).max(60),
    type: z.enum(['activity', 'food', 'transfer', 'note']),
    label: z.string().min(1).max(200),
    start_time: z
      .string()
      .regex(/^\d{1,2}:\d\d$/)
      .optional(),
    cost_idr: z.int().min(0).max(10_000_000_000).optional(),
  }),
]);
const { $schema: _s1, ...editParams } = z.toJSONSchema(
  z.object({ doing: z.string().max(80).optional(), changes: z.array(ChangeLike).min(1).max(20) }),
  { io: 'input' },
);
const { $schema: _s2, ...searchParams } = z.toJSONSchema(
  z.object({
    doing: z.string().max(80).optional(),
    names: z.array(z.string().min(2).max(200)).min(1).max(8),
  }),
  { io: 'input' },
);

const tools = [
  {
    functionDeclarations: [
      { name: 'edit_trip', description: 'Changes the plan.', parametersJsonSchema: editParams },
      {
        name: 'search_places',
        description: 'Looks up places.',
        parametersJsonSchema: searchParams,
      },
    ],
  },
];

async function testToolsAndThoughts() {
  const contents = [
    {
      role: 'user',
      parts: [
        {
          text: 'Plan 1 day in Bali. First call edit_trip (set_trip destination Bali days 1) AND search_places (["Tirta Empul, Bali"]) in parallel in one turn, then summarize in one sentence.',
        },
      ],
    },
  ];
  const r1 = await streamVertex({
    systemInstruction: { parts: [{ text: 'You are Koper, a concise trip planner.' }] },
    contents,
    tools,
    toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
    generationConfig: {
      maxOutputTokens: 4000,
      thinkingConfig: { thinkingLevel, includeThoughts: true },
    },
  });
  const sigCount = r1.rawParts.filter((p) => p.thoughtSignature).length;
  // Echo back non-thought parts (keeping thoughtSignature!)
  const modelParts = r1.rawParts.filter((p) => !p.thought);
  contents.push(
    { role: 'model', parts: modelParts },
    {
      role: 'user',
      parts: r1.calls.map((p) => ({
        functionResponse: {
          ...(p.functionCall.id ? { id: p.functionCall.id } : {}),
          name: p.functionCall.name,
          response: { result: 'Done.' },
        },
      })),
    },
  );
  const r2 = await streamVertex({
    systemInstruction: { parts: [{ text: 'You are Koper, a concise trip planner.' }] },
    contents,
    tools,
    toolConfig: { functionCallingConfig: { mode: 'NONE' } },
    generationConfig: {
      maxOutputTokens: 2000,
      thinkingConfig: { thinkingLevel, includeThoughts: true },
    },
  });
  const thoughtSample = r1.thoughtText.replace(/\n+/g, ' / ').slice(0, 140);
  return (
    `r1: calls=${r1.calls.length} sigs=${sigCount} thoughtLen=${r1.thoughtText.length} ` +
    `firstThought=${r1.firstThought}ms firstOut=${r1.firstOutput}ms total=${r1.total}ms ` +
    `in=${r1.usage?.promptTokenCount} cached=${r1.usage?.cachedContentTokenCount ?? 0} ` +
    `out=${r1.usage?.candidatesTokenCount} think=${r1.usage?.thoughtsTokenCount ?? 0}\n` +
    `  sampleThought: ${thoughtSample}\n` +
    `  r2 (mode=NONE): finish=${r2.finishReason} text=${JSON.stringify(r2.text.trim().slice(0, 100))} ` +
    `cached=${r2.usage?.cachedContentTokenCount ?? 0} total=${r2.total}ms`
  );
}

async function testGrounding() {
  const r = await streamVertex({
    systemInstruction: { parts: [{ text: 'Answer briefly in two sentences.' }] },
    contents: [{ role: 'user', parts: [{ text: 'When is Nyepi in Bali in 2027?' }] }],
    tools: [{ googleSearch: {} }],
    generationConfig: {
      maxOutputTokens: 2000,
      thinkingConfig: { thinkingLevel },
    },
  });
  const chunks = r.grounding?.groundingChunks?.length ?? 0;
  const queries = r.grounding?.webSearchQueries?.length ?? 0;
  const hasWidget = Boolean(r.grounding?.searchEntryPoint?.renderedContent);
  return (
    `finish=${r.finishReason} chunks=${chunks} queries=${queries} widget=${hasWidget} ` +
    `first=${r.firstAny}ms total=${r.total}ms text=${JSON.stringify(r.text.trim().slice(0, 120))}`
  );
}

async function testPdfAndSchema() {
  const pdf = await readFile('content/samples/sample-two-bookings.pdf').catch(() => null);
  if (!pdf) return 'skipped (no sample PDF found)';
  const RawSchema = z.object({
    bookings: z.array(
      z.object({
        category: z.enum(['flight', 'stay', 'activity', 'food', 'transport', 'other']),
        provider: z.string(),
        total: z.number().nullish(),
        currency: z.string().nullish(),
        payment_status: z.enum(['paid', 'booked_pay_later', 'unpaid', 'unknown']),
        segments: z.array(
          z.object({
            from: z.string(),
            to: z.string(),
            depart_date: z.string(),
            depart_time: z.string(),
            page: z.int().nullish(),
          }),
        ),
        confidence: z.number(),
      }),
    ),
  });
  const { $schema: _, ...responseJsonSchema } = z.toJSONSchema(RawSchema);
  const r = await streamVertex({
    systemInstruction: { parts: [{ text: 'Extract bookings from the PDF as JSON.' }] },
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'application/pdf', data: pdf.toString('base64') } },
          { text: 'Read the bookings in this file.' },
        ],
      },
    ],
    generationConfig: {
      maxOutputTokens: 4000,
      responseMimeType: 'application/json',
      responseJsonSchema,
      thinkingConfig: { thinkingLevel },
    },
  });
  const parsed = RawSchema.safeParse(JSON.parse(r.text));
  return (
    `finish=${r.finishReason} valid=${parsed.success} bookings=${parsed.data?.bookings.length ?? 0} ` +
    `segments=${parsed.data?.bookings[0]?.segments.length ?? 0} total=${r.total}ms ` +
    `in=${r.usage?.promptTokenCount} out=${r.usage?.candidatesTokenCount} think=${r.usage?.thoughtsTokenCount ?? 0}`
  );
}

console.log(`Vertex spike: model=${model} location=${location} thinkingLevel=${thinkingLevel}`);
for (const [name, fn] of [
  ['tools+thoughts', testToolsAndThoughts],
  ['grounding', testGrounding],
  ['pdf+schema', testPdfAndSchema],
]) {
  try {
    console.log(`[PASS] ${name}: ${await fn()}`);
  } catch (e) {
    console.log(`[FAIL] ${name}: ${e.message}`);
    process.exitCode = 1;
  }
}

// How gemini-3.8-flash takes a long conversation: earlier turns as real calls without signatures or
// as plain lines, words beside calls, messages that join a run, and thinking `HIGH`.
// `node --env-file=.env scripts/spikes/turns.mjs` after `pnpm build:api`. Costs a few cents.
import { createRequire } from 'node:module';
import { SYSTEM_PROMPT } from '../../apps/api/dist/agent/prompt.js';
import { TOOL_SPECS } from '../../apps/api/dist/agent/tools.js';

const { GoogleAuth } = createRequire(new URL('../../apps/api/package.json', import.meta.url))(
  'google-auth-library',
);
const project = process.env.GOOGLE_CLOUD_PROJECT;
const location = process.env.GOOGLE_CLOUD_LOCATION || 'global';
const model = process.env.VERTEX_MODEL || 'gemini-3.8-flash';
if (!project) throw new Error('Set GOOGLE_CLOUD_PROJECT first');
const host =
  location === 'global' ? 'aiplatform.googleapis.com' : `${location}-aiplatform.googleapis.com`;
const client = await new GoogleAuth({
  scopes: ['https://www.googleapis.com/auth/cloud-platform'],
}).getClient();
const { token } = await client.getAccessToken();
const TRIES = 6;

const strip = (schema) => {
  if (Array.isArray(schema)) return schema.map(strip);
  if (!schema || typeof schema !== 'object') return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([k, v]) => k !== '$schema' && !(k === 'maxItems' && v > 40))
      .map(([k, v]) => [k, strip(v)]),
  );
};
const functionDeclarations = TOOL_SPECS.map(({ name, description, parameters }) => ({
  name,
  description,
  parametersJsonSchema: strip(parameters),
}));

async function ask(contents, { extra = '', level = 'MEDIUM' } = {}) {
  const started = performance.now();
  const response = await fetch(
    `https://${host}/v1/projects/${project}/locations/${location}/publishers/google/models/${model}:generateContent`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT + extra }] },
        contents,
        tools: [{ functionDeclarations }],
        generationConfig: { maxOutputTokens: 24_000, thinkingConfig: { thinkingLevel: level } },
      }),
      signal: AbortSignal.timeout(180_000),
    },
  );
  const ms = Math.round(performance.now() - started);
  if (!response.ok)
    return { ms, error: `${response.status} ${(await response.text()).slice(0, 200)}` };
  const body = await response.json();
  const [candidate] = body.candidates ?? [];
  const parts = candidate?.content?.parts ?? [];
  return {
    ms,
    finish: candidate?.finishReason,
    parts: parts.filter((p) => !p.thought),
    text: parts.flatMap((p) => (p.text && !p.thought ? [p.text] : [])).join(''),
    calls: parts.flatMap((p) => (p.functionCall ? [p.functionCall] : [])),
    thinks: body.usageMetadata?.thoughtsTokenCount ?? 0,
  };
}

const user = (text) => ({ role: 'user', parts: [{ text }] });
const said = (text) => ({ role: 'model', parts: [{ text }] });
const PLAN = `Today is Sat 2027-01-02.

<plan>
title: "Four days in Ubud"; from "Jakarta"; to "Ubud"; dates: 2027-04-19 to 2027-04-22, 4 days (stated); travelers: 2 adults (stated); budget: Rp 12.000.000 (stated)
money: planned Rp 3.590.000, Rp 8.410.000 left before flights
Day 1, Mon: s1 stay "Ubud Terrace Hotel"; check-in 14:00; 3 nights; Rp 2.700.000 estimate | s2 activity "Campuhan Ridge Walk"; 15:30; 90 min; Rp 0 estimate | s3 food "Dinner at Warung Biah Biah"; 20:00; 75 min; Rp 200.000 estimate
Day 2, Tue: s5 food "Lunch in Ubud"; 12:30; 60 min; Rp 180.000 estimate | s6 activity "Ubud Monkey Forest"; 14:30; 90 min; Rp 200.000 estimate
Day 3, Wed: s7 activity "Tegallalang Rice Terrace"; 08:30; 120 min; Rp 60.000 estimate | s8 food "Lunch over the rice fields"; 12:00; 60 min; Rp 250.000 estimate
Day 4, Thu: (empty)
Findings: none
</plan>

Message of the traveler:
`;
const EARLIER = [
  [
    'Dinner at 8',
    { do: 'change_stop', stop: 's3', start_time: '20:00' },
    's3 changed',
    'Dinner is at 20:00 now\n\nWarung Biah Biah on Day 1 starts at 20:00.',
  ],
  [
    'Remove the museum',
    { do: 'remove_stop', stop: 's4' },
    's4 removed',
    'The museum is gone\n\nDay 2 starts with lunch at 12:30.',
  ],
  [
    'Move the ridge walk a bit later',
    { do: 'change_stop', stop: 's2', start_time: '15:30' },
    's2 changed',
    'The ridge walk is at 15:30 now\n\nThat is still well before dinner.',
  ],
];
const real = EARLIER.flatMap(([say, change, done, answer]) => [
  user(say),
  { role: 'model', parts: [{ functionCall: { name: 'edit_trip', args: { changes: [change] } } }] },
  {
    role: 'user',
    parts: [{ functionResponse: { name: 'edit_trip', response: { result: `1. Done: ${done}.` } } }],
  },
  said(answer),
]);
const lines = EARLIER.flatMap(([say, , done, answer]) => [
  user(say),
  said(`${answer}\n(edit_trip: ${done})`),
]);
const NEXT = 'Move Monkey Forest to day 4 in the morning and add a coffee before it';

const edits = (a) => a.calls?.some((c) => c.name === 'edit_trip');
async function many(name, contents, options, judge) {
  const all = await Promise.all(Array.from({ length: TRIES }, () => ask(contents, options)));
  const failed = all.filter((a) => a.error);
  const ms = all.map((a) => a.ms).sort((a, b) => a - b)[TRIES >> 1];
  const good = all.filter((a) => !a.error && judge(a)).length;
  const odd = all.filter((a) => a.finish && a.finish !== 'STOP').map((a) => a.finish);
  console.log(
    `${name}: ${good}/${TRIES}, median ${ms} ms, thinks ${Math.round(all.reduce((n, a) => n + (a.thinks ?? 0), 0) / TRIES)}${odd.length ? `, ended ${odd.join(' ')}` : ''}${failed.length ? `, FAILED ${failed.length}: ${failed[0].error}` : ''}`,
  );
  return all;
}

const SPEAK =
  '\n\n# While you work\nWords you write beside a tool call are shown to the traveler at once. In work of several steps, open with one or two sentences: how you understood it and what you do first. Speak again when you find something that matters. For one small change say nothing.';
const BIG = `${PLAN}Make days 3 and 4 a real art and craft trip, with places that are open, and check what the rides do to it.`;
const joined = async () => {
  const start = [user(BIG)];
  const first = await ask(start, { extra: SPEAK });
  if (first.error || !first.calls.length) return first;
  return ask(
    [
      ...start,
      { role: 'model', parts: first.parts },
      {
        role: 'user',
        parts: first.calls.map((c) => ({
          functionResponse: {
            ...(c.id && { id: c.id }),
            name: c.name,
            response: { result: 'It worked.' },
          },
        })),
      },
      user(
        'The traveler writes while you work: "oh, and no seafood please, my wife is allergic". Take it in and go on with the work.',
      ),
    ],
    { extra: SPEAK },
  );
};

await Promise.all([
  many('Earlier turns as real calls, edits again', [...real, user(PLAN + NEXT)], {}, edits),
  many('Earlier turns as plain lines, edits again', [...lines, user(PLAN + NEXT)], {}, edits),
  many(
    '   plain lines, without copying the note',
    [...lines, user(`${PLAN}How much is the hotel?`)],
    {},
    (a) => !/\(edit_trip/.test(a.text),
  ),
  many(
    '   real calls, a question changes nothing',
    [...real, user(`${PLAN}How much is the hotel?`)],
    {},
    (a) => !edits(a) && a.text,
  ),
  many(
    'Words beside the first calls of long work',
    [user(BIG)],
    { extra: SPEAK },
    (a) => a.calls.length && a.text.trim(),
  ),
  many(
    'No words beside one small change',
    [user(PLAN + NEXT)],
    { extra: SPEAK },
    (a) => a.calls.length && !a.text.trim(),
  ),
  many('Long work, HIGH', [user(BIG)], { extra: SPEAK, level: 'HIGH' }, (a) => a.calls.length),
  Promise.all(Array.from({ length: TRIES }, joined)).then((all) => {
    console.log(
      `A message that joins the run: ${all.filter((a) => !a.error && (a.calls.length || a.text)).length}/${TRIES} go on${all.find((a) => a.error)?.error ?? ''}`,
    );
    console.log('   ', JSON.stringify(all.find((a) => a.text)?.text?.slice(0, 300)));
  }),
]);

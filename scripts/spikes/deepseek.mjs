// Checks the agent loop's model: streamed parallel tool calls, reasoning sent back, usage. No dependencies.
import { TextDecoder } from 'node:util';

const base = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
const model = process.env.DEEPSEEK_MODEL || 'deepseek-flash';
const effort = process.env.DEEPSEEK_REASONING_EFFORT || 'low';
const key = process.env.DEEPSEEK_API_KEY;
if (!key) {
  console.log('Set DEEPSEEK_API_KEY first.');
  process.exit(1);
}

const query = { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] };
const tools = ['search_flights', 'search_places'].map((name) => ({
  type: 'function',
  function: { name, description: name.replace('_', ' '), parameters: query },
}));

async function turn(messages) {
  const started = performance.now();
  const answer = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages,
      tools,
      stream: true,
      stream_options: { include_usage: true },
      reasoning_effort: effort,
      max_tokens: 4000,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  const message = { role: 'assistant', content: '', reasoning_content: '', tool_calls: [] };
  let first = 0;
  let finish = null;
  let usage = null;
  let rest = '';
  const decoder = new TextDecoder();
  for await (const chunk of answer.body) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data: ') || line === 'data: [DONE]') continue;
      const part = JSON.parse(line.slice(6));
      usage = part.usage ?? usage;
      const choice = part.choices?.[0];
      if (!choice) continue;
      first ||= performance.now() - started;
      finish = choice.finish_reason ?? finish;
      message.content += choice.delta.content ?? '';
      message.reasoning_content += choice.delta.reasoning_content ?? '';
      for (const call of choice.delta.tool_calls ?? []) {
        const at = (message.tool_calls[call.index] ??= {
          id: call.id,
          type: 'function',
          function: { name: call.function.name, arguments: '' },
        });
        at.function.arguments += call.function.arguments ?? '';
      }
    }
  }
  if (!message.tool_calls.length) delete message.tool_calls;
  const total = performance.now() - started;
  console.log(
    `${finish}: calls=${message.tool_calls?.length ?? 0} reasoning=${message.reasoning_content.length > 0} ` +
      `first=${first | 0}ms total=${total | 0}ms tokens=${usage?.prompt_tokens}+${usage?.completion_tokens} ` +
      `cached=${usage?.prompt_cache_hit_tokens ?? 0}`,
  );
  return message;
}

try {
  const messages = [
    {
      role: 'user',
      content:
        'Plan one day in Bali from Jakarta. First call search_flights once and search_places twice (temple, coffee) in parallel, then answer in one sentence.',
    },
  ];
  const asked = await turn(messages);
  messages.push(asked);
  for (const call of asked.tool_calls ?? []) {
    JSON.parse(call.function.arguments);
    messages.push({ role: 'tool', tool_call_id: call.id, content: 'ok: sample' });
  }
  const answered = await turn(messages);
  console.log(`second turn: ${answered.content ? 'text' : 'no text'}`);
} catch (error) {
  console.log(`FAIL ${String(error.message).slice(0, 160)}`);
  process.exitCode = 1;
}

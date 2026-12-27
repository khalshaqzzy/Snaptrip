// Checks the Kiwi MCP search-flight tool in IDR for two domestic routes.
const date = (days) => {
  const d = new Date(Date.now() + days * 864e5).toISOString().slice(0, 10).split('-');
  return `${d[2]}/${d[1]}/${d[0]}`;
};

async function rpc(method, params) {
  const res = await fetch('https://mcp.kiwi.com', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  const data = text.match(/^data: (.*)$/m)?.[1] ?? text;
  const json = JSON.parse(data);
  if (json.error) throw new Error(json.error.message);
  return json.result;
}

const { tools } = await rpc('tools/list', {});
const search = tools.find((t) => t.name === 'search-flight');
console.log('tools:', tools.map((t) => t.name).join(', '));
console.log('params:', Object.keys(search.inputSchema.properties).join(', '));

await Promise.all(
  ['DPS', 'YIA'].map(async (flyTo) => {
    const t0 = performance.now();
    const base = {
      flyFrom: 'CGK',
      flyTo,
      departureDate: date(45),
      currency: 'IDR',
      allow_self_transfer: false,
    };
    const run = async (adults) => {
      const r = await rpc('tools/call', {
        name: 'search-flight',
        arguments: { ...base, returnDate: date(48), adults },
      });
      return { r, body: r.structuredContent ?? JSON.parse(r.content[0].text) };
    };
    const [one, two] = await Promise.all([run(1), run(2)]);
    const bytes = JSON.stringify(two.r).length;
    const its = two.body.itineraries ?? [];
    const first = its[0];
    console.log(
      `CGK-${flyTo}: isError=${Boolean(two.r.isError)} results=${its.length} currency=${two.body.currency} bytes=${bytes} ${(performance.now() - t0) | 0}ms`,
    );
    if (!first) return console.log(JSON.stringify(two.body).slice(0, 300));
    console.log(
      `  cheapest 1 adult=${one.body.itineraries[0]?.price} 2 adults=${first.price} intPrice=${Number.isInteger(first.price)} inbound=${Boolean(first.inbound)} keys=${Object.keys(first).join(',')}`,
    );
  }),
);

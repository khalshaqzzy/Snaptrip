// Fails when a production web build contains mock code or a server credential name.
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
const forbidden = [
  'SNAPTRIP_MOCK_PROVIDER',
  'mock_oauth_state',
  'GOOGLE_MAPS_SERVER_API_KEY',
  'SESSION_SECRET',
];
const files = (await readdir(dist, { recursive: true })).filter((f) =>
  /\.(js|html|css|map)$/.test(f),
);
if (!files.some((f) => f.endsWith('.js')))
  throw new Error('No web bundle found; run the build first');
for (const file of files) {
  const text = await readFile(dist + file, 'utf8');
  const hit = forbidden.find((s) => text.includes(s));
  if (hit) throw new Error(`${file} contains ${hit}`);
}
console.log(`Checked ${files.length} bundle files`);

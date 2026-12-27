// Starts the compiled API with plain Node and checks that it can use the compiled shared package.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const port = await new Promise((resolve) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});
const main = fileURLToPath(new URL('../apps/api/dist/main.js', import.meta.url));
const api = spawn(process.execPath, [main], {
  env: { ...process.env, PORT: String(port) },
  stdio: 'inherit',
});
try {
  let body;
  for (let i = 0; i < 50 && !body && api.exitCode === null; i++) {
    await new Promise((r) => setTimeout(r, 200));
    body = await fetch(`http://127.0.0.1:${port}/api/health`).then(
      (r) => r.json(),
      () => undefined,
    );
  }
  if (body?.status !== 'ok' || body.tripSchemaVersion !== 1)
    throw new Error('The compiled API did not become healthy');
  console.log('Compiled API loads @snaptrip/shared');
} finally {
  api.kill();
}

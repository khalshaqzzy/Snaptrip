// Starts the real API with replaced providers for the browser tests. Playwright runs this.
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const { module } = await runnerImport(`${root}apps/api/test/e2e/serve.ts`, {
  configFile: false,
  root,
  logLevel: 'error',
  resolve: { alias: { '@snaptrip/shared': `${root}packages/shared/src/index.ts` } },
});
const stop = await module.serve(Number(process.env.API_PORT), process.env.APP_ORIGIN);
console.log('The API for browser tests is ready');
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    void stop().finally(() => process.exit(0));
  });
}

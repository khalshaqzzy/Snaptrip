// The API and the web app together, both rebuilt on change. Needs a migrated database:
// pnpm db:wait && pnpm db:migrate && pnpm seed:import
import { spawn, spawnSync } from 'node:child_process';

const built = spawnSync('pnpm build:api', { shell: true, stdio: 'inherit' });
if (built.status !== 0) process.exit(built.status ?? 1);

const env = { ...process.env, VITE_DATA_PROVIDER: 'http' };
const tasks = [
  'pnpm --filter @snaptrip/shared exec tsc -p tsconfig.build.json --watch --preserveWatchOutput',
  'pnpm --filter @snaptrip/api exec tsc -p tsconfig.build.json --watch --preserveWatchOutput',
  'node --watch --watch-preserve-output --env-file-if-exists=.env apps/api/dist/main.js',
  'pnpm --filter @snaptrip/web dev',
].map((command) => spawn(command, { shell: true, stdio: 'inherit', env, detached: true }));

let stopping = false;
/** Each task leads a group of its own, so what it started ends with it. */
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const { pid } of tasks) {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      // It has ended already.
    }
  }
  process.exitCode = code;
}
for (const task of tasks) task.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

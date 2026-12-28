// Local gate. Independent checks run together; anything that needs build output waits for it.
import { spawn } from 'node:child_process';

function run(name, command) {
  const start = performance.now();
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true });
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => {
      console.log(
        `${code === 0 ? 'PASS' : 'FAIL'}  ${name}  ${((performance.now() - start) / 1000).toFixed(1)}s`,
      );
      if (code !== 0) console.log(output);
      resolve(code === 0);
    });
  });
}

const independent = [
  run('format', 'pnpm format:check'),
  run('lint', 'pnpm lint'),
  run('compose config', 'docker compose config --quiet'),
  run('secret scan', 'pnpm secrets:scan'),
  run('whitespace', 'git diff --check HEAD'),
];
const built = await run('build', 'pnpm build');
const afterBuild = built
  ? [
      run('typecheck', 'pnpm --parallel -r typecheck'),
      run('api import', 'pnpm test:esm'),
      run('web bundle', 'node scripts/check-web-bundle.mjs'),
    ]
  : [];
const checks = await Promise.all([...independent, ...afterBuild]);
// Some unit tests measure time, so nothing else may run beside them.
const results = [...checks, await run('unit tests', 'pnpm test:unit')];
process.exit(built && results.every(Boolean) ? 0 : 1);

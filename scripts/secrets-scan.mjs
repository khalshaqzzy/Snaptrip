// Scans the full history plus every file that could be committed. Requires gitleaks on PATH.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const gitleaks = (...args) => {
  const r = spawnSync(
    'gitleaks',
    [...args, '--config', '.gitleaks.toml', '--redact', '--no-banner'],
    { stdio: 'inherit' },
  );
  if (r.error) throw new Error('gitleaks is not installed (brew install gitleaks)');
  if (r.status !== 0) process.exit(r.status ?? 1);
};
gitleaks('git', '.');

const dir = mkdtempSync(join(tmpdir(), 'snaptrip-secrets-'));
try {
  const list = execFileSync('git', ['ls-files', '-coz', '--exclude-standard'], {
    encoding: 'utf8',
  });
  for (const file of list.split('\0').filter((f) => f && existsSync(f)))
    cpSync(file, join(dir, file));
  gitleaks('dir', dir);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

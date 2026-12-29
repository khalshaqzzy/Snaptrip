// The reader and judge: Claude Opus through the command line program, without tools or project files.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'snaptrip-judge-'));
export let judgeUsd = 0;

export async function askClaude(system: string, text: string, schema: object): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await once(system, text, schema);
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
}

function once(system: string, text: string, schema: object): Promise<any> {
  return new Promise((done, fail) => {
    const child = spawn(
      'claude',
      [
        '-p',
        '--model',
        'claude-opus-5-6',
        '--effort',
        'medium',
        '--tools',
        '',
        '--safe-mode',
        '--strict-mcp-config',
        '--no-session-persistence',
        '--output-format',
        'json',
        '--system-prompt',
        system,
        '--json-schema',
        JSON.stringify(schema),
      ],
      { cwd: home, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let [out, err] = ['', ''];
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', () => {
      try {
        const answer = JSON.parse(out);
        judgeUsd += answer.total_cost_usd ?? 0;
        if (!answer.structured_output) throw new Error('no structured answer');
        done(answer.structured_output);
      } catch (error) {
        fail(
          new Error(
            `The judge did not answer: ${String(error)} ${err.slice(0, 300)} ${out.slice(0, 300)}`,
          ),
        );
      }
    });
    child.stdin.end(text);
  });
}

/** Runs the work a few at a time. */
export async function inTurns<T>(
  all: T[],
  jobs: number,
  work: (one: T) => Promise<void>,
): Promise<void> {
  const queue = [...all];
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) await work(next);
    }),
  );
}

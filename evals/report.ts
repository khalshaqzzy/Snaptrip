// Puts two graded versions side by side as Markdown: `node evals/report.ts --a old --b new`.
// It only reads what run, grade and judge have written.
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { untooled } from './counts.ts';
import type { Grade } from './grade.ts';
import type { Record_ } from './transcript.ts';

const { values: args } = parseArgs({
  options: {
    a: { type: 'string', default: 'old' },
    b: { type: 'string', default: 'new' },
    out: { type: 'string', default: '.data/evals' },
  },
});
const read = async (file: string) => JSON.parse(await readFile(file, 'utf8'));

interface Played {
  grade: Grade;
  record: Record_;
}
async function version(name: string): Promise<Played[]> {
  const dir = join(args.out, name);
  const files = (await readdir(dir)).filter((f) => f.endsWith('.grade.json')).sort();
  return Promise.all(
    files.map(async (f) => ({
      grade: await read(join(dir, f)),
      record: await read(join(dir, f.replace('.grade', ''))),
    })),
  );
}
const both = [await version(args.a), await version(args.b)] as const;

const median = (all: number[]) => {
  const sorted = [...all].sort((x, y) => x - y);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)]! : NaN;
};
const sum = (all: number[]) => all.reduce((x, y) => x + y, 0);
const percent = (part: number, all: number) => (all ? `${Math.round((100 * part) / all)}%` : '–');
const seconds = (ms: number) => (Number.isNaN(ms) ? '–' : `${(ms / 1000).toFixed(1)} s`);
const table = (head: string[], rows: string[][]) =>
  [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

const long = (all: Played[]) => all.filter((p) => p.grade.scenario !== 'quick');
const quick = (all: Played[]) => all.filter((p) => p.grade.scenario === 'quick');
const known = (all: Played[]) => all.flatMap((p) => p.grade.checks).filter((c) => c.ok !== null);
const passed = (all: Played[]) => known(all).filter((c) => c.ok).length;
const runs = (all: Played[]) => all.flatMap((p) => p.record.turns.flatMap((t) => t.runs));
const changes = (all: Played[]) =>
  sum(
    all.flatMap((p) =>
      p.record.models
        .flatMap((m) => m.calls ?? [])
        .map((c) => (c.name === 'edit_trip' ? (c.args.changes?.length ?? 0) : 0)),
    ),
  );
const refused = (all: Played[]) =>
  sum(
    all.flatMap((p) =>
      p.record.models.flatMap((m) => m.answers ?? []).map((a) => a.match(/NOT done/g)?.length ?? 0),
    ),
  );
const without = (all: Played[], what: 'forced' | 'corrected') =>
  sum(all.map((p) => untooled(p.record)[what]));
/** As the page shows it: the words of a link without its mark. */
const shown = (text: string) => text.replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1');
const letters = (all: Played[]) =>
  median(runs(all).map((r) => r.headline.length + shown(r.text).length));

// --- the measures ----------------------------------------------------------------------------------

const row = (name: string, measure: (all: Played[]) => string) => [name, ...both.map(measure)];
const scenarios = [...new Set(both.flat().map((p) => p.grade.scenario))].sort();
const clean = (all: Played[]) =>
  scenarios.filter(
    (s) =>
      s !== 'quick' &&
      all.filter((p) => p.grade.scenario === s && p.grade.checks.every((c) => c.ok !== false))
        .length >= 2,
  ).length;
const first = (all: Played[], of: 'firstSignMs' | 'firstWordsMs') =>
  seconds(median(runs(all).flatMap((r) => r[of] ?? [])));

console.log(
  table(
    ['Measure', args.a, args.b],
    [
      row('Checks passed', (v) => {
        const all = long(v);
        return `${passed(all)} of ${known(all).length} (${percent(passed(all), known(all).length)})`;
      }),
      row('Scenarios without a failed check in two trials or more', (v) => String(clean(v))),
      row('Quick check', (v) => `${passed(quick(v))} of ${known(quick(v)).length}`),
      row('Quick check, median time of an answer', (v) =>
        seconds(median(runs(quick(v)).map((r) => r.ms))),
      ),
      row('Quick check, median length of an answer', (v) => `${letters(quick(v))} characters`),
      row('Endings forced on Koper', (v) => String(without(long(v), 'forced'))),
      row('Answers written again for a wrong amount', (v) => String(without(long(v), 'corrected'))),
      row('Turns of 5 steps or more in which Koper spoke on the way', (v) => {
        const turns = long(v).flatMap((p) => p.record.turns.filter((t) => t.calls >= 5));
        const spoke = turns.filter((t) => t.runs.some((r) => r.commentary.length));
        return `${spoke.length} of ${turns.length}`;
      }),
      row('Input read from the cache', (v) => {
        const models = long(v).flatMap((p) => p.record.models);
        return percent(sum(models.map((m) => m.cached)), sum(models.map((m) => m.input)));
      }),
      row(
        'Changes refused, of those sent',
        (v) =>
          `${refused(long(v))} of ${changes(long(v))} (${percent(refused(long(v)), changes(long(v)))})`,
      ),
      row('Runs that failed', (v) =>
        String(runs(long(v)).filter((r) => r.status === 'failed').length),
      ),
      row('First sign of work, median', (v) => first(long(v), 'firstSignMs')),
      row('First words, median', (v) => first(long(v), 'firstWordsMs')),
      row('Median time of an answer', (v) => seconds(median(runs(long(v)).map((r) => r.ms)))),
      row('Median length of an answer', (v) => `${letters(long(v))} characters`),
      row(
        'Cost of one conversation, median',
        (v) => `USD ${median(long(v).map((p) => p.record.usd)).toFixed(2)}`,
      ),
    ],
  ),
);

console.log('\n### Checks by scenario\n');
const of = (all: Played[], s: string) => {
  const here = all.filter((p) => p.grade.scenario === s);
  return here
    .map(({ grade }) => `${passed([{ grade } as Played])}/${known([{ grade } as Played]).length}`)
    .join(', ');
};
console.log(
  table(
    ['Scenario', args.a, args.b],
    scenarios.map((s) => [s, of(both[0], s), of(both[1], s)]),
  ),
);

console.log('\n### Every check, worst change first\n');
const rate = (all: Played[], s: string, name: string) => {
  const found = all
    .filter((p) => p.grade.scenario === s)
    .flatMap((p) => p.grade.checks.filter((c) => c.name === name && c.ok !== null));
  return { ok: found.filter((c) => c.ok).length, of: found.length };
};
const rows = scenarios
  .flatMap((s) => {
    const names = new Set(
      both.flat().flatMap((p) => (p.grade.scenario === s ? p.grade.checks.map((c) => c.name) : [])),
    );
    return [...names].map((name) => {
      const [x, y] = [rate(both[0], s, name), rate(both[1], s, name)];
      return { s, name, x, y, change: (y.of ? y.ok / y.of : 0) - (x.of ? x.ok / x.of : 0) };
    });
  })
  .filter(({ x, y }) => x.ok < x.of || y.ok < y.of)
  .sort((p, q) => p.change - q.change);
console.log(
  table(
    ['Scenario', 'Check', args.a, args.b],
    rows.map(({ s, name, x, y }) => [s, name, `${x.ok}/${x.of}`, `${y.ok}/${y.of}`]),
  ),
);

const verdicts = join(args.out, `${args.a}-${args.b}.json`);
if (existsSync(verdicts)) {
  const all: { verdicts: Record<string, string> }[] = Object.values(await read(verdicts));
  console.log('\n### Judge, blind and with the order swapped\n');
  const count = (n: string, v: string) => all.filter((d) => d.verdicts[n] === v).length;
  console.log(
    table(
      ['Question', args.a, args.b, 'tie', 'unknown'],
      Object.keys(all[0]?.verdicts ?? {}).map((n) => [
        n,
        ...['a', 'b', 'tie', 'unknown'].map((v) => String(count(n, v))),
      ]),
    ),
  );
}

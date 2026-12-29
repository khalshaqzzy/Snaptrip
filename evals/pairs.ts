// Makes a page on which a person compares two versions blind: `node evals/pairs.ts --a old --b new`.
// Their answers are held against the judge with `--answers 1=A,2=tie,…`, as the page prints them.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    a: { type: 'string', default: 'old' },
    b: { type: 'string', default: 'new' },
    out: { type: 'string', default: '.data/evals' },
    pairs: { type: 'string', default: '1-2,2-1,3-3,4-1,5-2,6-3,7-3,8-2,2-3,7-1' },
    answers: { type: 'string' },
  },
});
const key = join(args.out, 'pairs-key.json');

if (args.answers) {
  const order: { pair: string; A: string }[] = JSON.parse(await readFile(key, 'utf8'));
  const judged = JSON.parse(await readFile(join(args.out, `${args.a}-${args.b}.json`), 'utf8'));
  let same = 0;
  const answers = args.answers.split(',').map((x) => x.trim().split('='));
  for (const [n, choice] of answers) {
    const { pair, A } = order[Number(n) - 1]!;
    const other = A === args.a ? args.b : args.a;
    const person = choice === 'A' ? A : choice === 'B' ? other : 'tie';
    const verdict = judged[`${pair}.json`].verdicts.overall;
    const judge = verdict === 'a' ? args.a : verdict === 'b' ? args.b : 'tie';
    if (person === judge) same += 1;
    console.log(`${pair}: person ${person}, judge ${judge}`);
  }
  console.log(`They agree on ${same} of ${answers.length}.`);
} else {
  const order: { pair: string; A: string }[] = [];
  const shown: { A: string; B: string }[] = [];
  for (const pair of args.pairs.split(',')) {
    const A = Math.random() < 0.5 ? args.a : args.b;
    const text = (v: string) => readFile(join(args.out, v, `${pair}.txt`), 'utf8');
    order.push({ pair, A });
    shown.push({ A: await text(A), B: await text(A === args.a ? args.b : args.a) });
  }
  const data = JSON.stringify(shown).replaceAll('<', '\\u003c');
  await writeFile(key, JSON.stringify(order));
  await writeFile(
    join(args.out, 'pairs.html'),
    `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Bandingkan percakapan Koper</title><style>
body{font:15px/1.5 system-ui;margin:0;color:#1b1f1d;background:#f6f7f6}
header{position:sticky;top:0;background:#fff;border-bottom:1px solid #d9dedb;padding:10px 16px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
button{font:inherit;padding:6px 12px;border:1px solid #b9c2bd;border-radius:8px;background:#fff;cursor:pointer}
button[aria-pressed=true]{background:#14532d;color:#fff}
main{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:12px}
@media(max-width:800px){main{grid-template-columns:1fr}}
section{background:#fff;border:1px solid #d9dedb;border-radius:10px;padding:12px;min-width:0}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.55 system-ui;margin:0}h2{margin:0 0 8px;font-size:16px}
output{margin-left:auto;user-select:all}</style>
<header><button id="back">←</button><b id="title"></b><button id="next">→</button>
<span>Dengan siapa Anda lebih ingin lanjut merencanakan?</span>
<button data-pick="A">A</button><button data-pick="tie">Seri</button><button data-pick="B">B</button><output></output></header>
<main><section><h2>A</h2><pre id="A"></pre></section><section><h2>B</h2><pre id="B"></pre></section></main>
<script>const pairs=${data};let n=0;const picks={};const $=(s)=>document.querySelector(s);
function show(){$('#title').textContent='Pasangan '+(n+1)+' dari '+pairs.length;$('#A').textContent=pairs[n].A;$('#B').textContent=pairs[n].B;
document.querySelectorAll('[data-pick]').forEach(b=>b.setAttribute('aria-pressed',String(picks[n+1]===b.dataset.pick)));
$('output').textContent=Object.entries(picks).map(([k,v])=>k+'='+v).join(',')}
$('#back').onclick=()=>{n=Math.max(0,n-1);show();scrollTo(0,0)};$('#next').onclick=()=>{n=Math.min(pairs.length-1,n+1);show();scrollTo(0,0)};
document.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>{picks[n+1]=b.dataset.pick;show()});show()</script></html>`,
  );
  console.log(`Open ${join(args.out, 'pairs.html')}`);
}

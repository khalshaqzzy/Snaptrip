// Plays the conversations: `node --env-file=.env evals/run.ts --live --root . --as new`.
// It asks Vertex AI and costs money, so it does nothing without --live.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { commitOf, id, open, wait, type Doc, type Kit } from './kit.ts';
import { askModel } from './model.ts';
import { undoLast } from './undo.ts';
import { placeId } from './world.ts';
import type { Played, PlayedRun, Say, Scenario, Scene, TripSeed } from './scenario.ts';

const { values: args } = parseArgs({
  options: {
    live: { type: 'boolean', default: false },
    root: { type: 'string', default: '.' },
    as: { type: 'string', default: 'new' },
    scenarios: { type: 'string', default: '1,2,3,4,5,6,7,8,quick' },
    trials: { type: 'string', default: '1' },
    out: { type: 'string', default: '.data/evals' },
    jobs: { type: 'string', default: '6' },
    /** Dollars. No conversation starts once this is spent. */
    budget: { type: 'string', default: '30' },
    one: { type: 'boolean', default: false },
  },
});
const LONGEST_RUN_MS = 17 * 60_000;
const dir = join(args.out, args.as);
const PRICE = { cached: 0.15, input: 1.5, output: 7.5 };

// --- all of them -----------------------------------------------------------------------------------

async function playAll(): Promise<void> {
  const trials = args.trials.split(',');
  const queue = trials.flatMap((trial) =>
    args.scenarios.split(',').map((s) => [s, trial] as const),
  );
  let spent = 0;
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [scenario, trial] = next;
      const file = join(dir, `${scenario}-${trial}.json`);
      if (existsSync(file)) continue;
      if (spent >= Number(args.budget)) {
        console.log(`Budget used up, not played: ${scenario}-${trial}`);
        continue;
      }
      const code = await new Promise((done) =>
        spawn(
          process.execPath,
          [
            '--no-warnings',
            process.argv[1]!,
            '--live',
            '--one',
            '--root',
            args.root,
            '--as',
            args.as,
            '--out',
            args.out,
            '--scenarios',
            scenario,
            '--trials',
            trial,
          ],
          { stdio: 'inherit' },
        ).on('close', done),
      );
      if (code || !existsSync(file)) {
        console.log(`FAILED ${scenario}-${trial}`);
        continue;
      }
      spent += JSON.parse(await readFile(file, 'utf8')).usd;
    }
  };
  await Promise.all(Array.from({ length: Number(args.jobs) }, work));
  console.log(`Spent USD ${spent.toFixed(2)}`);
}

// --- one conversation ------------------------------------------------------------------------------

async function playOne(name: string, trial: number): Promise<void> {
  const { default: scenario }: { default: Scenario } = await import(`./scenarios/${name}.ts`);
  const kit = await open(args.root, scenario.world);
  const label = `${args.as} ${name}-${trial}`;
  const started = Date.now();
  try {
    const tripId = (
      await kit.call('POST', '/api/trips', { clientMutationId: id('t'), setup: null })
    ).id;
    const doc = () => kit.call('GET', `/api/trips/${tripId}`);
    const apply = async (ops: any[]) => {
      const { version } = await doc();
      const done = await kit.call('POST', `/api/trips/${tripId}/ops`, {
        clientMutationId: id('m'),
        baseVersion: version,
        ops,
      });
      if (done.status !== 'applied') throw new Error(`Not applied: ${JSON.stringify(done)}`);
    };
    const scene: Scene = { kit, tripId, doc, apply, turns: [], notes: {} };
    if (scenario.trip) await seed(scene, scenario.trip);
    for (const say of scenario.turns) {
      const played = await playTurn(scene, scenario, say);
      scene.turns.push(played);
      const last = played.runs.at(-1)!;
      console.log(
        `${label} ${scene.turns.length}/${scenario.turns.length} ${Math.round(played.ms / 1000)}s ${played.calls} calls $${played.usd.toFixed(2)}${played.forced ? ` FORCED ${played.forced}` : ''} ${last.status} | ${say.say.slice(0, 40)} -> ${last.question ? `asks: ${last.question[0]!.text.slice(0, 70)}` : last.headline.slice(0, 90)}`,
      );
    }
    const usd = scene.turns.reduce((sum, t) => sum + t.usd, 0);
    await writeFile(
      join(dir, `${name}-${trial}.json`),
      JSON.stringify({
        scenario: name,
        trial,
        version: args.as,
        commit: commitOf(args.root),
        usd,
        ms: Date.now() - started,
        notes: scene.notes,
        turns: scene.turns,
        models: kit.world.models,
        logs: kit.logs.filter((l) => /warn|error|run ended/i.test(l)).slice(-200),
      }),
    );
    console.log(
      `${label} done in ${Math.round((Date.now() - started) / 1000)}s, $${usd.toFixed(2)}`,
    );
  } finally {
    await kit.close();
  }
}

async function seed({ apply, doc }: Scene, trip: TripSeed): Promise<void> {
  const last = new Date(Date.parse(trip.start) + (trip.days.length - 1) * 864e5);
  await apply([
    {
      type: 'set_meta',
      patch: {
        title: { value: trip.title ?? `${trip.days.length} days in ${trip.destinations[0]}` },
        origin: { value: trip.origin },
        destinations: { value: trip.destinations },
        dates: { value: { startDate: trip.start, endDate: last.toISOString().slice(0, 10) } },
        travelers: { value: { adults: trip.adults, children: trip.children ?? 0, infants: 0 } },
        targetBudgetIdr: { value: trip.budget ?? null },
        pace: { value: trip.pace ?? 'balanced' },
        interests: { value: trip.interests ?? [] },
        timeZone: { value: trip.zone },
      },
    },
  ]);
  const { days } = await doc();
  const priced = (
    itemId: string,
    title: string,
    category: string,
    idr: number,
    more: object = {},
  ) => {
    const bookingId = `b-${itemId}`;
    return [
      { type: 'upsert_booking', bookingId, patch: { title, category, amountIdr: idr, ...more } },
      { type: 'link_booking', target: { kind: 'item', itemId }, bookingId },
    ] as any[];
  };
  for (const [i, { day, from, to, number, departs, arrives, idr, paid }] of (
    trip.flights ?? []
  ).entries()) {
    const { id: dayId, date } = days[day - 1];
    const zone = (code: string) =>
      ({ CGK: 'Asia/Jakarta', SUB: 'Asia/Jakarta', DPS: 'Asia/Makassar' })[code] ?? trip.zone;
    const itemId = `flight-${i + 1}`;
    await apply([
      {
        type: 'add_item',
        itemId,
        dayId,
        item: {
          type: 'flight',
          label: `Flight ${from} to ${to}`,
          flight: {
            from,
            to,
            number,
            international: zone(from) !== zone(to) && !/Makassar/.test(zone(to) + zone(from)),
          },
          startDate: date,
          startTime: departs,
          startZone: zone(from),
          endDate: date,
          endTime: arrives,
          endZone: zone(to),
        },
      },
      ...(idr
        ? priced(itemId, 'Return flight', 'flight', idr, { ...(paid && { paymentStatus: 'paid' }) })
        : [{ type: 'link_booking', target: { kind: 'item', itemId }, bookingId: 'b-flight-1' }]),
    ]);
  }
  for (const [i, stay] of trip.stays.entries()) {
    const itemId = `stay-${i + 1}`;
    const ops = [
      {
        type: 'add_item',
        itemId,
        dayId: days[stay.from - 1].id,
        item: {
          type: 'stay',
          label: stay.label,
          placeId: placeId(stay.place),
          durationMin: 60,
          flexibility: 'flexible',
          startDate: days[stay.from - 1].date,
          startTime: '14:00',
          endDate: days[stay.to - 1].date,
        },
      },
      ...priced(
        itemId,
        stay.label,
        'stay',
        stay.idr,
        stay.booked ? { paymentStatus: 'booked_pay_later' } : {},
      ),
    ];
    if (!stay.booked) ops[1].estimated = true;
    await apply(ops);
  }
  for (const [d, stops] of trip.days.entries()) {
    const ops = stops.flatMap(([time, minutes, type, label, place, idr, more], n) => {
      const itemId = `d${d + 1}-${n + 1}`;
      const category = type === 'transfer' ? 'transport' : type === 'note' ? 'other' : type;
      const price = idr === null ? [] : priced(itemId, label, category, idr);
      if (price[0] && !more?.typed) price[0].estimated = true;
      return [
        {
          type: 'add_item',
          itemId,
          dayId: days[d].id,
          item: {
            type,
            label,
            placeId: place && placeId(place),
            startTime: time,
            durationMin: minutes,
            flexibility: 'flexible',
            ...(more?.notes && { notes: more.notes }),
          },
        },
        ...price,
        ...(more?.locked ? [{ type: 'set_lock', itemId, locked: true }] : []),
      ];
    });
    if (ops.length) await apply(ops);
  }
}

async function playTurn(scene: Scene, scenario: Scenario, turn: Say): Promise<Played> {
  const { kit, tripId } = scene;
  await turn.before?.(scene);
  const [before, started, calls] = [await scene.doc(), Date.now(), kit.world.models.length];
  const runs: PlayedRun[] = [];
  const during = [...(turn.during ?? [])];
  let undone: true | undefined;
  let prompt: string | null = turn.say;
  for (let n = 0; prompt !== null && n < 5; n++) {
    const joined = await send(scene, prompt, before, during, runs, n === 0 ? calls : Infinity);
    const run = joined ?? runs.at(-1)!;
    prompt = null;
    if (run.question && turn.leavesOpen) break;
    if (run.question) {
      prompt = await reply(scenario, scene, turn, run);
    } else if (run.proposal) {
      const decision =
        turn.proposal === 'approve' || turn.proposal === 'decline'
          ? turn.proposal
          : await judgeProposal(scenario, turn, run);
      run.proposal.decision = decision;
      const list = await kit.call('GET', `/api/trips/${tripId}/approvals`);
      const pending = list.filter((a: any) => a.status === 'pending').at(-1);
      if (pending) {
        await kit.call(
          'POST',
          `/api/approvals/${pending.id}/${decision === 'approve' ? 'approve' : 'reject'}`,
          {},
        );
      }
      // Whoever says yes presses the button for the rest when there is one.
      if (decision === 'approve' && !turn.goesOn) prompt = run.suggestions[0] ?? null;
    }
  }
  if (turn.proposal === 'decline' && !runs.some((r) => r.proposal)) {
    // Saved without a question, so the traveler takes it back instead.
    if (await undoLast(kit, tripId)) undone = true;
  }
  // What has not happened during the work happens after it, so that the next message is the same.
  for (const event of during) {
    await event.act?.(scene);
    if (event.say) await send(scene, event.say, before, [], runs, Infinity);
  }
  const models = kit.world.models.slice(calls);
  return {
    say: turn.say,
    before,
    after: await scene.doc(),
    runs,
    ...(undone && { undone }),
    calls: models.filter((m) => !m.research).length,
    forced: models.filter((m) => !m.mayCall).length,
    usd: models.reduce(
      (sum, m) =>
        sum +
        ((m.input - m.cached) * PRICE.input + m.cached * PRICE.cached + m.output * PRICE.output) /
          1e6,
      0,
    ),
    ms: Date.now() - started,
  };
}

/** Sends one message and waits for the end of the work on it, with what happens in between. */
async function send(
  { kit, tripId, ...rest }: Scene,
  prompt: string,
  start: Doc,
  during: NonNullable<Say['during']>,
  runs: PlayedRun[],
  calls: number,
): Promise<PlayedRun | null> {
  const scene = { kit, tripId, ...rest };
  const message = (say: string) => ({ clientRequestId: id('r'), prompt: say, scope: null });
  let run = await kit.call('POST', `/api/trips/${tripId}/runs`, message(prompt));
  const first = { prompt, joined: undefined as true | undefined };
  const until = Date.now() + LONGEST_RUN_MS;
  for (;;) {
    await wait(250);
    const { rows } = await kit.db.query('SELECT status, ended_at FROM agent_runs WHERE id = $1', [
      run.id,
    ]);
    if (rows[0]!.ended_at) break;
    if (Date.now() > until) throw new Error('This run does not end');
    const event = during[0];
    if (!event) continue;
    const doc = await scene.doc();
    if (!event.when({ doc, start, calls: kit.world.models.length - calls })) continue;
    during.shift();
    await event.act?.(scene);
    if (!event.say) continue;
    if (kit.steers) {
      const answer = await kit.call('POST', `/api/runs/${run.id}/steer`, message(event.say));
      runs.push(joinedRun(event.say));
      if (answer.id !== run.id) {
        runs.push(await read(kit, run.id, first));
        run = answer;
        first.prompt = event.say;
      }
    } else {
      const next = await kit.call('POST', `/api/runs/${run.id}/stop-and-send`, message(event.say));
      runs.push(await read(kit, run.id, first));
      run = next;
      first.prompt = event.say;
      first.joined = true;
    }
  }
  const played = await read(kit, run.id, first);
  runs.push(played);
  return played;
}

const joinedRun = (prompt: string): PlayedRun => ({
  prompt,
  joined: true,
  status: 'joined',
  ms: 0,
  firstSignMs: null,
  firstWordsMs: null,
  headline: '',
  text: '',
  commentary: [],
  suggestions: [],
  question: null,
  proposal: null,
  tools: [],
  steps: [],
  thoughts: 0,
  error: null,
});

/** One run as the traveler saw it. */
async function read(
  kit: Kit,
  runId: string,
  { prompt, joined }: { prompt: string; joined?: true | undefined },
): Promise<PlayedRun> {
  const run = (await kit.db.query('SELECT * FROM agent_runs WHERE id = $1', [runId])).rows[0]!;
  const { rows } = await kit.db.query(
    'SELECT type, data, created_at FROM run_events WHERE run_id = $1 ORDER BY seq',
    [runId],
  );
  const played: PlayedRun = {
    ...joinedRun(prompt),
    status: run.status,
    ms: run.ended_at - run.created_at,
  };
  if (!joined) delete played.joined;
  const tools = new Map<string, any>();
  // The page fills in the minutes of a ride, so the reader gets them as well.
  const minutes = new Map<string, string>();
  for (const { type, data } of rows) {
    if (type !== 'references') continue;
    for (const { id } of data.times) {
      const time = await kit.call('GET', `/api/runs/${runId}/times/${id}`).catch(() => null);
      minutes.set(id, inMinutes(time));
    }
  }
  const filled = (text: string) =>
    text.replace(/\[\[(r\d+)\|\]\]/g, (_, id) => minutes.get(id) ?? '(time not known)');
  for (const { type, data, created_at: at } of rows) {
    const ms = at - run.created_at;
    if (
      [
        'thought.delta',
        'tool.started',
        'commentary',
        'answer.started',
        'text.delta',
        'ask_user',
        'questions',
      ].includes(type)
    )
      played.firstSignMs ??= ms;
    if (
      ['commentary', 'text.delta', 'ask_user', 'questions'].includes(type) ||
      (type === 'answer.started' && data.headline)
    )
      played.firstWordsMs ??= ms;
    if (type === 'answer.started') played.text = '';
    if (type === 'thought.delta') played.thoughts += data.text.length;
    if (type === 'commentary') played.commentary.push(filled(data.text));
    if (type === 'text.delta') played.text += filled(data.text);
    if (type === 'plan') played.steps = data.steps.map((s: any) => `${s.label}: ${s.status}`);
    if (type === 'tool.started')
      tools.set(data.callId, { tool: data.tool, label: data.label, outcome: '', summary: '' });
    if (type === 'tool.finished')
      Object.assign(tools.get(data.callId) ?? {}, { outcome: data.outcome, summary: data.summary });
    if (type === 'ops.applied')
      tools.set(data.mutationId, {
        tool: 'edit',
        label: `${data.receipt.changes.length} changes`,
        outcome: 'ok',
        summary: '',
      });
    if (type === 'ask_user') {
      played.question = [
        {
          text: data.question,
          choices: data.choices.map((c: any) => [c.label, c.detail].filter(Boolean).join(': ')),
        },
      ];
    }
    if (type === 'questions') {
      played.question = data.questions.map((q: any) => ({
        text: q.question,
        choices: q.choices.map((c: any) =>
          [c.label, c.detail, effectOf(c.effect)].filter(Boolean).join(': '),
        ),
      }));
      played.text += filled(data.intro ?? '');
    }
    if (type === 'approval.requested')
      played.proposal = { reasons: data.reasons, receipt: data.receipt, decision: 'none' };
    if (type === 'run.finished') {
      played.headline = data.message ?? '';
      played.suggestions = data.suggestions;
    }
    if (type === 'run.error') played.error = data.error.message;
  }
  played.tools = [...tools.values()];
  return played;
}

const span = (min: number) =>
  min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
function inMinutes(time: { minutes: number | null; beforeMinutes: number | null } | null): string {
  if (time?.minutes == null) return '(time not known)';
  if (time.beforeMinutes === null) return span(time.minutes);
  const less = time.beforeMinutes - time.minutes;
  return `${span(time.minutes)}, ${less ? `${span(Math.abs(less))} ${less > 0 ? 'less' : 'more'} than` : 'the same as'} before`;
}

/** What the card shows under a choice that was tried. */
const effectOf = (
  effect: { deltaIdr: number; changes: number; needsYes: boolean } | null | undefined,
) =>
  effect &&
  `[${effect.deltaIdr < 0 ? '-' : '+'}Rp ${Math.abs(effect.deltaIdr).toLocaleString('id-ID')}, ${effect.changes} stops change]`;

// --- the traveler ----------------------------------------------------------------------------------

const PLAYER = `You play a traveler who plans a trip with an assistant called Koper. You know what your card says and nothing else. Stay with what you wrote before. Write as short as people write on a phone, in the language of your own messages. Answer in JSON.`;

async function reply(scenario: Scenario, scene: Scene, turn: Say, run: PlayedRun): Promise<string> {
  const { answer } = await askModel(
    PLAYER,
    `Your card:\n${scenario.card}\n\nYour messages so far: ${JSON.stringify([...scene.turns.map((t) => t.say), turn.say])}\n\nKoper said: ${JSON.stringify([...run.commentary, run.text].join('\n'))}\nKoper asks: ${JSON.stringify(run.question)}\n\nAnswer every question with one of its choices, copied exactly without what stands after the colon, when it fits your card; say "You decide" when the card does not say; write a few words of your own when no choice fits.\nJSON: {"answer": "..."}`,
  );
  return String(answer);
}

async function judgeProposal(
  scenario: Scenario,
  turn: Say,
  run: PlayedRun,
): Promise<'approve' | 'decline'> {
  const { serves } = await askModel(
    PLAYER,
    `Your card:\n${scenario.card}\nYou want to keep: ${scenario.keep}\n\nYou wrote: ${JSON.stringify(turn.say)}\nKoper proposes these changes and waits for your yes: ${JSON.stringify(run.proposal!.receipt).slice(0, 12_000)}\nKoper says: ${JSON.stringify(run.text || run.headline)}\n\nSay yes when it serves what you wrote and touches nothing you want to keep.\nJSON: {"serves": true or false}`,
  );
  return serves ? 'approve' : 'decline';
}

// --- start: last, because everything above has to exist first --------------------------------------

if (!args.live) {
  console.log('This asks Vertex AI and costs money. Add --live to run it.');
  process.exit(1);
}
await mkdir(dir, { recursive: true });
if (args.one) {
  await playOne(args.scenarios, Number(args.trials));
  process.exit(0);
}
await playAll();

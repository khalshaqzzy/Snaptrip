import { replyIn } from '../src/features/trip/reply.js';
import { type Approval, type Run, type RunEvent, type StoredReceipt } from '@snaptrip/shared';
import { describe, expect, it } from 'vitest';
import {
  approvalTitle,
  countText,
  differences,
  effectText,
  outcomeText,
  tellingChanges,
  rideText,
  valueText,
} from '../src/features/trip/changes.js';
import { entryOf } from '../src/app/version.js';
import { parseStream } from '../src/ui/motion.js';
import {
  advance,
  askedOf,
  daysToPlan,
  joinReceipts,
  latestThoughtHeading,
  newTurn,
  parseThoughts,
} from '../src/features/trip/turns.js';
import { applied, booking, NOW, stop, trip } from '../../../packages/shared/test/helpers.js';

const run: Run = {
  id: 'run-1',
  tripId: 'trip-1',
  turnId: 'turn-1',
  status: 'running',
  prompt: 'Plan it',
  scope: null,
  lastSeq: 0,
  endedAt: null,
  undone: null,
  createdAt: NOW,
};
type Row = StoredReceipt['changes'][number];
const row = (entity: Row['entity'], id: string, action: Row['action'], label = id): Row => ({
  entity,
  id,
  label,
  action,
});
const receipt = (changes: Row[], projectedDeltaIdr = 0): StoredReceipt => ({
  changes,
  protectedIds: [],
  projectedDeltaIdr,
  paidDeltaIdr: 0,
});
const text = (seq: number, value: string): RunEvent => ({
  runId: run.id,
  seq,
  type: 'text.delta',
  data: { text: value },
});

describe('a turn with Koper', () => {
  it('ends the same when a reconnect repeats events', () => {
    const events: RunEvent[] = [
      text(1, 'Hello '),
      {
        runId: run.id,
        seq: 2,
        type: 'tool.started',
        data: { callId: 'c', tool: 'search_places', label: 'Looking' },
      },
      {
        runId: run.id,
        seq: 3,
        type: 'tool.finished',
        data: { callId: 'c', tool: 'search_places', outcome: 'degraded', summary: 'Found 2' },
      },
      text(4, 'there'),
    ];
    const once = events.reduce(advance, newTurn(run));
    const twice = [...events.slice(0, 3), ...events].reduce(advance, newTurn(run));
    expect(twice).toEqual(once);
    expect(once.text).toBe('Hello there');
    expect(once.tools).toEqual([
      { id: 'c', tool: 'search_places', text: 'Found 2', state: 'degraded', step: null },
    ]);
  });

  it('collects streamed thought summaries across rounds, resets retries, and parses headings and lists', () => {
    const events: RunEvent[] = [
      {
        runId: run.id,
        seq: 1,
        type: 'thought.delta',
        data: { fresh: true, text: '**Planning Bali**\n\nChecking flights' },
      },
      {
        runId: run.id,
        seq: 2,
        type: 'thought.delta',
        data: { text: ' from Jakarta.' },
      },
      {
        runId: run.id,
        seq: 3,
        type: 'thought.delta',
        data: {
          reset: true,
          text: '**Planning Bali**:\n\n- Compare direct flights\n- Keep arrival before noon',
        },
      },
      {
        runId: run.id,
        seq: 4,
        type: 'thought.delta',
        data: { fresh: true, text: '**Aborted round**\n\nWill be cleared.' },
      },
      {
        runId: run.id,
        seq: 5,
        type: 'thought.delta',
        data: { reset: true, text: '' },
      },
      {
        runId: run.id,
        seq: 6,
        type: 'thought.delta',
        data: { fresh: true, text: '**Checking stays**\n\n1. Check Ubud\n2. Compare budget' },
      },
    ];
    const turn = events.reduce(advance, newTurn(run));
    expect(turn.thoughts).toEqual([
      '**Planning Bali**:\n\n- Compare direct flights\n- Keep arrival before noon',
      '**Checking stays**\n\n1. Check Ubud\n2. Compare budget',
    ]);
    expect(latestThoughtHeading(turn)).toBe('Checking stays');
    expect(parseThoughts(turn.thoughts)).toEqual([
      {
        id: '0-0',
        title: 'Planning Bali',
        blocks: [{ kind: 'ul', items: ['Compare direct flights', 'Keep arrival before noon'] }],
      },
      {
        id: '1-0',
        title: 'Checking stays',
        blocks: [{ kind: 'ol', items: ['Check Ubud', 'Compare budget'] }],
      },
    ]);
    // Mid-stream unclosed heading does not leak raw asterisks.
    expect(parseThoughts(['**Balancing Day 2'])).toEqual([
      { id: '0-0', title: 'Balancing Day 2', blocks: [] },
    ]);
  });

  it('merges citations and Search Suggestions across multiple research calls in one turn', () => {
    const events: RunEvent[] = [
      {
        runId: run.id,
        seq: 1,
        type: 'research_citations',
        data: {
          citations: [{ title: 'A', url: 'https://a.example' }],
          searchSuggestionsHtml: '<div>query 1</div>',
        },
      },
      {
        runId: run.id,
        seq: 2,
        type: 'research_citations',
        data: {
          citations: [
            { title: 'A dup', url: 'https://a.example' },
            { title: 'B', url: 'https://b.example' },
          ],
          searchSuggestionsHtml: '<div>query 2</div>',
        },
      },
    ];
    const turn = events.reduce(advance, newTurn(run));
    expect(turn.research).toEqual({
      citations: [
        { title: 'A', url: 'https://a.example' },
        { title: 'B', url: 'https://b.example' },
      ],
      searchSuggestions: ['<div>query 1</div>', '<div>query 2</div>'],
    });
  });

  it('keeps what was said and written while it worked in its place', () => {
    const event = (seq: number, rest: object) => ({ runId: run.id, seq, ...rest }) as RunEvent;
    const turn = [
      event(1, { type: 'commentary', data: { text: 'First the rides.' } }),
      event(2, {
        type: 'tool.started',
        data: { callId: 'c', tool: 'check_rides', label: 'Checking' },
      }),
      event(3, {
        type: 'steering',
        data: { id: 'm', prompt: 'No early mornings', state: 'waiting' },
      }),
      event(4, { type: 'commentary', data: { text: 'Then the days.' } }),
      event(5, { type: 'steering', data: { id: 'm', prompt: 'No early mornings', state: 'read' } }),
    ].reduce(advance, newTurn(run));
    expect(turn.notes).toEqual([
      { text: 'First the rides.', after: 0 },
      { text: 'Then the days.', after: 1 },
    ]);
    expect(turn.joined).toEqual([{ id: 'm', prompt: 'No early mornings', read: true }]);
  });

  it('starts the answer again when what was written so far is void', () => {
    const began = (seq: number, headline: string | null): RunEvent => ({
      runId: run.id,
      seq,
      type: 'answer.started',
      data: { headline },
    });
    const first = [began(1, 'Day 2 is lighter'), text(2, 'The museum ')].reduce(
      advance,
      newTurn(run),
    );
    expect(first).toMatchObject({ headline: 'Day 2 is lighter', text: 'The museum ' });
    const dropped = advance(first, began(3, null));
    expect(dropped).toMatchObject({ headline: null, text: '' });
    const again = [began(4, 'Day 2 is free'), text(5, 'Nothing is left.')].reduce(advance, dropped);
    expect(again).toMatchObject({ headline: 'Day 2 is free', text: 'Nothing is left.' });
  });

  it('shows a question from an older answer like a new one', () => {
    const choices = [
      { id: 'a', label: 'Ubud', detail: null },
      { id: 'b', label: 'Sanur', detail: null },
    ];
    const turn = advance(newTurn(run), {
      runId: run.id,
      seq: 1,
      type: 'ask_user',
      data: { questionId: 'q', question: 'Where to stay?', choices, suggestedId: 'b' },
    } as RunEvent);
    expect(askedOf(turn)).toBe('Where to stay?');
    expect(turn.question?.questions).toEqual([
      expect.objectContaining({ id: 'q', multiple: false, suggestedId: 'b' }),
    ]);
    expect(turn.question?.questions[0]?.choices[0]?.effect).toBeNull();
  });

  it('says what a choice does and how long a ride is', () => {
    const plain = (text: string | null) => text?.replaceAll('\u00a0', ' ');
    expect(plain(effectText({ deltaIdr: 0, changes: 2, needsYes: false }))).toBe(
      'Same cost, 2 stops change',
    );
    expect(plain(effectText({ deltaIdr: -600_000, changes: 1, needsYes: true }))).toMatch(
      /600\.000, 1 stop changes, needs your yes$/,
    );
    const time = { minutes: 65, beforeMinutes: null, betaNotice: false };
    expect(plain(rideText(time))).toBe('1 h 5 min');
    expect(plain(rideText({ ...time, beforeMinutes: 85 }))).toBe(
      '1 h 5 min, 20 min less than before',
    );
    expect(plain(rideText({ ...time, beforeMinutes: 65 }))).toBe('1 h 5 min, the same as before');
    expect(rideText({ ...time, minutes: null })).toBeNull();
  });

  it('reads lists, bold words and marks in an answer', () => {
    const { blocks } = parseStream(
      'Two ways:\n- **Drop** [[s4|Mak Beng]], it is far\n- Keep it\n\n1. First\n2. Then [[r1|]].',
    );
    expect(blocks.map((b) => [b.kind, b.lines.length])).toEqual([
      ['p', 1],
      ['ul', 2],
      ['ol', 2],
    ]);
    const words = blocks[1]!.lines[0]!;
    expect(words[0]).toMatchObject({ word: 'Drop', bold: true });
    expect(words.find((w) => w.mark)?.mark).toMatchObject({ id: 's4', label: 'Mak Beng' });
    expect(blocks[2]!.lines[1]!.some((w) => w.mark?.id === 'r1')).toBe(true);
    // Half a mark at the end of what has come so far is not shown as text.
    const half = parseStream('Lunch at [[s4|Mak')
      .blocks[0]!.lines[0]!.map((w) => w.word)
      .join('');
    expect(half).not.toContain('[[');
    // A bold name inside a mark is still one link.
    const bold = parseStream('Lunch at [[s4|**Mak Beng**]] at 12:30').blocks[0]!.lines[0]!;
    expect(bold.find((w) => w.mark)?.mark).toEqual({ id: 's4', label: 'Mak Beng' });
    expect(bold.map((w) => w.word).join('')).toBe('Lunch at Mak Beng at\u00a012:30');
  });

  it('knows the script of a page, whatever version it has', () => {
    const page = (name: string) => `<script type="module" src="/assets/${name}.js"></script>`;
    expect(entryOf(page('index-D_sMtMzq'))).toBe('/assets/index-D_sMtMzq.js');
    expect(entryOf(page('index-BM-pLts4'))).not.toBe(entryOf(page('index-D_sMtMzq')));
    expect(entryOf('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
  });

  it('says that it tries again until anything else is heard', () => {
    const retrying = (seq: number, state: 'waiting' | 'over', attempt = 2): RunEvent => ({
      runId: run.id,
      seq,
      type: 'retrying',
      data: { state, attempt, of: 3 },
    });
    const beat: RunEvent = { runId: run.id, seq: 2, type: 'heartbeat', data: { at: NOW } };
    const waits = [retrying(1, 'waiting'), beat].reduce(advance, newTurn(run));
    expect(waits.retry).toEqual({ attempt: 2, of: 3 });
    expect(advance(waits, retrying(3, 'waiting', 3)).retry?.attempt).toBe(3);
    expect(advance(waits, retrying(3, 'over')).retry).toBeNull();
    expect(advance(waits, text(3, 'Hello')).retry).toBeNull();
  });

  it('ignores another run and ends on an error', () => {
    const turn = newTurn(run);
    expect(advance(turn, { ...text(1, 'x'), runId: 'other' })).toBe(turn);
    const failed = advance(turn, {
      runId: run.id,
      seq: 1,
      type: 'run.error',
      data: { error: { code: 'RATE_LIMITED', message: 'Busy' }, retryable: true },
    });
    expect(failed.end).toMatchObject({ status: 'failed', message: 'Busy' });
  });

  it('does not call a lookup done when the run ended before it', () => {
    const looking: RunEvent = {
      runId: run.id,
      seq: 1,
      type: 'tool.started',
      data: { callId: 'c', tool: 'search_places', label: 'Looking' },
    };
    const stopped = advance(advance(newTurn(run), looking), {
      runId: run.id,
      seq: 2,
      type: 'run.finished',
      data: { status: 'stopped', message: '', receipt: null, suggestions: [] },
    });
    expect(stopped.tools).toEqual([
      { id: 'c', tool: 'search_places', text: 'Looking', state: 'stopped', step: null },
    ]);
  });

  it('knows which days are still being planned', () => {
    const turn = advance(newTurn(run), {
      runId: run.id,
      seq: 1,
      type: 'plan',
      data: {
        steps: [
          { id: 'a', label: 'Day 1', status: 'done' },
          { id: 'b', label: 'Day 2', status: 'active' },
          { id: 'c', label: 'Day 3', status: 'pending' },
          { id: 'd', label: 'Find flights', status: 'pending' },
        ],
      },
    });
    expect([...daysToPlan(turn)]).toEqual([2, 3]);
    expect([...daysToPlan(null)]).toEqual([]);
  });
});

describe('what changed', () => {
  it('joins several saves into one receipt', () => {
    const joined = joinReceipts(
      receipt([row('item', 'a', 'added'), row('item', 'b', 'added'), row('item', 'c', 'moved')], 5),
      receipt([row('item', 'a', 'moved'), row('item', 'b', 'removed')], -2),
    );
    expect(joined.changes.map((c) => [c.id, c.action])).toEqual([
      ['a', 'added'],
      ['c', 'moved'],
    ]);
    expect(joined.projectedDeltaIdr).toBe(3);
  });

  it('keeps the value from before the first save when it joins them', () => {
    const budget = (was: number, is: number) =>
      receipt([
        { ...row('brief', 'targetBudgetIdr', 'changed'), label: 'Budget', value: { was, is } },
      ]);
    const [change] = joinReceipts(budget(8, 5), budget(5, 6)).changes;
    expect(change!.value).toEqual({ was: 8, is: 6 });
  });

  it('writes what a fact was and is, with the unit once', () => {
    const text = (entity: Row['entity'], id: string, value: Row['value']) => {
      const said = valueText({ ...row(entity, id, 'changed'), value });
      return said && [said.was, said.is];
    };
    const dates = (startDate: string, endDate: string) => ({ startDate, endDate });
    expect(text('brief', 'travelers', { was: 1, is: 4 })).toEqual(['1', '4 people']);
    expect(text('item', 'stay', { was: 3, is: 4 })).toEqual(['3', '4 nights']);
    expect(
      text('brief', 'dates', {
        was: dates('2027-02-12', '2027-02-15'),
        is: dates('2027-02-19', '2027-02-22'),
      }),
    ).toEqual(['12 – 15', '19 – 22 Feb 2027']);
    expect(
      text('brief', 'dates', {
        was: dates('2027-02-12', '2027-02-15'),
        is: dates('2027-03-12', '2027-03-15'),
      }),
    ).toEqual(['12 – 15 Feb', '12 – 15 Mar 2027']);
  });

  it('lists a stop once, without its own booking or the new days', () => {
    const rows = tellingChanges(
      receipt([
        row('day', 'd1', 'added'),
        row('brief', 'dates', 'changed', 'Dates'),
        row('brief', 'targetBudgetIdr', 'changed', 'Budget'),
        row('booking', 'b1', 'changed', 'Hotel'),
        { ...row('item', 'i1', 'changed', 'Hotel'), value: { was: 3, is: 4 } },
        row('leg', 'x--y', 'removed', 'Ride'),
      ]),
    );
    expect(rows.map((r) => r.label)).toEqual(['Hotel', 'Dates and budget']);
    expect(countText(rows)).toBe('1 changed');
  });

  it('counts the prices when more of them changed than stops', () => {
    const rows = [
      row('item', 'i1', 'changed', 'Train there'),
      ...['b1', 'b2', 'b3'].map((id) => row('booking', id, 'changed', id)),
    ];
    expect(countText(rows)).toBe('1 changed, 3 prices updated');
    expect(countText(rows.slice(0, 2))).toBe('1 changed');
    // A note is no stop.
    const stop = { type: 'note', day: 1, startTime: null } as const;
    const note = { ...rows[0]!, id: 'n', action: 'added', stop } as (typeof rows)[number];
    expect(countText([...rows.slice(0, 2), note])).toBe('1 changed');
    expect(countText([note])).toBe('1 note added');
  });

  it('does not list stops that only went along with new dates', () => {
    const rows = tellingChanges(
      receipt([
        row('brief', 'dates', 'changed', 'Dates'),
        row('item', 'i1', 'changed', 'Tanah Lot'),
        row('item', 'i2', 'changed', 'Dinner'),
      ]),
    );
    expect(rows.map((r) => r.label)).toEqual(['Dates']);
  });

  it('says exactly what is different', () => {
    const base = trip();
    const [one, two] = base.days.map((d) => d.id) as [string, string];
    const before = applied(base, [stop('a', one, '09:00'), ...booking('b', 100_000, ['a'])]).doc;
    const after = applied(before, [
      { type: 'move_item', itemId: 'a', dayId: two },
      { type: 'update_item', itemId: 'a', patch: { startTime: '15:00' } },
      { type: 'upsert_booking', bookingId: 'b', patch: { amountIdr: 250_000 } },
    ]).doc;
    const said = differences(before, after, row('item', 'a', 'changed'));
    expect(said[0]).toEqual({ was: 'Day 1', is: 'Day 2' });
    expect(said[1]!.was).toMatch(/^09:00/);
    expect(said[1]!.is).toMatch(/^15:00/);
    expect(said[2]!.was).toMatch(/Rp\s?100\.000/);
    expect(said[2]!.is).toMatch(/Rp\s?250\.000/);
  });

  it('names a proposal by what it does to which stop', () => {
    const base = trip();
    const doc = applied(base, [
      stop('f', base.days[0]!.id, '09:00', 60, { type: 'flight', label: 'Flight out' }),
      ...booking('b', 100_000, ['f'], { paymentStatus: 'paid' }),
    ]).doc;
    const proposal = {
      reasons: ['PROTECTED_ITEM'],
      ops: [{ type: 'update_item', itemId: 'f', patch: { startTime: '15:00' } }],
    } as unknown as Approval;
    expect(approvalTitle(doc, proposal)).toBe('Move your booked flight?');
    expect(outcomeText(doc, proposal)).toBe('Flight out now departs at 15:00');
    expect(approvalTitle(doc, { ...proposal, reasons: ['STATED_TRIP_CHANGE'] })).toBe(
      'Change your destination?',
    );
    const later = {
      reasons: ['STATED_TRIP_CHANGE'],
      ops: [
        {
          type: 'set_meta',
          patch: { dates: { value: { startDate: '2027-02-12', endDate: '2027-02-16' } } },
        },
      ],
    } as unknown as Approval;
    expect(approvalTitle(doc, later)).toBe('Change your dates?');
    expect(outcomeText(doc, later)).toBe('Your trip is 12 – 16 Feb 2027 now');
    const longer = applied(doc, later.ops).doc;
    expect(differences(doc, longer, row('brief', 'dates', 'changed'))).toEqual([
      { was: '12 – 15 Feb 2027', is: '12 – 16 Feb 2027' },
    ]);
  });
});

describe('an answer to a proposal in words', () => {
  it.each([
    ['yes', 'approve'],
    ['Yes, approve', 'approve'],
    ['ok go ahead', 'approve'],
    ['iya, setuju', 'approve'],
    ['Setuju', 'approve'],
    ['no', 'reject'],
    ['No thanks', 'reject'],
    ['keep my plan', 'reject'],
    ['Jangan', 'reject'],
    ['Work around it', 'adapt'],
    ['jangan deh', 'reject'],
    ['gak usah', 'reject'],
    ['cancel that', 'reject'],
    ['yes remove it', 'approve'],
    ['iya gapapa', 'approve'],
    ['ya hapus aja', 'approve'],
    ['no, remove it', null],
    ['yes, keep my plan', null],
    ['no, move it to day 3', null],
    ['yes but keep the dinner', null],
    ['Add a coffee stop', null],
  ])('%s', (words, reply) => expect(replyIn(words)).toBe(reply));
});

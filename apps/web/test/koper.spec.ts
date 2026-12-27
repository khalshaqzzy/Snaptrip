import { type Run, type RunEvent, type StoredReceipt } from '@snaptrip/shared';
import { describe, expect, it } from 'vitest';
import { countText, difference, tellingChanges } from '../src/features/trip/changes.js';
import { advance, daysToPlan, joinReceipts, newTurn } from '../src/features/trip/turns.js';
import { applied, booking, NOW, stop, trip } from '../../../packages/shared/test/helpers.js';

const run: Run = {
  id: 'run-1',
  tripId: 'trip-1',
  turnId: 'turn-1',
  status: 'running',
  prompt: 'Plan it',
  scope: null,
  lastSeq: 0,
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
      { id: 'c', tool: 'search_places', text: 'Found 2', state: 'degraded' },
    ]);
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

  it('lists a stop once, without its own booking or the new days', () => {
    const rows = tellingChanges(
      receipt([
        row('day', 'd1', 'added'),
        row('brief', 'dates', 'changed', 'Dates'),
        row('brief', 'targetBudgetIdr', 'changed', 'Budget'),
        row('booking', 'b1', 'changed', 'Hotel'),
        row('item', 'i1', 'changed', 'Hotel'),
        row('leg', 'x--y', 'removed', 'Ride'),
      ]),
    );
    expect(rows.map((r) => r.label)).toEqual(['Hotel', 'Dates, budget']);
    expect(countText(rows)).toBe('1 changed');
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
    const said = difference(before, after, row('item', 'a', 'changed'));
    expect(said).toContain('Day 1 to Day 2');
    expect(said).toMatch(/09:00.* to 15:00/);
    expect(said).toMatch(/Rp\s?100\.000 to Rp\s?250\.000/);
  });
});

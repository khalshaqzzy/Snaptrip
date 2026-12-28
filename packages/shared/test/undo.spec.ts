import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  computeLedger,
  contentKey,
  TripDocumentSchema,
  undo,
  type Change,
  type TripDocument,
  type TripOp,
} from '../src/index.js';
import { agent, applied, booking, newId, run, stop, trip } from './helpers.js';

const undoTurn = (doc: TripDocument, changes: Change[], turnId = 'turn-1') =>
  undo(doc, changes, { kind: 'turn', turnId }, { mutationId: newId(), newId });
const undoEdit = (doc: TripDocument, changes: Change[], mutationId: string) =>
  undo(doc, changes, { kind: 'mutation', mutationId }, { mutationId: newId(), newId });

describe('selective turn undo', () => {
  it('reverts a turn as a new revision', () => {
    const before = applied(trip(), [stop('a', null)]).doc;
    const one = applied(
      before,
      [{ type: 'update_item', itemId: 'a', patch: { label: 'X' } }, stop('b', null)],
      agent(),
    );
    const two = applied(
      one.doc,
      [{ type: 'remove_item', itemId: 'a' }, ...booking('bk', 5, ['b'])],
      agent(),
    );
    const result = undoTurn(two.doc, [...one.changes, ...two.changes]);
    expect(contentKey(result.doc)).toBe(contentKey(before));
    expect(result.doc.version).toBe(two.doc.version + 1);
    expect(result.kept).toEqual([]);
  });

  it('keeps later user edits, field group by field group', () => {
    let doc = trip();
    doc = applied(doc, [stop('a', doc.days[0]!.id, '10:00')]).doc;
    const turn = applied(
      doc,
      [{ type: 'update_item', itemId: 'a', patch: { label: 'Agent', startTime: '12:00' } }],
      agent(),
    );
    doc = applied(turn.doc, [{ type: 'update_item', itemId: 'a', patch: { label: 'Mine' } }]).doc;
    const result = undoTurn(doc, turn.changes);
    expect(result.doc.items.a).toMatchObject({ label: 'Mine', startTime: '10:00' });
  });

  it('keeps an item the turn created once the user edited it or its price', () => {
    const doc = trip();
    const turn = applied(
      doc,
      [stop('a', null), stop('b', doc.days[0]!.id), stop('c', null), ...booking('bk', 100, ['b'])],
      agent(),
    );
    let next = applied(turn.doc, [
      { type: 'update_item', itemId: 'a', patch: { notes: 'mine' } },
    ]).doc;
    next = applied(next, [
      { type: 'upsert_booking', bookingId: 'bk', patch: { amountIdr: 850_000 } },
    ]).doc;
    const result = undoTurn(next, turn.changes);
    expect(Object.keys(result.doc.items).sort()).toEqual(['a', 'b']);
    expect(result.doc.items.b!.bookingId).toBe('bk');
    expect(computeLedger(result.doc).projectedIdr).toBe(850_000);
    expect(result.reverted).toEqual(['c']);
    expect(result.kept.sort()).toEqual(['a', 'b', 'bk']);
  });

  it('undoes turns one after another', () => {
    const doc = applied(trip(), [stop('a', null)]).doc;
    const name = (label: string): TripOp[] => [
      { type: 'update_item', itemId: 'a', patch: { label } },
    ];
    const t1 = applied(doc, name('T1'), agent('t1'));
    const t2 = applied(t1.doc, name('T2'), agent('t2'));
    const u2 = undoTurn(t2.doc, t2.changes, 't2');
    expect(u2.doc.items.a!.label).toBe('T1');
    expect(undoTurn(u2.doc, t1.changes, 't1').doc.items.a!.label).toBe('Stop a');
  });

  it('restores days and parked items after undoing a date change', () => {
    let doc = trip();
    doc = applied(
      doc,
      doc.days.map((d, i) => stop(`s${i}`, d.id, '10:00')),
    ).doc;
    const turn = applied(
      doc,
      [
        {
          type: 'set_meta',
          patch: { dates: { value: { startDate: '2027-02-12', endDate: '2027-02-13' } } },
        },
      ],
      agent('turn-1', { approved: true }),
    );
    expect(contentKey(undoTurn(turn.doc, turn.changes).doc)).toBe(contentKey(doc));
  });
});

describe('session undo', () => {
  it('restores a deleted item with its booking and leaves agent work alone', () => {
    const start = trip();
    let doc = applied(start, [
      stop('a', start.days[0]!.id),
      stop('b', null),
      ...booking('bk', 400_000, ['a']),
    ]).doc;
    const removal = applied(doc, [{ type: 'remove_item', itemId: 'a' }], { mutationId: 'del' });
    doc = applied(
      removal.doc,
      [{ type: 'update_item', itemId: 'b', patch: { label: 'Agent' } }],
      agent(),
    ).doc;
    const result = undoEdit(doc, removal.changes, 'del');
    expect(result.doc.items.a).toMatchObject({ label: 'Stop a', bookingId: 'bk' });
    expect(result.doc.items.b!.label).toBe('Agent');
    expect(computeLedger(result.doc).projectedIdr).toBe(400_000);
  });

  it('restores price, status and lock after a confirmed proof', () => {
    const doc = applied(trip(), [stop('a', null), ...booking('bk', 300_000, ['a'])]).doc;
    const proof = applied(
      doc,
      [
        {
          type: 'upsert_booking',
          bookingId: 'bk',
          fromProof: true,
          patch: { amountIdr: 345_000, paymentStatus: 'paid', confirmationMasked: 'AB••••' },
        },
      ],
      { mutationId: 'proof' },
    );
    expect(proof.doc.bookings.bk!.priceSource).toBe('proof_extracted');
    expect(proof.doc.items.a!.locked).toBe(true);
    const back = undoEdit(proof.doc, proof.changes, 'proof').doc;
    expect(back.items.a!.locked).toBe(false);
    expect(back.bookings.bk).toMatchObject({
      amountIdr: 300_000,
      paymentStatus: 'unbooked',
      priceSource: 'user_edited',
      confirmationMasked: null,
    });
  });

  it('undoes consecutive edits of the same field, newest first', () => {
    const doc = applied(trip(), [stop('a', null)]).doc;
    const name = (label: string): TripOp[] => [
      { type: 'update_item', itemId: 'a', patch: { label } },
    ];
    const e1 = applied(doc, name('one'), { mutationId: 'e1' });
    const e2 = applied(e1.doc, name('two'), { mutationId: 'e2' });
    const u2 = undoEdit(e2.doc, e2.changes, 'e2').doc;
    expect(u2.items.a!.label).toBe('one');
    expect(undoEdit(u2, e1.changes, 'e1').doc.items.a!.label).toBe('Stop a');
  });

  it('keeps user ownership of a restored price', () => {
    const doc = applied(trip(), booking('bk', 300_000, [])).doc;
    const edit = applied(
      doc,
      [{ type: 'upsert_booking', bookingId: 'bk', patch: { amountIdr: 1 } }],
      { mutationId: 'e' },
    );
    const back = undoEdit(edit.doc, edit.changes, 'e').doc;
    expect(
      run(back, [{ type: 'upsert_booking', bookingId: 'bk', patch: { amountIdr: 2 } }], agent())
        .status,
    ).toBe('needs_approval');
  });
});

describe('properties', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const opArb = (dayIds: string[]): fc.Arbitrary<TripOp> => {
    const id = fc.constantFrom(...ids);
    const day = fc.constantFrom(null, ...dayIds);
    const time = fc.constantFrom('08:00', '11:30', '23:15');
    return fc.oneof(
      fc.tuple(id, day, time).map(([i, d, t]) => stop(i, d, d ? t : undefined)),
      fc
        .tuple(id, fc.constantFrom('X', 'Y'))
        .map(([itemId, label]): TripOp => ({ type: 'update_item', itemId, patch: { label } })),
      fc.tuple(id, day).map(([itemId, dayId]): TripOp => ({ type: 'move_item', itemId, dayId })),
      id.map((itemId): TripOp => ({ type: 'remove_item', itemId })),
      fc.tuple(fc.constantFrom('p', 'q'), fc.integer({ min: 0, max: 9 })).map(([b, n]): TripOp => ({
        type: 'upsert_booking',
        bookingId: b,
        patch: { title: b, category: 'other', amountIdr: n },
      })),
      fc.tuple(id, fc.constantFrom('p', 'q', null)).map(([itemId, bookingId]): TripOp => ({
        type: 'link_booking',
        target: { kind: 'item', itemId },
        bookingId,
      })),
      fc.integer({ min: 12, max: 17 }).map((d): TripOp => ({
        type: 'set_meta',
        patch: { dates: { value: { startDate: '2027-02-12', endDate: `2027-02-${d}` } } },
      })),
    );
  };

  it('undoing a whole turn restores the exact content before it', async () => {
    const base = applied(trip(), [stop('a', null), stop('b', null), ...booking('p', 3, ['a'])], {
      actor: 'system',
    }).doc;
    await fc.assert(
      fc.property(
        fc.array(opArb(base.days.map((d) => d.id)), { minLength: 1, maxLength: 12 }),
        (ops) => {
          let doc = base;
          const log: Change[] = [];
          for (const op of ops) {
            const result = run(doc, [op], agent('turn-1', { approved: true }));
            if (result.status !== 'applied') continue;
            doc = result.doc;
            log.push(...result.changes);
          }
          const result = undoTurn(doc, log);
          expect(contentKey(result.doc)).toBe(contentKey(base));
          expect(result.kept).toEqual([]);
        },
      ),
      { numRuns: 400 },
    );
  });

  it('undo around interleaved user edits always yields a valid document and keeps user text', async () => {
    const base = applied(trip(), [stop('a', null), stop('b', null), ...booking('p', 3, ['a'])]).doc;
    const step = fc.tuple(fc.boolean(), opArb(base.days.map((d) => d.id)));
    await fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 14 }), (steps) => {
        let doc = base;
        const log: Change[] = [];
        for (const [isAgent, op] of steps) {
          const result = run(doc, [op], isAgent ? agent('turn-1', { approved: true }) : {});
          if (result.status !== 'applied') continue;
          doc = result.doc;
          if (isAgent) log.push(...result.changes);
        }
        const after = undoTurn(doc, log).doc;
        expect(TripDocumentSchema.safeParse(after).error).toBeUndefined();
        const dayIds = new Set(after.days.map((d) => d.id));
        for (const item of Object.values(after.items)) {
          if (item.dayId) expect(dayIds.has(item.dayId)).toBe(true);
          if (item.bookingId) expect(after.bookings[item.bookingId]).toBeDefined();
        }
        for (const item of Object.values(doc.items)) {
          if (item.stamps.text.actor === 'user')
            expect(after.items[item.id]?.label).toBe(item.label);
        }
      }),
      { numRuns: 400 },
    );
  });
});

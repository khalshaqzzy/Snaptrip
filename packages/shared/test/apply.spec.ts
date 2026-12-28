import { describe, expect, it } from 'vitest';
import {
  applyOps,
  computeLedger,
  hashOps,
  isApprovalStale,
  itemsInDay,
  TripDocumentSchema,
  type Offer,
  type TripOp,
} from '../src/index.js';
import { agent, applied, booking, ctx, NOW, run, stop, trip } from './helpers.js';

const rename = (itemId: string, label: string): TripOp => ({
  type: 'update_item',
  itemId,
  patch: { label },
});
const retime = (itemId: string, startTime: string): TripOp => ({
  type: 'update_item',
  itemId,
  patch: { startTime },
});

describe('where a new stop goes', () => {
  it('follows its time unless a place is named', () => {
    const doc = trip();
    const first = doc.days[0]!.id;
    const base = applied(doc, [stop('b', first, '11:00'), stop('d', first, '15:00')]).doc;
    const ids = (ops: TripOp[]) => itemsInDay(applied(base, ops).doc, first).map((i) => i.id);
    expect(ids([stop('a', first, '08:00')])).toEqual(['a', 'b', 'd']);
    expect(ids([stop('c', first, '12:30')])).toEqual(['b', 'c', 'd']);
    expect(ids([stop('e', first, '18:00')])).toEqual(['b', 'd', 'e']);
    expect(ids([stop('x', first)])).toEqual(['b', 'd', 'x']);
    expect(ids([{ ...stop('c', first, '12:30'), afterItemId: 'd' } as TripOp])).toEqual([
      'b',
      'd',
      'c',
    ]);
  });
});

describe('applyOps basics', () => {
  it('never mutates its input and bumps the version once per batch', () => {
    const doc = trip();
    const copy = structuredClone(doc);
    const next = applied(doc, [stop('a', doc.days[0]!.id), stop('b', doc.days[0]!.id)]).doc;
    expect(doc).toEqual(copy);
    expect(next.version).toBe(doc.version + 1);
    expect(TripDocumentSchema.safeParse(next).success).toBe(true);
  });

  it('is atomic: one bad op rejects the whole batch', () => {
    const doc = trip();
    expect(run(doc, [stop('a', null), rename('missing', 'x')])).toMatchObject({
      status: 'error',
      error: { code: 'NOT_FOUND' },
    });
  });

  it('ignores a repeated mutation id', () => {
    const doc = trip();
    const c = ctx(doc);
    const first = applyOps(doc, [stop('a', null)], c);
    if (first.status !== 'applied') throw new Error('expected applied');
    expect(applyOps(first.doc, [stop('a', null)], c).status).toBe('duplicate');
  });

  it('orders items by position ops', () => {
    let doc = trip();
    const day = doc.days[0]!.id;
    doc = applied(doc, [stop('a', day), stop('b', day), stop('c', day)]).doc;
    doc = applied(doc, [{ type: 'move_item', itemId: 'c', dayId: day, afterItemId: null }]).doc;
    doc = applied(doc, [{ type: 'move_item', itemId: 'a', dayId: day, afterItemId: 'b' }]).doc;
    expect(itemsInDay(doc, day).map((i) => i.id)).toEqual(['c', 'b', 'a']);
  });

  it('keeps the duration when only the start moves, and marks a user-set time as preferred', () => {
    let doc = trip();
    const day = doc.days[0]!.id;
    doc = applied(doc, [stop('a', day, '22:30', 0, { durationMin: null, endTime: '00:30' })]).doc;
    expect(doc.items.a).toMatchObject({
      startDate: '2027-02-12',
      endDate: '2027-02-13',
      flexibility: 'flexible',
    });
    doc = applied(doc, [retime('a', '20:00')]).doc;
    expect(doc.items.a).toMatchObject({
      endDate: '2027-02-12',
      endTime: '22:00',
      flexibility: 'preferred',
    });
  });

  it('rejects an end before the start', () => {
    const doc = trip();
    const op = stop('a', doc.days[0]!.id, '10:00', 0, { endDate: '2027-02-12', endTime: '09:00' });
    expect(run(doc, [op])).toMatchObject({ status: 'error', error: { code: 'VALIDATION' } });
  });
});

describe('field-group revisions', () => {
  const setup = () => {
    const doc = trip();
    return applied(doc, [stop('a', doc.days[0]!.id, '10:00')]).doc;
  };

  it('lets a user edit win over a newer agent write', () => {
    const base = setup();
    const byAgent = applied(base, [rename('a', 'Agent')], agent()).doc;
    const result = applied(byAgent, [rename('a', 'Mine')], { baseVersion: base.version });
    expect(result.doc.items.a!.label).toBe('Mine');
  });

  it('rejects a stale agent write with the current user value', () => {
    const base = setup();
    const byUser = applied(base, [rename('a', 'Mine')]).doc;
    expect(run(byUser, [rename('a', 'Agent')], agent('t', { baseVersion: base.version }))).toEqual({
      status: 'conflict',
      conflicts: [
        {
          entity: 'item',
          id: 'a',
          group: 'text',
          current: expect.objectContaining({ label: 'Mine' }),
        },
      ],
    });
  });

  it('reports a conflict between two tabs of the same user', () => {
    const base = setup();
    const tab1 = applied(base, [rename('a', 'Tab 1')]).doc;
    expect(run(tab1, [rename('a', 'Tab 2')], { baseVersion: base.version }).status).toBe(
      'conflict',
    );
  });

  it('lets writes to different groups pass, in either order', () => {
    const base = setup();
    const x = applied(
      applied(base, [rename('a', 'Mine')]).doc,
      [retime('a', '12:00')],
      agent('t', { baseVersion: base.version }),
    ).doc;
    const y = applied(
      applied(base, [retime('a', '12:00')], agent('t')).doc,
      [rename('a', 'Mine')],
      { baseVersion: base.version },
    ).doc;
    for (const doc of [x, y])
      expect(doc.items.a).toMatchObject({ label: 'Mine', startTime: '12:00' });
  });

  it('brings back an item the agent removed while the user was editing it', () => {
    let base = setup();
    base = applied(base, booking('bk', 100_000, ['a']), agent('t0')).doc;
    const removed = applied(base, [{ type: 'remove_item', itemId: 'a' }], agent()).doc;
    expect(removed.items.a).toBeUndefined();
    expect(removed.bookings.bk).toBeUndefined();
    const result = applied(removed, [rename('a', 'Mine')], { baseVersion: base.version });
    expect(result.doc.items.a).toMatchObject({
      label: 'Mine',
      bookingId: 'bk',
      startTime: '10:00',
    });
    expect(result.doc.bookings.bk!.amountIdr).toBe(100_000);
    expect(result.doc.tombstones).toEqual({});
    expect(result.notices).toContainEqual({ kind: 'RESTORED', itemIds: ['a'] });
  });

  it('does not let the agent revive an item the user removed', () => {
    const base = setup();
    const removed = applied(base, [{ type: 'remove_item', itemId: 'a' }]).doc;
    expect(run(removed, [rename('a', 'x')], agent('t', { baseVersion: base.version })).status).toBe(
      'conflict',
    );
  });
});

describe('bookings', () => {
  it('forces agent prices to ai_estimate and user prices to user_edited', () => {
    const doc = trip();
    const byAgent = applied(doc, booking('bk', 500_000, []), agent()).doc;
    expect(byAgent.bookings.bk!.priceSource).toBe('ai_estimate');
    const byUser = applied(byAgent, [
      { type: 'upsert_booking', bookingId: 'bk', patch: { amountIdr: 1 } },
    ]).doc;
    expect(byUser.bookings.bk!.priceSource).toBe('user_edited');
    const picked = applied(byUser, [
      { type: 'upsert_booking', bookingId: 'bk', patch: { amountIdr: 2 }, estimated: true },
    ]).doc;
    expect(picked.bookings.bk!.priceSource).toBe('ai_estimate');
  });

  const offer = (over: Partial<Offer> = {}): Offer => ({
    offerRef: 'offer-1',
    amountIdr: 3_951_718,
    travelers: 2,
    outbound: [
      {
        from: 'CGK',
        to: 'DPS',
        departDate: '2027-02-12',
        departTime: '08:00',
        arriveDate: '2027-02-12',
        arriveTime: '10:55',
        carrier: 'Example Air',
        number: 'XA101',
      },
    ],
    inbound: [],
    checkedBags: 0,
    bookingUrl: 'https://example.com/offer',
    capturedAt: NOW,
    outdated: false,
    ...over,
  });
  const use: TripOp = {
    type: 'upsert_booking',
    bookingId: 'bk',
    patch: { title: 'Flight', category: 'flight' },
    offerRef: 'offer-1',
  };

  it('copies a fare only from a stored, fresh offer', () => {
    const doc = trip();
    expect(run(doc, [use]).status).toBe('error');
    expect(run(doc, [{ type: 'put_offers', offers: [offer()] }], agent()).status).toBe('error');
    const stored = applied(doc, [{ type: 'put_offers', offers: [offer()] }], {
      actor: 'system',
    }).doc;
    expect(applied(stored, [use], agent()).doc.bookings.bk).toMatchObject({
      amountIdr: 3_951_718,
      priceSource: 'kiwi_quote',
      capturedAt: NOW,
    });
    expect(run(stored, [use], { now: '2027-02-01T03:30:01Z' })).toMatchObject({
      error: { code: 'STALE' },
    });
  });

  it('drops fares nobody chose once they are too old to choose', () => {
    const later = '2027-02-01T03:30:01Z';
    const put = (refs: string[], capturedAt = NOW): TripOp => ({
      type: 'put_offers',
      offers: refs.map((offerRef) => ({ ...offer(), offerRef, capturedAt })),
    });
    let doc = applied(trip(), [put(['offer-1', 'offer-2'])], { actor: 'system' }).doc;
    doc = applied(doc, [use]).doc;
    doc = applied(doc, [put(['offer-3'])], { actor: 'system' }).doc;
    expect(Object.keys(doc.offers)).toEqual(['offer-1', 'offer-2', 'offer-3']);
    doc = applied(doc, [put(['offer-4'], later)], { actor: 'system', now: later }).doc;
    expect(Object.keys(doc.offers)).toEqual(['offer-1', 'offer-4']);
  });

  it('marks offers outdated when travelers change, without scaling amounts', () => {
    let doc = applied(trip(), [{ type: 'put_offers', offers: [offer()] }], { actor: 'system' }).doc;
    doc = applied(doc, [use]).doc;
    doc = applied(doc, [
      { type: 'set_meta', patch: { travelers: { value: { adults: 3, children: 0, infants: 0 } } } },
    ]).doc;
    expect(doc.offers['offer-1']!.outdated).toBe(true);
    expect(computeLedger(doc)).toMatchObject({ projectedIdr: 3_951_718, perPersonIdr: 1_317_239 });
    expect(run(doc, [use])).toMatchObject({ error: { code: 'STALE' } });
  });

  it('locks every linked item when paid and keeps the lock after reverting to unbooked', () => {
    let doc = trip();
    const [d1, , , d4] = doc.days;
    doc = applied(doc, [
      stop('out', d1!.id),
      stop('back', d4!.id),
      ...booking('bk', 900_000, ['out', 'back']),
    ]).doc;
    const pay = (paymentStatus: 'paid' | 'unbooked'): TripOp => ({
      type: 'upsert_booking',
      bookingId: 'bk',
      patch: { paymentStatus },
    });
    doc = applied(doc, [pay('paid')]).doc;
    expect([doc.items.out!.locked, doc.items.back!.locked]).toEqual([true, true]);
    expect(computeLedger(doc)).toMatchObject({ projectedIdr: 900_000, paidIdr: 900_000 });
    doc = applied(doc, [pay('unbooked')]).doc;
    expect([doc.items.out!.locked, doc.items.back!.locked]).toEqual([true, true]);
  });

  it('keeps a foreign amount unpriced until the user enters IDR', () => {
    let doc = trip();
    doc = applied(
      doc,
      booking('bk', null, [], { originalAmount: 120, originalCurrency: 'SGD' }),
    ).doc;
    expect(computeLedger(doc)).toMatchObject({
      projectedIdr: 0,
      foreignBookingIds: ['bk'],
      unpricedBookingIds: ['bk'],
    });
    doc = applied(doc, [
      { type: 'upsert_booking', bookingId: 'bk', patch: { amountIdr: 1_450_000 } },
    ]).doc;
    expect(doc.bookings.bk).toMatchObject({
      amountIdr: 1_450_000,
      originalAmount: 120,
      originalCurrency: 'SGD',
    });
  });

  it('drops a booking with its last item but keeps one that is still shared', () => {
    let doc = trip();
    const day = doc.days[0]!.id;
    doc = applied(doc, [
      stop('a', day),
      stop('b', day),
      ...booking('bk', 1_000_000, ['a', 'b']),
    ]).doc;
    doc = applied(doc, [{ type: 'remove_item', itemId: 'a' }]).doc;
    expect(computeLedger(doc).projectedIdr).toBe(1_000_000);
    doc = applied(doc, [{ type: 'remove_item', itemId: 'b' }]).doc;
    expect(computeLedger(doc).projectedIdr).toBe(0);
  });
});

describe('agent boundaries', () => {
  const five = (stated: ('dates' | 'destinations')[] = []) => {
    const doc = trip({ destinations: ['Bali'] }, stated);
    return applied(
      doc,
      ['a', 'b', 'c', 'd', 'e'].map((id) => stop(id, doc.days[0]!.id)),
    ).doc;
  };
  const remove = (itemId: string): TripOp => ({ type: 'remove_item', itemId });

  it('can never pay, unlock, or claim a proof, even with approval', () => {
    let doc = five();
    doc = applied(doc, [
      { type: 'set_lock', itemId: 'a', locked: true },
      ...booking('bk', 1, ['b']),
    ]).doc;
    const forbidden: TripOp[] = [
      { type: 'set_lock', itemId: 'a', locked: false },
      { type: 'upsert_booking', bookingId: 'bk', patch: { paymentStatus: 'paid' } },
      { type: 'upsert_booking', bookingId: 'bk', patch: { paymentStatus: 'booked_pay_later' } },
      { type: 'upsert_booking', bookingId: 'bk', patch: { amountIdr: 2 }, fromProof: true },
    ];
    for (const op of forbidden) {
      expect(run(doc, [op], agent('t', { approved: true }))).toMatchObject({
        error: { code: 'VALIDATION' },
      });
    }
  });

  it('stages changes to locked, booked and user-priced data', () => {
    let doc = five();
    doc = applied(doc, [
      { type: 'set_lock', itemId: 'a', locked: true },
      ...booking('paid', 1000, ['b'], { paymentStatus: 'paid' }),
      ...booking('mine', 2000, ['c']),
    ]).doc;
    const cases: [TripOp, string][] = [
      [retime('a', '12:00'), 'PROTECTED_ITEM'],
      [rename('b', 'x'), 'PROTECTED_ITEM'],
      [{ type: 'upsert_booking', bookingId: 'mine', patch: { amountIdr: 9 } }, 'USER_PRICE'],
      [remove('c'), 'USER_PRICE'],
    ];
    for (const [op, reason] of cases) {
      expect(run(doc, [op], agent()), JSON.stringify(op)).toMatchObject({
        status: 'needs_approval',
        reasons: [reason],
      });
      expect(run(doc, [op]).status).toBe('applied');
    }
  });

  it('counts replacements across the whole turn', () => {
    const start = five();
    const over = agent('t', { turnStart: start });
    let doc = applied(start, [remove('a')], over).doc;
    doc = applied(doc, [remove('b')], over).doc;
    expect(run(doc, [remove('c')], over)).toMatchObject({ reasons: ['MAJOR_REPLACEMENT'] });
    expect(run(doc, [{ type: 'move_item', itemId: 'c', dayId: null }], over)).toMatchObject({
      reasons: ['MAJOR_REPLACEMENT'],
    });
    expect(run(doc, [rename('c', 'Different')], over)).toMatchObject({
      reasons: ['MAJOR_REPLACEMENT'],
    });
    expect(run(doc, [remove('c')], { ...over, initialRemix: true }).status).toBe('applied');
    expect(run(doc, [retime('c', '09:00')], over).status).toBe('applied');
  });

  it('does not count what the user removed, or small trips', () => {
    const start = five();
    const over = agent('t', { turnStart: start });
    let doc = applied(start, [remove('a')]).doc;
    doc = applied(doc, [remove('b')]).doc;
    expect(run(doc, [remove('c')], over).status).toBe('applied');
    const small = applied(trip(), [stop('x', null), stop('y', null), stop('z', null)]).doc;
    expect(run(small, [remove('x'), remove('y')], agent()).status).toBe('applied');
  });

  const newDates: TripOp = {
    type: 'set_meta',
    patch: { dates: { value: { startDate: '2027-03-01', endDate: '2027-03-04' } } },
  };

  it('gates stated dates and destinations but not unedited assumptions', () => {
    expect(run(five(), [newDates], agent()).status).toBe('applied');
    expect(run(five(['dates']), [newDates], agent())).toMatchObject({
      reasons: ['STATED_TRIP_CHANGE'],
    });
    // Taking the stops out first does not turn it into an empty trip.
    const stated = five(['dates']);
    const emptied = applied(
      stated,
      Object.keys(stated.items).map(remove),
      agent('t', { approved: true }),
    ).doc;
    expect(run(emptied, [newDates], agent('t', { turnStart: stated }))).toMatchObject({
      reasons: expect.arrayContaining(['STATED_TRIP_CHANGE']),
    });
    const move: TripOp = { type: 'set_meta', patch: { destinations: { value: ['Lombok'] } } };
    expect(run(five(['destinations']), [move], agent())).toMatchObject({
      reasons: ['STATED_TRIP_CHANGE'],
    });
    const booked = applied(five(), booking('bk', 1, ['a'], { paymentStatus: 'paid' })).doc;
    expect(run(booked, [newDates], agent())).toMatchObject({
      reasons: expect.arrayContaining(['STATED_TRIP_CHANGE']),
    });
    expect(run(trip({}, ['dates']), [newDates], agent()).status).toBe('applied');
  });

  it('turns a user-edited assumption into a stated one', () => {
    const doc = applied(five(), [newDates]).doc;
    expect(doc.brief.dates.provenance).toBe('stated');
  });

  it('binds an approval to exact ops and detects later writes', () => {
    let doc = applied(five(), [{ type: 'set_lock', itemId: 'a', locked: true }]).doc;
    const ops = [retime('a', '12:00')];
    const staged = run(doc, ops, agent());
    if (staged.status !== 'needs_approval') throw new Error('expected approval');
    expect(staged.opHash).toBe(hashOps(ops));
    expect(hashOps([retime('a', '12:01')])).not.toBe(staged.opHash);
    const unrelated = applied(doc, [rename('b', 'x')]).doc;
    expect(isApprovalStale(unrelated, staged.targets)).toBe(false);
    expect(applied(unrelated, ops, agent('t', { approved: true })).doc.items.a).toMatchObject({
      startTime: '12:00',
      locked: true,
    });
    doc = applied(doc, [retime('a', '15:00')]).doc;
    expect(isApprovalStale(doc, staged.targets)).toBe(true);
  });
});

describe('date changes', () => {
  const dates = (startDate: string, endDate: string): TripOp => ({
    type: 'set_meta',
    patch: { dates: { value: { startDate, endDate } } },
  });
  const full = () => {
    let doc = trip({ dates: { startDate: '2027-02-12', endDate: '2027-02-16' } });
    doc = applied(
      doc,
      doc.days.map((d, i) => stop(`s${i + 1}`, d.id, '10:00', 60, { notes: `note ${i + 1}` })),
    ).doc;
    return applied(doc, booking('bk', 700_000, ['s5'], { paymentStatus: 'paid' })).doc;
  };

  it('parks stops from removed days and loses nothing', () => {
    const before = full();
    const { doc, notices } = applied(before, [dates('2027-02-12', '2027-02-14')]);
    expect(doc.days).toHaveLength(3);
    expect(Object.keys(doc.items).sort()).toEqual(Object.keys(before.items).sort());
    expect(
      itemsInDay(doc, null)
        .map((i) => i.id)
        .sort(),
    ).toEqual(['s4', 's5']);
    expect(doc.items.s5).toMatchObject({
      startDate: '2027-02-16',
      notes: 'note 5',
      bookingId: 'bk',
    });
    expect(computeLedger(doc)).toEqual(computeLedger(before));
    expect(notices).toContainEqual({ kind: 'PARKED', itemIds: ['s4', 's5'] });
  });

  it('keeps the way there, the way back and the bed at the ends of the trip', () => {
    const flight = (id: string, dayId: string, at: string): TripOp =>
      stop(id, dayId, at, 120, { type: 'flight' });
    const start = trip({ dates: { startDate: '2027-02-12', endDate: '2027-02-14' } });
    const [first, , last] = start.days;
    const doc = applied(start, [
      flight('out', first!.id, '08:00'),
      flight('back', last!.id, '18:00'),
      stop('bed', first!.id, '14:00', 60, {
        type: 'stay',
        startDate: '2027-02-12',
        endDate: '2027-02-14',
      }),
      stop('late', last!.id, '20:00'),
    ]).doc;
    for (const [from, to] of [
      ['2027-02-12', '2027-02-16'],
      ['2027-02-12', '2027-02-13'],
      ['2027-02-13', '2027-02-14'],
      ['2027-02-10', '2027-02-14'],
      ['2027-03-01', '2027-03-05'],
    ] as const) {
      const now = applied(doc, [dates(from, to)]).doc;
      expect(now.items.out).toMatchObject({ dayId: now.days[0]!.id, startDate: from });
      expect(now.items.back).toMatchObject({ dayId: now.days.at(-1)!.id, startDate: to });
      expect(now.items.bed).toMatchObject({ startDate: from, endDate: to });
    }
    const paid = applied(doc, booking('bk', 700_000, ['back'], { paymentStatus: 'paid' })).doc;
    const longer = applied(paid, [dates('2027-02-12', '2027-02-16')]).doc;
    expect(longer.items.back).toMatchObject({ dayId: last!.id, startDate: '2027-02-14' });
  });

  it('keeps calendar days when the start is trimmed', () => {
    const { doc } = applied(full(), [dates('2027-02-14', '2027-02-16')]);
    expect(doc.items.s3!.dayId).toBe(doc.days[0]!.id);
    expect(
      itemsInDay(doc, null)
        .map((i) => i.id)
        .sort(),
    ).toEqual(['s1', 's2']);
  });

  it('shifts the plan as a block but leaves booked items on their real dates', () => {
    const { doc } = applied(full(), [dates('2027-03-01', '2027-03-05')]);
    expect(doc.items.s1).toMatchObject({ dayId: doc.days[0]!.id, startDate: '2027-03-01' });
    expect(doc.items.s5).toMatchObject({ dayId: null, startDate: '2027-02-16' });
  });
});

describe('legs', () => {
  it('drops a stored choice when its stops are no longer neighbours, but keeps its booking', () => {
    let doc = trip();
    const day = doc.days[0]!.id;
    doc = applied(doc, [
      stop('a', day),
      stop('b', day),
      stop('c', day),
      {
        type: 'set_mode',
        target: {
          scope: 'leg',
          fromItemId: 'a',
          toItemId: 'b',
          mode: 'CUSTOM',
          customDurationMin: 90,
        },
      },
      {
        type: 'upsert_booking',
        bookingId: 'ferry',
        patch: { title: 'Ferry', category: 'transport', amountIdr: 300_000 },
      },
      {
        type: 'link_booking',
        target: { kind: 'leg', fromItemId: 'a', toItemId: 'b' },
        bookingId: 'ferry',
      },
    ]).doc;
    const { doc: next, notices } = applied(doc, [
      { type: 'move_item', itemId: 'c', dayId: day, afterItemId: 'a' },
    ]);
    expect(next.legs).toEqual({});
    expect(notices).toContainEqual({ kind: 'LEG_RESET', legIds: ['a--b'] });
    expect(computeLedger(next).projectedIdr).toBe(300_000);
  });
});

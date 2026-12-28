import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  computeLedger,
  buildReceipt,
  emptyLiveContext,
  encodeRunEvent,
  EndpointRegistry,
  itemsInDay,
  ExtractedBookingsPayloadSchema,
  parseRunEvent,
  previewOps,
  PublicStorySnapshotSchema,
  RunCursor,
  SseDecoder,
  StoredReceiptSchema,
  TripDocumentSchema,
  type RunEvent,
  type StoredReceipt,
  type TripOp,
} from '../src/index.js';
import { agent, applied, booking, NOW, stop, trip } from './helpers.js';

describe('persisted schemas', () => {
  const doc = applied(trip(), [stop('a', null), ...booking('b', 1, ['a'])]).doc;

  it('round-trips through JSON', () => {
    expect(TripDocumentSchema.parse(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
  });

  it.each([
    'displayName',
    'formattedAddress',
    'rating',
    'regularOpeningHours',
    'photos',
    'durationMinLive',
    'polyline',
    'location',
  ])('rejects %s on trips, items and bookings', (field) => {
    const bad = [
      { ...doc, [field]: 1 },
      { ...doc, items: { a: { ...doc.items.a, [field]: 1 } } },
      { ...doc, bookings: { b: { ...doc.bookings.b, [field]: 1 } } },
    ];
    for (const value of bad) expect(TripDocumentSchema.safeParse(value).success).toBe(false);
  });

  it('has no place for private data in stories or identity numbers in extractions', () => {
    const story = {
      slug: 's',
      title: 'T',
      destinations: ['Bali'],
      provenance: 'community',
      tripState: 'planned',
      durationDays: 1,
      dates: null,
      tags: [],
      cover: null,
      photos: [],
      costSummary: null,
      days: [],
      publishedAt: NOW,
    };
    expect(PublicStorySnapshotSchema.safeParse(story).success).toBe(true);
    for (const field of ['origin', 'ownerEmail', 'notes', 'confirmationMasked']) {
      expect(PublicStorySnapshotSchema.safeParse({ ...story, [field]: 'x' }).success).toBe(false);
    }
    const extracted = {
      category: 'flight',
      provider: 'X',
      confirmationMasked: null,
      total: 1,
      currency: 'IDR',
      paymentStatus: 'paid',
      passengers: 2,
      segments: [],
      stay: null,
      confidence: 1,
      lowConfidenceFields: [],
    };
    expect(ExtractedBookingsPayloadSchema.safeParse({ bookings: [extracted] }).success).toBe(true);
    expect(
      ExtractedBookingsPayloadSchema.safeParse({ bookings: [{ ...extracted, passport: 'X' }] })
        .success,
    ).toBe(false);
    expect(
      ExtractedBookingsPayloadSchema.safeParse({
        bookings: [{ ...extracted, confirmationMasked: 'ABC123' }],
      }).success,
    ).toBe(false);
  });
});

describe('endpoint registry', () => {
  const all = Object.entries(EndpointRegistry).flatMap(([ns, group]) =>
    Object.entries(group).map(([name, e]) => ({ name: `${ns}.${name}`, ...e })),
  );

  it('uses unique routes whose parameters exist in the input', () => {
    expect(new Set(all.map((e) => `${e.method} ${e.path}`)).size).toBe(all.length);
    for (const e of all) {
      const params = [...e.path.matchAll(/:(\w+)/g)].map((m) => m[1]!);
      for (const p of params) expect(Object.keys(e.input.shape), `${e.name} ${p}`).toContain(p);
    }
  });

  it('accepts only same-origin return paths', () => {
    const ok = (returnTo: string) =>
      EndpointRegistry.session.signIn.input.safeParse({ returnTo, intentId: null }).success;
    expect(['/', '/trip/1?x=1'].every(ok)).toBe(true);
    expect(['https://evil.test', '//evil.test', '/\\evil.test', ''].some(ok)).toBe(false);
  });
});

describe('change receipt', () => {
  const setup = () => {
    let doc = trip();
    const day = doc.days[0]!.id;
    doc = applied(doc, [
      stop('a', day, '10:00', 120),
      stop('b', day, '13:00'),
      stop('c', day, '15:00'),
      ...booking('bk', 100_000, ['a']),
      { type: 'set_lock', itemId: 'c', locked: true },
    ]).doc;
    return { doc, day };
  };

  it('previews exactly what a commit reports', () => {
    const { doc } = setup();
    const live = emptyLiveContext(NOW);
    const ops: TripOp[] = [
      { type: 'update_item', itemId: 'b', patch: { startTime: '11:00' } },
      {
        type: 'upsert_booking',
        bookingId: 'bk',
        patch: { amountIdr: 250_000, paymentStatus: 'paid' },
      },
    ];
    const preview = previewOps(
      doc,
      ops,
      { actor: 'user', baseVersion: doc.version, now: NOW },
      live,
    );
    if (preview.status !== 'ok') throw new Error('expected preview');
    const commit = applied(doc, ops);
    expect(preview.receipt).toEqual(buildReceipt(doc, commit.doc, commit.changes, live));
    expect(preview.receipt.stored).toMatchObject({
      projectedDeltaIdr: 150_000,
      projectedIdr: computeLedger(commit.doc).projectedIdr,
      stopsPerDay: commit.doc.days.map((d) => itemsInDay(commit.doc, d.id).length),
      paidDeltaIdr: 250_000,
      protectedIds: ['c'],
    });
    expect(preview.receipt.live.introduced.map((d) => d.code)).toEqual(['TIME_OVERLAP']);
  });

  it('previews gated agent ops without applying them', () => {
    const { doc } = setup();
    const preview = previewOps(
      doc,
      [{ type: 'remove_item', itemId: 'c' }],
      { ...agent(), baseVersion: doc.version, now: NOW },
      emptyLiveContext(NOW),
    );
    expect(preview).toMatchObject({
      status: 'ok',
      receipt: { stored: { changes: [{ id: 'c', action: 'removed', label: 'Stop c' }] } },
    });
    expect(doc.items.c).toBeDefined();
  });

  it('leaves out what a turn both added and removed again', () => {
    const doc = trip();
    const dayId = doc.days[0]!.id;
    const first = applied(doc, [stop('a', dayId, '09:00'), stop('b', dayId, '11:00')]);
    const second = applied(first.doc, [{ type: 'remove_item', itemId: 'b' }]);
    const changes = [...first.changes, ...second.changes];
    const { stored } = buildReceipt(doc, second.doc, changes, emptyLiveContext(NOW));
    expect(stored.changes.map((c) => [c.id, c.action])).toEqual([['a', 'added']]);
  });

  it('tells a new price from a changed stop', () => {
    const before = applied(trip(), [stop('a', null)]).doc;
    const priced = applied(before, [
      { type: 'upsert_booking', bookingId: 'x', patch: { title: 'Entry', category: 'activity' } },
      { type: 'link_booking', target: { kind: 'item', itemId: 'a' }, bookingId: 'x' },
    ]);
    const live = emptyLiveContext(NOW);
    const actionOf = (r: { stored: StoredReceipt }) =>
      r.stored.changes.find((c) => c.entity === 'item')?.action;
    expect(actionOf(buildReceipt(before, priced.doc, priced.changes, live))).toBe('priced');
    // Finding a copied stop on the map is nothing a traveler would call a change.
    const pinned = applied(priced.doc, [
      { type: 'update_item', itemId: 'a', patch: { placeId: 'place-a' } },
    ]);
    const all = [...priced.changes, ...pinned.changes];
    expect(actionOf(buildReceipt(before, pinned.doc, all, live))).toBe('priced');
    const alone = buildReceipt(priced.doc, pinned.doc, pinned.changes, live);
    expect(alone.stored.changes).toEqual([]);
    const renamed = applied(priced.doc, [
      { type: 'update_item', itemId: 'a', patch: { label: 'Another stop' } },
    ]);
    const both = [...priced.changes, ...renamed.changes];
    expect(actionOf(buildReceipt(before, renamed.doc, both, live))).toBe('changed');
    // Another name says what it stands in for. A new price does not.
    const nameWas = (r: ReturnType<typeof buildReceipt>) =>
      r.stored.changes.find((c) => c.entity === 'item')?.was;
    expect(nameWas(buildReceipt(before, renamed.doc, both, live))).toBeTruthy();
    expect(nameWas(buildReceipt(before, priced.doc, priced.changes, live))).toBeUndefined();
  });

  it('stores no live values', () => {
    const { doc } = setup();
    const ops: TripOp[] = [{ type: 'move_item', itemId: 'a', dayId: null }];
    const result = applied(doc, ops);
    const { stored } = buildReceipt(doc, result.doc, result.changes, emptyLiveContext(NOW));
    expect(StoredReceiptSchema.parse(stored)).toEqual(stored);
    expect(StoredReceiptSchema.safeParse({ ...stored, travelDeltaMin: 5 }).success).toBe(false);
    expect(stored.changes).toEqual([
      {
        entity: 'item',
        id: 'a',
        label: 'Stop a',
        action: 'parked',
        stop: { type: 'activity', day: 0, startTime: '10:00' },
        from: { day: 1, startTime: '10:00' },
      },
    ]);
  });
});

describe('SSE codec', () => {
  const events: RunEvent[] = [
    { runId: 'r', seq: 1, type: 'text.delta', data: { text: 'Kopi ☕ di Ubud\nbaris 2' } },
    { runId: 'r', seq: 2, type: 'heartbeat', data: { at: NOW } },
    {
      runId: 'r',
      seq: 3,
      type: 'run.finished',
      data: { status: 'completed', receipt: null, message: null, suggestions: [] },
    },
  ];
  const wire = `retry: 1000\n: comment\n\n${events.map(encodeRunEvent).join('')}`;

  it.each(['\n', '\r\n', '\r'])('decodes any chunk split with %j line endings', async (eol) => {
    const bytes = new TextEncoder().encode(wire.replaceAll('\n', eol) + (eol === '\r' ? ':' : ''));
    await fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 40 }), { minLength: 1 }), (sizes) => {
        const decoder = new SseDecoder();
        const out: RunEvent[] = [];
        for (let at = 0, i = 0; at < bytes.length; i++) {
          const size = sizes[i % sizes.length]!;
          out.push(...decoder.push(bytes.slice(at, at + size)));
          at += size;
        }
        expect(out).toEqual(events);
      }),
    );
  });

  it('does not emit an unfinished event', () => {
    expect(new SseDecoder().push(encodeRunEvent(events[0]!).slice(0, -1))).toEqual([]);
  });

  it('rejects unknown types and extra payload fields', () => {
    expect(() => parseRunEvent({ runId: 'r', seq: 1, type: 'nope', data: {} })).toThrow();
    expect(() => parseRunEvent({ runId: 'r', seq: 1, type: 'toString', data: {} })).toThrow();
    expect(() => parseRunEvent({ ...events[1], data: { at: NOW, rating: 4.8 } })).toThrow();
  });

  it('drops replayed events', () => {
    const cursor = new RunCursor(1);
    expect([...events, ...events].filter((e) => cursor.accept(e)).map((e) => e.seq)).toEqual([
      2, 3,
    ]);
  });
});

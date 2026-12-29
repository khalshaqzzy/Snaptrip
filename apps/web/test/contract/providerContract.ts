import {
  itemsInDay,
  type RunEvent,
  type SnaptripDataProvider,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

export interface ProviderHarness {
  provider: SnaptripDataProvider;
  /** Completes a real redirect sign-in for `redirectUrl` as this user and returns `returnTo`. */
  completeSignIn(redirectUrl: string, userId: string): Promise<string>;
  /** Lets background runs make progress for this much time. */
  advance(ms: number): Promise<void>;
  dispose(): Promise<void>;
}

// Real files, however small: the API opens them.
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** One empty page. */
export const PDF_BYTES = new TextEncoder().encode(
  [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >> endobj',
    'trailer << /Root 1 0 R /Size 4 >>',
    '%%EOF',
  ].join('\n'),
);
/** Two by two pixels. */
export const PNG_BYTES = fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQI12Mo75gJRAwQCgAsJgZhNmMf5gAAAABJRU5ErkJggg==',
);
/** The same with the name of a camera in it. */
export const JPEG_EXIF_BYTES = fromBase64(
  '/9j/4QDIRXhpZgAASUkqAAgAAAAHAA8BAgAEAAAAQ2FtABIBAwABAAAAAQAAABoBBQABAAAAYgAAABsBBQABAAAAagAAACgBAwABAAAAAgAAABMCAwABAAAAAQAAAGmHBAABAAAAcgAAAAAAAAA4YwAA6AMAADhjAADoAwAABgAAkAcABAAAADAyMTABkQcABAAAAAECAwAAoAcABAAAADAxMDABoAMAAQAAAP//AAACoAQAAQAAAAIAAAADoAQAAQAAAAIAAAAAAAAA/9sAQwAbEhQXFBEbFxYXHhwbIChCKyglJShROj0wQmBVZWRfVV1baniZgWpxkHNbXYW1hpCeo6utq2eAvMm6pseZqKuk/9sAQwEcHh4oIyhOKytOpG5dbqSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSkpKSk/8AAEQgAAgACAwEiAAIRAQMRAf/EABUAAQEAAAAAAAAAAAAAAAAAAAAB/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABQBAQAAAAAAAAAAAAAAAAAAAAL/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCgGD//2Q==',
);

/**
 * Behaviour every provider must share. Runs against the mock and, from `apps/api`, against the API.
 * Messages in brackets name what the agent does: a model that is replaced plays the same scripts.
 */
export function describeProviderContract(name: string, create: () => Promise<ProviderHarness>) {
  describe(`provider contract: ${name}`, () => {
    let h: ProviderHarness;
    let p: SnaptripDataProvider;
    let n = 0;
    const id = () => `client-${Date.now()}-${++n}`;

    beforeEach(async () => {
      h = await create();
      p = h.provider;
    });
    afterEach(() => h.dispose());

    const signIn = async (
      userId = 'user-1',
      intentId: string | null = null,
      returnTo = '/trips',
    ) => {
      const { redirectUrl } = await p.session.signIn({ returnTo, intentId });
      return h.completeSignIn(redirectUrl, userId);
    };
    const edit = (
      trip: TripDocument,
      ops: TripOp[],
      over: { baseVersion?: number; id?: string } = {},
    ) =>
      p.trips.applyOps({
        tripId: trip.id,
        clientMutationId: over.id ?? id(),
        baseVersion: over.baseVersion ?? trip.version,
        ops,
      });
    const apply = async (trip: TripDocument, ops: TripOp[], mutationId?: string) => {
      const result = await edit(trip, ops, mutationId ? { id: mutationId } : {});
      if (result.status !== 'applied') throw new Error(JSON.stringify(result));
      return result.trip;
    };
    const planned = async () => {
      const trip = await p.trips.create({ clientMutationId: id(), setup: null });
      return apply(trip, [
        {
          type: 'set_meta',
          patch: {
            origin: { value: 'Jakarta' },
            destinations: { value: ['Bali'] },
            dates: { value: { startDate: '2027-02-12', endDate: '2027-02-15' } },
            travelers: { value: { adults: 2, children: 0, infants: 0 } },
          },
        },
      ]);
    };
    const stop = (trip: TripDocument, itemId: string, startTime = '10:00'): TripOp => ({
      type: 'add_item',
      itemId,
      dayId: trip.days[0]!.id,
      item: { type: 'activity', label: `Stop ${itemId}`, startTime, durationMin: 60 },
    });
    const collect = async (runId: string, afterSeq = 0) => {
      const events: RunEvent[] = [];
      let finished = false;
      const reading = (async () => {
        for await (const event of p.runs.events({ runId, afterSeq })) events.push(event);
      })().finally(() => (finished = true));
      for (let i = 0; i < 200 && !finished; i++) await h.advance(500);
      await reading;
      return events;
    };

    describe('access', () => {
      it('lets guests browse but not touch trips', async () => {
        expect(await p.session.get({})).toBeNull();
        const { entries } = await p.feed.list({ filters: {}, cursor: null });
        expect((await p.stories.get({ slug: entries[0]!.slug })).isOwner).toBe(false);
        await expect(p.trips.list({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
        await expect(p.feed.save({ slug: entries[0]!.slug })).rejects.toMatchObject({
          code: 'UNAUTHORIZED',
        });
      });

      it('hides another user’s trip as if it did not exist', async () => {
        await signIn('user-1');
        const trip = await planned();
        const run = await p.runs.start({
          clientRequestId: id(),
          tripId: trip.id,
          prompt: '[ask]',
          scope: null,
        });
        await collect(run.id);
        await p.session.signOut({});
        await signIn('user-2');
        const calls = [
          p.trips.get({ tripId: trip.id }),
          p.trips.delete({ tripId: trip.id }),
          p.trips.getLiveContext({ tripId: trip.id }),
          edit(trip, [stop(trip, 'x')]),
          p.runs.stop({ runId: run.id }),
          p.approvals.list({ tripId: trip.id }),
          p.proofs.list({ tripId: trip.id }),
        ];
        for (const result of await Promise.allSettled(calls)) {
          expect(result).toMatchObject({ status: 'rejected', reason: { code: 'NOT_FOUND' } });
        }
        expect(await p.trips.list({})).toEqual([]);
      });

      it('rejects a return path to another site', async () => {
        await expect(
          p.session.signIn({ returnTo: '//evil.test', intentId: null }),
        ).rejects.toMatchObject({ code: 'VALIDATION' });
      });
    });

    describe('a trip from the fields', () => {
      const setup = {
        destination: 'Bali',
        days: 3,
        startDate: '2027-03-12',
        travelers: { adults: 2, children: 1, infants: 0 },
        origin: 'Surabaya',
        targetBudgetIdr: 9_000_000,
        interests: ['coffee'],
        pace: 'relaxed' as const,
        transportPreference: 'AUTO' as const,
        note: '',
      };

      it('starts with what was chosen, marked as said by the traveler', async () => {
        await signIn('user-1');
        const clientMutationId = id();
        const trip = await p.trips.create({ clientMutationId, setup });
        expect(trip.days.map((d) => d.date)).toEqual(['2027-03-12', '2027-03-13', '2027-03-14']);
        expect(trip.brief).toMatchObject({
          destinations: { value: ['Bali'], provenance: 'stated' },
          travelers: { value: setup.travelers, provenance: 'stated' },
          targetBudgetIdr: { value: 9_000_000, provenance: 'stated' },
        });
        expect((await p.trips.create({ clientMutationId, setup })).id).toBe(trip.id);
        await expect(
          p.trips.create({ clientMutationId: id(), setup: { ...setup, days: 40 } }),
        ).rejects.toMatchObject({ code: 'VALIDATION' });
      });

      it('survives signing in on the way', async () => {
        const { intentId } = await p.intents.create({
          action: { kind: 'plan_prompt', prompt: '3 days in Bali', setup },
        });
        await signIn('user-1', intentId);
        const { resultTripId } = await p.intents.claim({ intentId });
        const trip = await p.trips.get({ tripId: resultTripId! });
        expect(trip.brief.travelers.value).toEqual(setup.travelers);
        expect(trip.brief.origin).toMatchObject({ value: 'Surabaya', provenance: 'stated' });
      });
    });

    describe('guest intents', () => {
      it('turns a prompt into one trip, however often it is claimed', async () => {
        const { intentId } = await p.intents.create({
          action: { kind: 'plan_prompt', prompt: '3 days in Bali', setup: null },
        });
        const returnTo = await signIn('user-1', intentId);
        const first = await p.intents.claim({ intentId });
        const second = await p.intents.claim({ intentId });
        expect(first).toMatchObject({ status: 'claimed_and_consumed' });
        expect(second.resultTripId).toBe(first.resultTripId);
        expect(returnTo).toBe(`/trip/${first.resultTripId}`);
        expect(await p.trips.list({})).toHaveLength(1);
      });

      it('keeps the guest input when sign-in is cancelled', async () => {
        const action = { kind: 'plan_prompt' as const, prompt: 'Weekend in Bandung', setup: null };
        const { intentId } = await p.intents.create({ action });
        await p.session.signIn({ returnTo: '/', intentId });
        expect(await p.intents.get({ intentId })).toMatchObject({ status: 'created', action });
      });

      it('resumes a save', async () => {
        const slug = (await p.feed.list({ filters: {}, cursor: null })).entries[0]!.slug;
        const { intentId } = await p.intents.create({ action: { kind: 'save', slug } });
        expect(await signIn('user-1', intentId, `/t/${slug}`)).toBe(`/t/${slug}`);
        expect((await p.feed.saved({})).map((s) => s.slug)).toEqual([slug]);
      });
    });

    describe('trip mutations', () => {
      beforeEach(() => signIn());

      it('creates a trip once per client mutation id', async () => {
        const clientMutationId = id();
        const a = await p.trips.create({ clientMutationId, setup: null });
        expect((await p.trips.create({ clientMutationId, setup: null })).id).toBe(a.id);
      });

      it('applies, persists and deduplicates edits', async () => {
        const trip = await planned();
        const mutationId = id();
        const next = await apply(trip, [stop(trip, 'a')], mutationId);
        expect(await p.trips.get({ tripId: trip.id })).toEqual(next);
        const again = await edit(trip, [stop(trip, 'a')], { id: mutationId });
        expect(again).toMatchObject({ status: 'duplicate', trip: { version: next.version } });
      });

      it('reports a two-tab conflict with the current value', async () => {
        const trip = await planned();
        const base = await apply(trip, [stop(trip, 'a')]);
        const rename = (label: string): TripOp[] => [
          { type: 'update_item', itemId: 'a', patch: { label } },
        ];
        await apply(base, rename('Tab 1'));
        expect(await edit(base, rename('Tab 2'))).toMatchObject({
          status: 'conflict',
          conflicts: [{ id: 'a', group: 'text', current: { label: 'Tab 1' } }],
        });
      });

      it('undoes a deletion', async () => {
        const trip = await planned();
        const before = await apply(trip, [stop(trip, 'a')]);
        const mutationId = id();
        await apply(before, [{ type: 'remove_item', itemId: 'a' }], mutationId);
        const undone = await p.trips.undoMutation({
          tripId: trip.id,
          mutationId,
          clientMutationId: id(),
        });
        expect(undone.trip.items.a).toMatchObject({ label: 'Stop a' });
        expect(undone).toMatchObject({ revertedCount: 1, keptCount: 0 });
      });

      it('keeps live data out of the trip', async () => {
        let trip = await planned();
        trip = await apply(trip, [
          {
            ...stop(trip, 'a'),
            item: { type: 'activity', label: 'Mine', placeId: 'place-1' },
          } as TripOp,
          {
            ...stop(trip, 'b', '14:00'),
            item: { type: 'activity', label: 'Next', startTime: '14:00', placeId: 'place-2' },
          } as TripOp,
        ]);
        const live = await p.trips.getLiveContext({ tripId: trip.id });
        const name = live.places['place-1']!.displayName!;
        expect(name).toBeTruthy();
        expect(live.legs['a--b']!.durationMin).toBeGreaterThan(0);
        expect(JSON.stringify(await p.trips.get({ tripId: trip.id }))).not.toContain(name);
      });

      it('does not accept proof prices or offers through the edit endpoint', async () => {
        const trip = await planned();
        await expect(
          edit(trip, [
            {
              type: 'upsert_booking',
              bookingId: 'b',
              fromProof: true,
              patch: { title: 'x', category: 'other', amountIdr: 1 },
            },
          ]),
        ).rejects.toMatchObject({ code: 'VALIDATION' });
        expect(await edit(trip, [{ type: 'put_offers', offers: [] }])).toMatchObject({
          status: 'error',
        });
      });

      it('deletes a trip', async () => {
        const trip = await planned();
        await p.trips.delete({ tripId: trip.id });
        await expect(p.trips.get({ tripId: trip.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
      });

      it('summarises stops per day, published slug and proof count', async () => {
        let trip = await planned();
        trip = await apply(trip, [stop(trip, 'a'), stop(trip, 'b', '14:00')]);
        await p.proofs.upload({ tripId: trip.id, fileName: 'ticket.pdf', bytes: PDF_BYTES });
        const [summary] = await p.trips.list({});
        expect(summary).toMatchObject({
          id: trip.id,
          stopsPerDay: [2, 0, 0, 0],
          publishedSlug: null,
          proofCount: 1,
        });
      });
    });

    describe('runs', () => {
      beforeEach(() => signIn());

      it('streams ordered events and ends once', async () => {
        const trip = await planned();
        const run = await p.runs.start({
          clientRequestId: id(),
          tripId: trip.id,
          prompt: '3 days in Bali',
          scope: null,
        });
        const events = await collect(run.id);
        expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
        expect(events.at(-1)).toMatchObject({
          type: 'run.finished',
          data: { status: 'completed' },
        });
        expect(await p.runs.active({ tripId: trip.id })).toBeNull();
        expect(await collect(run.id, 3)).toEqual(events.slice(3));
        const history = await p.runs.list({ tripId: trip.id });
        const { createdAt, endedAt } = history[0]!;
        expect(Date.parse(endedAt!)).toBeGreaterThanOrEqual(Date.parse(createdAt));
        expect(run.endedAt).toBeNull();
        expect(history.map((r) => r.id)).toEqual([run.id]);
      });

      it('allows one active run and can stop and send', async () => {
        const trip = await planned();
        const first = await p.runs.start({
          clientRequestId: id(),
          tripId: trip.id,
          prompt: '[slow]',
          scope: null,
        });
        await expect(
          p.runs.start({ clientRequestId: id(), tripId: trip.id, prompt: 'x', scope: null }),
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        const scope = { dayId: trip.days[0]!.id, itemId: null };
        const second = await p.runs.stopAndSend({
          clientRequestId: id(),
          runId: first.id,
          prompt: '[ask]',
          scope,
        });
        expect([first.scope, second.scope]).toEqual([null, scope]);
        expect((await p.runs.active({ tripId: trip.id }))?.id).toBe(second.id);
        expect((await collect(first.id)).at(-1)).toMatchObject({ data: { status: 'stopped' } });
      });

      it('takes a message into a run once, and starts the next one after its end', async () => {
        const trip = await planned();
        const run = await p.runs.start({
          clientRequestId: id(),
          tripId: trip.id,
          prompt: '[listen]',
          scope: null,
        });
        const message = {
          runId: run.id,
          clientRequestId: id(),
          prompt: 'no seafood',
          scope: null,
        };
        expect((await p.runs.steer(message)).id).toBe(run.id);
        const events = await collect(run.id);
        expect((await p.runs.steer(message)).id).toBe(run.id);
        expect(events.filter((e) => e.type === 'steering').map((e) => e.data)).toEqual(
          ['queued', 'read'].map((state) => ({
            id: message.clientRequestId,
            prompt: 'no seafood',
            state,
          })),
        );
        expect(events.at(-1)).toMatchObject({ data: { message: 'Heard: no seafood' } });
        const late = { ...message, clientRequestId: id(), prompt: '[ask]' };
        const next = await p.runs.steer(late);
        expect(next.id).not.toBe(run.id);
        expect((await p.runs.steer(late)).id).toBe(next.id);
      });

      it('speaks while it works, points to stops and times, and keeps wishes', async () => {
        const trip = await planned();
        const added = await edit(trip, [stop(trip, 'a'), stop(trip, 'b')]);
        if (added.status !== 'applied') throw new Error('not applied');
        const run = await p.runs.start({
          clientRequestId: id(),
          tripId: trip.id,
          prompt: '[long]',
          scope: null,
        });
        const events = await collect(run.id);
        const types = events.map((e) => e.type);
        expect(types).toContain('commentary');
        expect(types.indexOf('references')).toBe(types.indexOf('text.delta') - 1);
        const asked = events.find((e) => e.type === 'questions')!.data;
        expect(asked.questions).toHaveLength(2);
        const time = await p.runs.rideTime({ runId: run.id, refId: 'r1' });
        expect(time).toMatchObject({ beforeMinutes: null });
        await expect(p.runs.rideTime({ runId: run.id, refId: 'r7' })).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
        const [wish] = await p.trips.wishes({ tripId: trip.id });
        expect(wish!.text).toBe('Less time in the car');
        expect(await p.trips.forgetWish({ tripId: trip.id, wishId: wish!.id })).toEqual([]);
      });

      it('suggests one of the choices and says that it tries again', async () => {
        const trip = await planned();
        const ask = async (prompt: string) => {
          const run = await p.runs.start({
            clientRequestId: id(),
            tripId: trip.id,
            prompt,
            scope: null,
          });
          return collect(run.id);
        };
        const question = (await ask('[ask]')).find((e) => e.type === 'ask_user')!.data;
        expect(question.choices.map((c) => c.id)).toContain(question.suggestedId);
        const tries = (await ask('[retry]')).filter((e) => e.type === 'retrying');
        expect(tries.map((e) => e.data)).toEqual([
          { state: 'waiting', attempt: 2, of: 3 },
          { state: 'over', attempt: 2, of: 3 },
        ]);
      });

      it('starts one run for a request that is sent twice', async () => {
        const trip = await planned();
        const request = {
          tripId: trip.id,
          clientRequestId: id(),
          prompt: '3 days in Bali',
          scope: null,
        };
        const first = await p.runs.start(request);
        expect((await p.runs.start(request)).id).toBe(first.id);
        await collect(first.id);
        // Also when the first one has ended since.
        expect((await p.runs.start(request)).id).toBe(first.id);
        const next = await p.runs.start({ ...request, clientRequestId: id(), prompt: '[slow]' });
        const send = { runId: next.id, clientRequestId: id(), prompt: '[ask]', scope: null };
        const second = await p.runs.stopAndSend(send);
        expect((await p.runs.stopAndSend(send)).id).toBe(second.id);
        expect(await p.runs.list({ tripId: trip.id })).toHaveLength(3);
      });

      it('remembers that a turn was taken back', async () => {
        const trip = await planned();
        const run = await p.runs.start({
          tripId: trip.id,
          clientRequestId: id(),
          prompt: '3 days in Bali',
          scope: null,
        });
        expect(run.undone).toBeNull();
        await collect(run.id);
        const { revertedCount, keptCount } = await p.trips.undoTurn({
          tripId: trip.id,
          turnId: run.turnId,
          clientMutationId: id(),
        });
        expect(revertedCount).toBeGreaterThan(0);
        const undone = { reverted: revertedCount, kept: keptCount };
        expect(await p.runs.list({ tripId: trip.id })).toMatchObject([{ id: run.id, undone }]);
      });

      it('stages protected changes and applies them once approved', async () => {
        let trip = await planned();
        trip = await apply(trip, [
          stop(trip, 'a'),
          { type: 'set_lock', itemId: 'a', locked: true },
        ]);
        const run = await p.runs.start({
          clientRequestId: id(),
          tripId: trip.id,
          prompt: '[approval]',
          scope: null,
        });
        const events = await collect(run.id);
        expect(events.at(-1)).toMatchObject({ data: { status: 'completed' } });
        expect(events.some((e) => e.type === 'approval.requested')).toBe(true);
        expect((await p.trips.get({ tripId: trip.id })).items.a!.startTime).toBe('10:00');
        const [approval] = await p.approvals.list({ tripId: trip.id });
        const result = await p.approvals.approve({ approvalId: approval!.id });
        expect(result.approval.status).toBe('approved');
        expect(result.trip.items.a).toMatchObject({ startTime: '15:00', locked: true });
        const repeat = await p.approvals.approve({ approvalId: approval!.id });
        expect(repeat.trip.version).toBe(result.trip.version);
      });
    });

    describe('bookings', () => {
      beforeEach(() => signIn());

      it('uses a stored fare by reference', async () => {
        const trip = await planned();
        const { offers, status, trip: next } = await p.travel.searchFlights({ tripId: trip.id });
        expect(status).toBe('live');
        const done = await apply(next, [
          {
            type: 'upsert_booking',
            bookingId: 'f',
            patch: { title: 'Flight', category: 'flight' },
            offerRef: offers[0]!.offerRef,
          },
        ]);
        expect(done.bookings.f).toMatchObject({
          amountIdr: offers[0]!.amountIdr,
          priceSource: 'kiwi_quote',
        });
      });

      it('combines several opened booking sites into one check', async () => {
        const trip = await planned();
        await apply(trip, [stop(trip, 'a')]);
        const target = { tripId: trip.id, itemId: 'a' };
        await p.handoff.opened({ ...target, ota: 'traveloka' });
        const check = await p.handoff.opened({ ...target, ota: 'tiket' });
        expect(await p.handoff.pending({ tripId: trip.id })).toEqual([check]);
        expect(check.openedOtas).toEqual(['traveloka', 'tiket']);
        await p.handoff.close({ checkId: check.id, outcome: 'dismissed' });
        expect(await p.handoff.pending({ tripId: trip.id })).toEqual([]);
        expect((await p.trips.get({ tripId: trip.id })).bookings).toEqual({});
      });

      it('changes nothing until a proof is confirmed, then counts a round trip once', async () => {
        const trip = await planned();
        const proof = await p.proofs.upload({
          tripId: trip.id,
          fileName: 'round-trip.pdf',
          bytes: PDF_BYTES,
        });
        expect(proof.status).toBe('pending_confirmation');
        expect((await p.trips.get({ tripId: trip.id })).version).toBe(trip.version);
        const confirm = {
          proofId: proof.id,
          bookingIndex: 0,
          paymentStatus: 'paid' as const,
          itemIds: null,
          amountIdr: null,
          clientMutationId: id(),
          baseVersion: trip.version,
        };
        const result = await p.proofs.confirm(confirm);
        if (result.status !== 'applied') throw new Error(JSON.stringify(result));
        expect(Object.values(result.trip.bookings)).toMatchObject([
          {
            amountIdr: 3_450_000,
            priceSource: 'proof_extracted',
            paymentStatus: 'paid',
            confirmationMasked: 'SA••••',
          },
        ]);
        expect(Object.values(result.trip.items).map((i) => i.locked)).toEqual([true, true]);
        expect(result.receipt.paidDeltaIdr).toBe(3_450_000);
        expect((await p.proofs.confirm(confirm)).status).toBe('duplicate');

        const downloaded = await p.proofs.file({ proofId: proof.id });
        expect(downloaded.mimeType).toBe('application/pdf');
        expect(Array.from(downloaded.bytes)).toEqual(Array.from(PDF_BYTES));

        const dup = await p.proofs.upload({
          tripId: trip.id,
          fileName: 'round-trip-copy.pdf',
          bytes: PDF_BYTES,
        });
        expect(dup.duplicateOf).toBe('round-trip.pdf');

        const removed = await p.proofs.remove({ proofId: proof.id });
        expect(Object.values(removed.trip.bookings)[0]).toMatchObject({
          amountIdr: 3_450_000,
          paymentStatus: 'paid',
          documentId: null,
        });
        await expect(p.proofs.file({ proofId: proof.id })).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
      });

      it('routes a single leg and compares stays', async () => {
        let trip = await planned();
        trip = await apply(trip, [
          stop(trip, 'a', '10:00'),
          stop(trip, 'b', '14:00'),
          { type: 'update_item', itemId: 'a', patch: { placeId: 'place-1' } },
          { type: 'update_item', itemId: 'b', patch: { placeId: 'place-2' } },
          {
            type: 'add_item',
            itemId: 'stay-1',
            dayId: trip.days[0]!.id,
            item: { type: 'stay', label: 'Ubud guesthouse', startTime: '14:00' },
          },
        ]);
        const leg = await p.travel.routeLeg({
          tripId: trip.id,
          fromItemId: 'a',
          toItemId: 'b',
          mode: 'TWO_WHEELER',
        });
        expect(leg).toMatchObject({ mode: 'TWO_WHEELER', status: 'ok', betaNotice: true });
        expect(leg.durationMin).toBeGreaterThan(0);

        const stays = await p.travel.compareStays({ tripId: trip.id, itemId: 'stay-1' });
        expect(stays.length).toBeGreaterThan(0);
        expect(stays.length).toBeLessThanOrEqual(5);
        expect(stays[0]!.nightlyMinIdr).toBeLessThanOrEqual(stays[0]!.nightlyMaxIdr);
      });
    });

    describe('feed and stories', () => {
      it('pages without duplicates and ends', async () => {
        const ids: string[] = [];
        let cursor: string | null = null;
        do {
          const page: Awaited<ReturnType<typeof p.feed.list>> = await p.feed.list({
            filters: { sort: 'budget' },
            cursor,
          });
          ids.push(...page.entries.map((e) => e.id));
          cursor = page.nextCursor;
        } while (cursor);
        expect(ids.length).toBeGreaterThan(12);
        expect(new Set(ids).size).toBe(ids.length);
      });

      it('manages draft photos, cover selection and EXIF reporting', async () => {
        await signIn();
        let trip = await planned();
        trip = await apply(trip, [stop(trip, 'a')]);

        const first = await p.photos.upload({
          tripId: trip.id,
          fileName: 'morning.jpg',
          bytes: JPEG_EXIF_BYTES,
        });
        expect(first).toMatchObject({ isCover: true, hadMetadata: true, itemId: null });

        const second = await p.photos.upload({
          tripId: trip.id,
          fileName: 'temple.png',
          bytes: PNG_BYTES,
        });
        expect(second).toMatchObject({ isCover: false, hadMetadata: false });

        const updated = await p.photos.update({
          photoId: second.id,
          itemId: 'a',
          caption: 'Morning light',
          isCover: true,
        });
        expect(updated).toMatchObject({ itemId: 'a', caption: 'Morning light', isCover: true });
        const listed = await p.photos.list({ tripId: trip.id });
        expect(listed.find((ph) => ph.id === first.id)?.isCover).toBe(false);

        const preview = await p.stories.preview({
          tripId: trip.id,
          title: 'Photo trip',
          tripState: 'traveled',
          includeCosts: false,
          includeDates: false,
        });
        expect(preview.leftOut.photosWithMetadata).toBe(1);
        expect(preview.story.cover?.caption).toBe('Morning light');

        // Removing the cover hands it to the photo that is left, and undoing gives it back.
        await p.photos.remove({ photoId: second.id });
        expect(await p.photos.list({ tripId: trip.id })).toMatchObject([
          { id: first.id, isCover: true },
        ]);
        const restored = await p.photos.restore({ photoId: second.id });
        expect(restored.find((ph) => ph.id === second.id)).toMatchObject({
          isCover: true,
          caption: 'Morning light',
        });
        expect(restored.find((ph) => ph.id === first.id)?.isCover).toBe(false);

        await p.photos.remove({ photoId: first.id });
        expect((await p.photos.list({ tripId: trip.id })).map((ph) => ph.id)).toEqual([second.id]);
      });

      it('filters', async () => {
        const { entries } = await p.feed.list({
          filters: { destination: 'bali', duration: '3-4' },
          cursor: null,
        });
        expect(entries.length).toBeGreaterThan(0);
        expect(entries.every((e) => e.destinations.includes('Bali') && e.durationDays === 3)).toBe(
          true,
        );
        expect(entries.every((e) => e.outline.length > 0)).toBe(true);
      });

      it('publishes without private data and withdraws with GONE', async () => {
        await signIn();
        let trip = await planned();
        trip = await apply(trip, [
          stop(trip, 'a'),
          { type: 'update_item', itemId: 'a', patch: { notes: 'PRIVATE-NOTE' } },
        ]);
        const input = {
          tripId: trip.id,
          title: 'My Bali trip',
          tripState: 'planned' as const,
          includeCosts: true,
          includeDates: false,
        };
        const preview = await p.stories.preview(input);
        expect(preview.leftOut.privateNotes).toBe(1);
        expect((await p.stories.publication({ tripId: trip.id })).state).toBe('private');
        const initial = await p.stories.publish(input);
        let slug = initial.slug;
        if (initial.status === 'checking') {
          expect((await p.stories.publication({ tripId: trip.id })).state).toBe('checking');
          await h.advance(2_000);
          const pub = await p.stories.publication({ tripId: trip.id });
          expect(pub.state).toBe('published_public');
          slug = pub.slug;
        }
        expect(slug).toBeTruthy();
        expect((await p.stories.publish(input)).slug).toBe(slug);
        const { story, isOwner } = await p.stories.get({ slug: slug! });
        expect(isOwner).toBe(true);
        expect(JSON.stringify(story)).not.toMatch(/PRIVATE-NOTE|Jakarta|2027-02/);
        await p.stories.unpublish({ slug: slug! });
        expect((await p.stories.publication({ tripId: trip.id })).state).toBe('unpublished');
        await expect(p.stories.get({ slug: slug! })).rejects.toMatchObject({ code: 'GONE' });
        const { entries } = await p.feed.list({ filters: { sort: 'recent' }, cursor: null });
        expect(entries.some((e) => e.slug === slug)).toBe(false);
      });

      it('lets only an operator hide a story', async () => {
        await signIn('user-1');
        await expect(p.stories.hide({ slug: 'singapore-by-mrt' })).rejects.toMatchObject({
          code: 'NOT_FOUND',
        });
        await p.session.signOut({});
        await signIn('operator');
        await p.stories.hide({ slug: 'singapore-by-mrt' });
        await expect(p.stories.get({ slug: 'singapore-by-mrt' })).rejects.toMatchObject({
          code: 'GONE',
        });
      });
    });

    it('remixes a story, reports the diff and restores a stop', async () => {
      await signIn();
      const setup = {
        origin: 'Surabaya',
        startDate: '2027-03-01',
        travelers: { adults: 2, children: 0, infants: 0 },
        targetBudgetIdr: 6_000_000,
        transportPreference: 'AUTO' as const,
        note: '',
      };
      const request = { clientRequestId: id(), slug: 'bali-temples-and-coffee', setup };
      const { trip, run } = await p.remix.start(request);
      const again = await p.remix.start(request);
      expect([again.trip.id, again.run.id]).toEqual([trip.id, run.id]);
      expect(trip.bookings).toEqual({});
      expect(trip.brief.dates).toMatchObject({
        provenance: 'stated',
        value: { startDate: '2027-03-01', endDate: '2027-03-03' },
      });
      expect(
        (await p.remix.diff({ tripId: trip.id })).entries.some(
          (e) => e.progress === 'carried_over',
        ),
      ).toBe(true);
      await collect(run.id);
      const { entries, original } = await p.remix.diff({ tripId: trip.id });
      expect(original).toMatchObject({ slug: 'bali-temples-and-coffee' });
      expect(original?.costs?.perPersonIdr).toBeGreaterThan(0);
      // One stop became another. The others stay, some at an hour that fits the new flights.
      const adapted = entries.filter((e) => e.originalLabel !== null);
      expect(adapted).toHaveLength(1);
      const others = entries.filter((e) => e !== adapted[0]);
      expect(others.every((e) => e.state === (e.was ? 'adapted' : 'kept'))).toBe(true);
      const restored = await p.remix.restore({
        tripId: trip.id,
        itemId: adapted[0]!.itemId,
        clientMutationId: id(),
      });
      if (restored.status !== 'applied') throw new Error('expected applied');
      expect(restored.trip.items[adapted[0]!.itemId]!.label).toBe(adapted[0]!.originalLabel);
      // Koper places the flight first and keeps the stay of the original instead of adding another.
      const day = itemsInDay(restored.trip, restored.trip.days[0]!.id);
      expect(day[0]!.type).toBe('flight');
      expect(day.filter((i) => i.type === 'stay')).toHaveLength(1);

      const own = await p.trips.create({ clientMutationId: id(), setup: null });
      expect(await p.remix.diff({ tripId: own.id })).toEqual({ original: null, entries: [] });
    });
  });
}

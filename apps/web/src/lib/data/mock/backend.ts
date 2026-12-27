import {
  applyOps,
  buildReceipt,
  buildStorySnapshot,
  computeLedger,
  createTrip,
  deriveLegs,
  forkStory,
  isApprovalStale,
  matchProofItems,
  proofConfirmOps,
  resolveMode,
  SnaptripError,
  undo,
  type ApplyContext,
  type ApplyResult,
  type Approval,
  type ChangeReceipt,
  type EphemeralLiveContext,
  type FeedEntry,
  type MutationResult,
  type Offer,
  type Proof,
  type Run,
  type RunEvent,
  type SnaptripDataProvider,
  type StoredReceipt,
  type TripDocument,
  type TripOp,
  type UndoScope,
} from '@snaptrip/shared';
import { bindEndpoints, type EndpointHandlers } from '../bind.js';
import { readRunEvents } from '../run-events.js';
import {
  FEED,
  MOCK_SENTINEL,
  STORIES,
  syntheticLeg,
  syntheticOffer,
  syntheticPlace,
} from './fixtures.js';
import { extractProof } from './proofs.js';
import { selectScenario, type ScenarioApi } from './scenarios.js';
import { mockWire } from './stream.js';
import {
  emptyState,
  memoryStorage,
  type MockState,
  type MockStorage,
  type TripRecord,
} from './state.js';

const HEARTBEAT_MS = 8_000;
const HOUR_MS = 3_600_000;
const PAGE_SIZE = 6;
const TERMINAL: Run['status'][] = ['completed', 'stopped', 'interrupted', 'failed'];

class StopSignal extends Error {}

/** Applied by the caller that is allowed to make the change. */
type Mutation = Pick<ApplyContext, 'actor' | 'mutationId' | 'baseVersion'> & Partial<ApplyContext>;

/**
 * In-browser stand-in for the API. It stores state and scripts provider behaviour; every trip rule
 * comes from `@snaptrip/shared`.
 */
export class MockBackend {
  readonly sentinel = MOCK_SENTINEL;
  private readonly state: MockState;
  private readonly controllers = new Map<string, AbortController>();
  private readonly settled = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();
  /** Test and demo switch for the flight provider. */
  kiwi: 'live' | 'down' = 'live';

  constructor(private readonly storage: MockStorage = memoryStorage()) {
    const saved = storage.read();
    this.state = saved ? (JSON.parse(saved) as MockState) : emptyState();
    for (const story of STORIES) {
      this.state.stories[story.slug] ??= { story, ownerId: null, gone: false };
    }
    // Runs do not survive a restart; the traveler can resume them.
    for (const run of Object.values(this.state.runs)) {
      if (!TERMINAL.includes(run.status))
        this.finishRun(run.id, 'interrupted', 'The assistant was interrupted');
    }
    this.save();
  }

  createProvider(): SnaptripDataProvider {
    return bindEndpoints(
      async (name, endpoint, raw) => {
        // Resolve on a later task, as a network call would.
        await Promise.resolve();
        const parsed = endpoint.input.safeParse(raw);
        if (!parsed.success) {
          throw new SnaptripError('VALIDATION', `${name}: ${parsed.error.issues[0]!.message}`);
        }
        const { session } = this.state;
        if (endpoint.access !== 'public' && !session) {
          throw new SnaptripError('UNAUTHORIZED', 'Sign in to continue');
        }
        if (endpoint.access === 'operator' && !session!.isOperator) {
          throw new SnaptripError('NOT_FOUND', 'Not found');
        }
        const [namespace, method] = name.split('.') as [keyof EndpointHandlers, string];
        const group = this.handlers[namespace] as Record<string, (input: unknown) => unknown>;
        const output = await group[method]!(parsed.data);
        this.save();
        return endpoint.output.parse(structuredClone(output));
      },
      (input) => this.events(input),
    );
  }

  // --- helpers -----------------------------------------------------------------------------------

  private now = () => new Date().toISOString();
  private id = (prefix = 'id') => `${prefix}-${++this.state.counter}`;
  private save(): void {
    this.storage.write(JSON.stringify(this.state));
  }

  private get userId(): string {
    if (!this.state.session) throw new SnaptripError('UNAUTHORIZED', 'Sign in to continue');
    return this.state.session.userId;
  }

  /** Someone else's trip looks exactly like a missing one. */
  private trip(tripId: string): TripRecord {
    const record = this.state.trips[tripId];
    if (!record || record.ownerId !== this.userId)
      throw new SnaptripError('NOT_FOUND', 'Trip not found');
    return record;
  }

  private owned<T extends { tripId: string }>(entity: T | undefined): T {
    if (!entity) throw new SnaptripError('NOT_FOUND', 'Not found');
    this.trip(entity.tripId);
    return entity;
  }

  private publicRun(run: Run & { events: RunEvent[] }): Run {
    const { events: _events, ...rest } = run;
    return rest;
  }

  private activeRun(tripId: string) {
    return Object.values(this.state.runs).find(
      (r) => r.tripId === tripId && !TERMINAL.includes(r.status),
    );
  }

  private addTrip(doc: TripDocument, remix: TripRecord['remix'] = null): TripRecord {
    const record: TripRecord = {
      ownerId: this.userId,
      doc,
      log: [],
      updatedAt: this.now(),
      publishedSlug: null,
      remix,
    };
    this.state.trips[doc.id] = record;
    return record;
  }

  private mutate(
    record: TripRecord,
    ops: TripOp[],
    mutation: Mutation,
  ): { result: ApplyResult; receipt: ChangeReceipt | null } {
    const before = record.doc;
    const result = applyOps(before, ops, {
      now: this.now(),
      newId: () => this.id('day'),
      ...mutation,
    });
    if (result.status !== 'applied') return { result, receipt: null };
    record.doc = result.doc;
    record.updatedAt = this.now();
    record.log.push({
      mutationId: mutation.mutationId,
      turnId: mutation.turnId ?? null,
      changes: result.changes,
    });
    this.save();
    return {
      result,
      receipt: buildReceipt(before, result.doc, result.changes, this.liveContext(result.doc)),
    };
  }

  private userMutation(
    record: TripRecord,
    ops: TripOp[],
    mutationId: string,
    baseVersion: number,
  ): MutationResult {
    const { result, receipt } = this.mutate(record, ops, {
      actor: 'user',
      mutationId,
      baseVersion,
    });
    switch (result.status) {
      case 'applied':
        return {
          status: 'applied',
          trip: record.doc,
          receipt: receipt!.stored,
          notices: result.notices,
        };
      case 'duplicate':
        return { status: 'duplicate', trip: record.doc };
      case 'conflict':
        return { status: 'conflict', trip: record.doc, conflicts: result.conflicts };
      case 'error':
        return { status: 'error', error: result.error };
      case 'needs_approval':
        throw new Error('User edits are never gated');
    }
  }

  private undo(tripId: string, scope: UndoScope, clientMutationId: string) {
    const record = this.trip(tripId);
    const before = record.doc;
    const receipt = (doc: TripDocument, changes: TripRecord['log'][number]['changes']) =>
      buildReceipt(before, doc, changes, this.liveContext(doc)).stored;
    if (before.recentMutationIds.includes(clientMutationId)) {
      return { trip: before, receipt: receipt(before, []), revertedCount: 0, keptCount: 0 };
    }
    const entries = record.log.filter((e) =>
      scope.kind === 'turn' ? e.turnId === scope.turnId : e.mutationId === scope.mutationId,
    );
    if (!entries.length) throw new SnaptripError('NOT_FOUND', 'There is nothing to undo');
    const result = undo(
      before,
      entries.flatMap((e) => e.changes),
      scope,
      {
        mutationId: clientMutationId,
        newId: () => this.id('day'),
      },
    );
    record.doc = result.doc;
    record.updatedAt = this.now();
    record.log.push({ mutationId: clientMutationId, turnId: null, changes: result.changes });
    return {
      trip: result.doc,
      receipt: receipt(result.doc, result.changes),
      revertedCount: result.reverted.length,
      keptCount: result.kept.length,
    };
  }

  private liveContext(doc: TripDocument): EphemeralLiveContext {
    const live: EphemeralLiveContext = {
      now: this.now(),
      places: {},
      legs: {},
      checkingDayIds: [],
    };
    const placeIds = [...new Set(Object.values(doc.items).flatMap((i) => i.placeId ?? []))];
    placeIds.forEach((id, i) => (live.places[id] = syntheticPlace(id, i)));
    const city = doc.brief.destinations.value[0]?.toLowerCase() ?? '';
    for (const day of doc.days) {
      deriveLegs(doc, day).forEach((leg, i) => {
        const { mode } = resolveMode(doc, leg);
        const missing =
          (['tokyo', 'kyoto'].includes(city) && mode === 'TRANSIT') ||
          (city === 'seoul' && mode !== 'TRANSIT' && mode !== 'CUSTOM');
        live.legs[leg.id] = missing
          ? {
              ...syntheticLeg(mode, i),
              status: 'unavailable',
              durationMin: null,
              distanceM: null,
              message: 'Live routing for this mode is not available in Snaptrip here',
            }
          : syntheticLeg(mode, i);
      });
    }
    return live;
  }

  // --- runs --------------------------------------------------------------------------------------

  private emit(runId: string, type: RunEvent['type'], data: RunEvent['data']): void {
    const run = this.state.runs[runId]!;
    run.lastSeq += 1;
    run.events.push({ runId, seq: run.lastSeq, type, data } as RunEvent);
    this.save();
    for (const wake of this.listeners) wake();
  }

  private finishRun(
    runId: string,
    status: 'completed' | 'stopped' | 'interrupted',
    message: string | null,
    receipt: StoredReceipt | null = null,
    suggestions: string[] = [],
  ): void {
    this.state.runs[runId]!.status = status;
    this.emit(runId, 'run.finished', { status, receipt, message, suggestions });
  }

  private startRun(tripId: string, prompt: string, initialRemix = false): Run {
    const record = this.trip(tripId);
    if (this.activeRun(tripId)) {
      throw new SnaptripError('CONFLICT', 'The assistant is already working on this trip');
    }
    const run: Run & { events: RunEvent[] } = {
      id: this.id('run'),
      tripId,
      turnId: this.id('turn'),
      status: 'running',
      prompt,
      lastSeq: 0,
      createdAt: this.now(),
      events: [],
    };
    this.state.runs[run.id] = run;
    const controller = new AbortController();
    this.controllers.set(run.id, controller);
    const work = this.execute(run, record, controller.signal, initialRemix);
    this.settled.set(run.id, work);
    return this.publicRun(run);
  }

  private async execute(
    run: Run & { events: RunEvent[] },
    record: TripRecord,
    signal: AbortSignal,
    initialRemix: boolean,
  ): Promise<void> {
    const turnStart = record.doc;
    let baseVersion = record.doc.version;
    let lastEventAt = Date.now();
    let gated = false;
    const emit: ScenarioApi['emit'] = (type, data) => {
      lastEventAt = Date.now();
      this.emit(run.id, type, data as RunEvent['data']);
    };
    const sleep = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        const stop = () => {
          clearTimeout(timer);
          reject(new StopSignal());
        };
        const timer = setTimeout(() => {
          signal.removeEventListener('abort', stop);
          resolve();
        }, ms);
        if (signal.aborted) stop();
        else signal.addEventListener('abort', stop, { once: true });
      });

    const api: ScenarioApi = {
      prompt: run.prompt,
      emit,
      wait: async (ms) => {
        const until = Date.now() + ms;
        while (Date.now() < until) {
          const untilBeat = lastEventAt + HEARTBEAT_MS - Date.now();
          await sleep(Math.max(0, Math.min(until - Date.now(), untilBeat)));
          if (Date.now() - lastEventAt >= HEARTBEAT_MS) emit('heartbeat', { at: this.now() });
        }
      },
      read: () => {
        baseVersion = record.doc.version;
        return record.doc;
      },
      newId: () => this.id('item'),
      edit: (ops) => {
        const { turnId } = run;
        const mutationId = this.id('mut');
        const { result, receipt } = this.mutate(record, ops, {
          actor: 'agent',
          turnId,
          mutationId,
          baseVersion,
          turnStart,
          initialRemix,
        });
        if (result.status === 'applied') {
          baseVersion = result.doc.version;
          emit('ops.applied', {
            turnId,
            mutationId,
            version: result.doc.version,
            receipt: receipt!.stored,
          });
        }
        if (result.status === 'needs_approval') {
          gated = true;
          const approval = this.stageApproval(run, record, ops, result);
          const preview = applyOps(record.doc, ops, {
            actor: 'agent',
            turnId,
            mutationId: 'preview',
            baseVersion,
            now: this.now(),
            newId: () => 'preview-day',
            approved: true,
          });
          const stored =
            preview.status === 'applied'
              ? buildReceipt(
                  record.doc,
                  preview.doc,
                  preview.changes,
                  this.liveContext(preview.doc),
                ).stored
              : { changes: [], protectedIds: [], projectedDeltaIdr: 0, paidDeltaIdr: 0 };
          emit('approval.requested', {
            approvalId: approval.id,
            reasons: approval.reasons,
            receipt: stored,
          });
        }
        return result;
      },
      offers: (status) => this.searchFlights(record, status),
      markChecked: (itemId) => {
        if (record.remix && !record.remix.checked.includes(itemId))
          record.remix.checked.push(itemId);
      },
    };

    try {
      const { message, suggestions } = await selectScenario(run.prompt)(api);
      this.finishRun(
        run.id,
        'completed',
        message,
        this.turnReceipt(record, turnStart, run.turnId),
        gated ? [] : suggestions,
      );
    } catch (error) {
      if (error instanceof StopSignal) {
        const receipt = this.turnReceipt(record, turnStart, run.turnId);
        this.finishRun(run.id, 'stopped', 'Stopped. Everything already added is saved.', receipt);
        return;
      }
      const known = error instanceof SnaptripError;
      run.status = 'failed';
      this.emit(run.id, 'run.error', {
        error: {
          code: known ? error.code : 'UPSTREAM_DEGRADED',
          message: known ? error.message : 'The assistant stopped unexpectedly',
        },
        retryable: true,
      });
      if (!known) throw error;
    } finally {
      this.controllers.delete(run.id);
    }
  }

  private turnReceipt(record: TripRecord, turnStart: TripDocument, turnId: string): StoredReceipt {
    const changes = record.log.filter((e) => e.turnId === turnId).flatMap((e) => e.changes);
    return buildReceipt(turnStart, record.doc, changes, this.liveContext(record.doc)).stored;
  }

  private stageApproval(
    run: Run,
    record: TripRecord,
    ops: TripOp[],
    staged: Extract<ApplyResult, { status: 'needs_approval' }>,
  ): Approval {
    const approval: Approval = {
      id: this.id('approval'),
      tripId: record.doc.id,
      runId: run.id,
      turnId: run.turnId,
      status: 'pending',
      ops,
      opHash: staged.opHash,
      targets: staged.targets,
      reasons: staged.reasons,
      workRemaining: false,
      createdAt: this.now(),
      expiresAt: new Date(Date.now() + 24 * HOUR_MS).toISOString(),
    };
    this.state.approvals[approval.id] = approval;
    return approval;
  }

  private refreshApproval(approval: Approval): Approval {
    if (approval.status !== 'pending') return approval;
    if (Date.parse(approval.expiresAt) <= Date.now()) approval.status = 'expired';
    else if (isApprovalStale(this.trip(approval.tripId).doc, approval.targets))
      approval.status = 'stale';
    return approval;
  }

  private async stopRun(runId: string): Promise<Run> {
    const run = this.owned(this.state.runs[runId]);
    this.controllers.get(runId)?.abort();
    await this.settled.get(runId);
    return this.publicRun(run);
  }

  private events({
    runId,
    afterSeq,
    signal,
  }: {
    runId: string;
    afterSeq: number;
    signal?: AbortSignal;
  }) {
    const run = this.owned(this.state.runs[runId]);
    const changed = () =>
      new Promise<void>((resolve) => {
        const wake = () => {
          this.listeners.delete(wake);
          signal?.removeEventListener('abort', wake);
          resolve();
        };
        this.listeners.add(wake);
        signal?.addEventListener('abort', wake, { once: true });
      });
    let connections = 0;
    return readRunEvents(
      (lastSeq, abort) =>
        mockWire(run.events, lastSeq, {
          changed,
          signal: abort,
          // Drops the first connection midway so reconnecting is exercised.
          dropAfter: run.prompt.includes('[disconnect]') && connections++ === 0 ? 3 : null,
        }),
      { afterSeq, ...(signal && { signal }) },
    );
  }

  // --- travel ------------------------------------------------------------------------------------

  private searchFlights(record: TripRecord, forced?: 'live' | 'down') {
    const { doc } = record;
    const dates = doc.brief.dates.value;
    const { adults, children, infants } = doc.brief.travelers.value;
    const travelers = adults + children + infants;
    const origin = doc.brief.origin.value;
    const destination = doc.brief.destinations.value[0];
    if (origin && destination) {
      const pair = [origin, destination].map((s) => s.toLowerCase());
      const isGround =
        pair[0] === pair[1] || (pair.includes('jakarta') && pair.includes('bandung'));
      if (isGround) return { status: 'not_needed' as const, offers: [] as Offer[], trip: doc };
    }
    if ((forced ?? this.kiwi) === 'down') {
      const offers = Object.values(doc.offers)
        .filter((o) => !o.outdated)
        .slice(0, 5);
      return {
        status: offers.length ? ('cached' as const) : ('unavailable' as const),
        offers,
        trip: doc,
      };
    }
    if (!dates) throw new SnaptripError('VALIDATION', 'Choose dates before searching for flights');
    const offers = [0, 1, 2].map((n) =>
      syntheticOffer({
        offerRef: this.id('offer'),
        amountIdr: (1_725_000 + n * 180_000) * travelers,
        travelers,
        ...dates,
        capturedAt: this.now(),
      }),
    );
    this.mutate(record, [{ type: 'put_offers', offers }], {
      actor: 'system',
      mutationId: this.id('mut'),
      baseVersion: doc.version,
    });
    return { status: 'live' as const, offers, trip: record.doc };
  }

  // --- sign-in -----------------------------------------------------------------------------------

  /** The OAuth callback: starts the session and consumes the bound intent exactly once. */
  completeSignIn(oauthState: string, userId = 'user-1'): { returnTo: string } {
    const pending = this.state.oauth[oauthState];
    if (!pending) throw new SnaptripError('NOT_FOUND', 'This sign-in link has expired');
    this.state.session = {
      userId,
      displayName: 'Demo Traveler',
      avatarUrl: null,
      isOperator: userId === 'operator',
    };
    let { returnTo } = pending;
    if (pending.intentId) {
      const intent = this.claim(pending.intentId);
      if (intent.resultTripId) returnTo = `/trip/${intent.resultTripId}`;
    }
    this.save();
    return { returnTo };
  }

  private intent(intentId: string) {
    const intent = this.state.intents[intentId];
    if (!intent) throw new SnaptripError('NOT_FOUND', 'This request is no longer available');
    if (intent.status === 'created' && Date.parse(intent.expiresAt) <= Date.now())
      intent.status = 'expired';
    return intent;
  }

  private claim(intentId: string) {
    const intent = this.intent(intentId);
    if (intent.status === 'expired') throw new SnaptripError('GONE', 'This request has expired');
    if (intent.status === 'claimed_and_consumed') {
      if (intent.resultTripId) this.trip(intent.resultTripId);
      return intent;
    }
    const { action } = intent;
    if (action.kind === 'plan_prompt') {
      const trip = this.newTrip(this.id('mut'));
      intent.resultTripId = trip.doc.id;
      this.startRun(trip.doc.id, action.prompt);
    } else if (action.kind === 'remix') {
      intent.resultTripId = this.remix(action.slug, action.setup).trip.id;
    } else this.setSaved(action.slug, true);
    intent.status = 'claimed_and_consumed';
    return intent;
  }

  private newTrip(mutationId: string): TripRecord {
    return this.addTrip(
      createTrip({ id: this.id('trip'), mutationId, newId: () => this.id('day') }),
    );
  }

  // --- stories -----------------------------------------------------------------------------------

  private story(slug: string) {
    const entry = this.state.stories[slug];
    if (!entry) throw new SnaptripError('NOT_FOUND', 'Story not found');
    if (entry.gone) throw new SnaptripError('GONE', 'This story is no longer public');
    return entry;
  }

  private setSaved(slug: string, saved: boolean): void {
    if (saved) this.story(slug);
    const mine = (this.state.saves[this.userId] ??= []).filter((s) => s !== slug);
    this.state.saves[this.userId] = saved ? [...mine, slug] : mine;
  }

  private withdraw(slug: string): void {
    this.state.stories[slug]!.gone = true;
    this.state.communityFeed = this.state.communityFeed.filter((e) => e.slug !== slug);
  }

  private feed(): FeedEntry[] {
    const saved = new Set(this.state.session ? this.state.saves[this.state.session.userId] : []);
    return [...this.state.communityFeed, ...FEED].map((e) => ({ ...e, saved: saved.has(e.slug) }));
  }

  private remix(slug: string, setup: Parameters<typeof forkStory>[1]) {
    const { story } = this.story(slug);
    const doc = forkStory(story, setup, {
      tripId: this.id('trip'),
      mutationId: this.id('mut'),
      newId: () => this.id('item'),
      now: this.now(),
    });
    const originals = Object.fromEntries(Object.values(doc.items).map((i) => [i.id, i.label]));
    const record = this.addTrip(doc, { originals, checked: [] });
    const run = this.startRun(doc.id, `[remix] ${setup.note}`.trim(), true);
    return { trip: record.doc, run };
  }

  private snapshot(
    input: {
      tripId: string;
      title: string;
      tripState: 'planned' | 'traveled';
      includeCosts: boolean;
      includeDates: boolean;
    },
    slug: string,
  ) {
    return buildStorySnapshot(this.trip(input.tripId).doc, {
      ...input,
      slug,
      publishedAt: this.now(),
    });
  }

  private proof(proofId: string): Proof {
    return this.owned(this.state.proofs[proofId]);
  }

  // --- endpoints ---------------------------------------------------------------------------------

  private readonly handlers: EndpointHandlers = {
    session: {
      get: () => this.state.session,
      signIn: ({ returnTo, intentId }) => {
        const oauthState = this.id('state');
        if (intentId) this.intent(intentId).oauthState = oauthState;
        this.state.oauth[oauthState] = { returnTo, intentId };
        return { redirectUrl: `/?mock_oauth_state=${oauthState}` };
      },
      signOut: () => {
        this.state.session = null;
        return {};
      },
    },
    intents: {
      create: ({ action }) => {
        if (action.kind !== 'plan_prompt') this.story(action.slug);
        const intentId = this.id('intent');
        const intent = {
          intentId,
          action,
          status: 'created' as const,
          resultTripId: null,
          expiresAt: new Date(Date.now() + 24 * HOUR_MS).toISOString(),
        };
        this.state.intents[intentId] = { ...intent, oauthState: null };
        return intent;
      },
      get: ({ intentId }) => publicIntent(this.intent(intentId)),
      claim: ({ intentId }) => publicIntent(this.claim(intentId)),
    },
    trips: {
      list: () =>
        Object.values(this.state.trips)
          .filter((t) => t.ownerId === this.userId)
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
          .map(({ doc, updatedAt, publishedSlug }) => {
            const has = <T extends { tripId: string }>(
              all: Record<string, T>,
              test: (t: T) => boolean,
            ) => Object.values(all).some((e) => e.tripId === doc.id && test(e));
            const attention = has(
              this.state.approvals,
              (a) => this.refreshApproval(a).status === 'pending',
            )
              ? ('needs_approval' as const)
              : has(this.state.proofs, (p) => p.status === 'pending_confirmation')
                ? ('proof_to_review' as const)
                : this.activeRun(doc.id)
                  ? ('building' as const)
                  : publishedSlug
                    ? ('published' as const)
                    : null;
            return {
              id: doc.id,
              title: doc.brief.title.value,
              destinations: doc.brief.destinations.value,
              startDate: doc.brief.dates.value?.startDate ?? null,
              endDate: doc.brief.dates.value?.endDate ?? null,
              projectedIdr: computeLedger(doc).projectedIdr,
              attention,
              updatedAt,
            };
          }),
      get: ({ tripId }) => this.trip(tripId).doc,
      create: ({ clientMutationId }) => {
        const existing = Object.values(this.state.trips).find(
          (t) =>
            t.ownerId === this.userId && t.doc.brief.title.stamp.mutationId === clientMutationId,
        );
        return (existing ?? this.newTrip(clientMutationId)).doc;
      },
      delete: async ({ tripId }) => {
        const { publishedSlug } = this.trip(tripId);
        const active = this.activeRun(tripId);
        if (active) await this.stopRun(active.id);
        if (publishedSlug) this.withdraw(publishedSlug);
        for (const all of [
          this.state.runs,
          this.state.approvals,
          this.state.proofs,
          this.state.checks,
        ]) {
          for (const [id, entity] of Object.entries(all))
            if (entity.tripId === tripId) delete all[id];
        }
        delete this.state.trips[tripId];
        return {};
      },
      applyOps: ({ tripId, clientMutationId, baseVersion, ops }) => {
        if (ops.some((op) => op.type === 'upsert_booking' && op.fromProof)) {
          throw new SnaptripError('VALIDATION', 'Confirm a proof from its review');
        }
        return this.userMutation(this.trip(tripId), ops as TripOp[], clientMutationId, baseVersion);
      },
      undoTurn: ({ tripId, turnId, clientMutationId }) =>
        this.undo(tripId, { kind: 'turn', turnId }, clientMutationId),
      undoMutation: ({ tripId, mutationId, clientMutationId }) =>
        this.undo(tripId, { kind: 'mutation', mutationId }, clientMutationId),
      getLiveContext: ({ tripId }) => this.liveContext(this.trip(tripId).doc),
    },
    runs: {
      active: ({ tripId }) => {
        this.trip(tripId);
        const run = this.activeRun(tripId);
        return run ? this.publicRun(run) : null;
      },
      start: ({ tripId, prompt }) => this.startRun(tripId, prompt),
      stop: ({ runId }) => this.stopRun(runId),
      stopAndSend: async ({ runId, prompt }) => {
        const { tripId } = await this.stopRun(runId);
        return this.startRun(tripId, prompt);
      },
      resume: ({ runId }) => {
        const run = this.owned(this.state.runs[runId]);
        if (run.status !== 'interrupted') {
          throw new SnaptripError('CONFLICT', 'Only an interrupted run can be resumed');
        }
        return this.startRun(run.tripId, run.prompt.replace('[slow]', ''));
      },
    },
    approvals: {
      list: ({ tripId }) => {
        this.trip(tripId);
        return Object.values(this.state.approvals)
          .filter((a) => a.tripId === tripId)
          .map((a) => this.refreshApproval(a));
      },
      approve: ({ approvalId }) => {
        const approval = this.refreshApproval(this.owned(this.state.approvals[approvalId]));
        const record = this.trip(approval.tripId);
        if (approval.status === 'pending') {
          const { result } = this.mutate(record, approval.ops, {
            actor: 'agent',
            turnId: approval.turnId,
            mutationId: approval.id,
            baseVersion: record.doc.version,
            approved: true,
          });
          approval.status = result.status === 'applied' ? 'approved' : 'stale';
        }
        return { approval, trip: record.doc };
      },
      reject: ({ approvalId }) => {
        const approval = this.refreshApproval(this.owned(this.state.approvals[approvalId]));
        if (approval.status === 'pending') approval.status = 'rejected';
        return { approval, trip: this.trip(approval.tripId).doc };
      },
      adapt: ({ approvalId }) => {
        const approval = this.refreshApproval(this.owned(this.state.approvals[approvalId]));
        const run = this.startRun(
          approval.tripId,
          '[adapt] Keep protected items and adapt around them',
        );
        if (approval.status === 'pending') approval.status = 'rejected';
        return run;
      },
    },
    travel: {
      searchFlights: ({ tripId }) => this.searchFlights(this.trip(tripId)),
      lookupPlaces: ({ tripId, query }) => {
        this.trip(tripId);
        return [1, 2].map((n) => ({
          placeId: `mock-place-${query.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${n}`,
          displayName: `Synthetic result ${n} for ${query}`,
          address: null,
          location: { lat: -8.5 - n * 0.01, lng: 115.2 },
          attribution: 'Google Maps',
        }));
      },
    },
    handoff: {
      links: ({ tripId, itemId }) => {
        if (!this.trip(tripId).doc.items[itemId])
          throw new SnaptripError('NOT_FOUND', 'Item not found');
        return [
          { ota: 'traveloka' as const, url: 'https://www.traveloka.com/en-id', prefilled: false },
          { ota: 'tiket' as const, url: 'https://www.tiket.com', prefilled: false },
          { ota: 'booking' as const, url: 'https://www.booking.com', prefilled: false },
        ];
      },
      opened: ({ tripId, itemId, ota }) => {
        if (!this.trip(tripId).doc.items[itemId])
          throw new SnaptripError('NOT_FOUND', 'Item not found');
        // Several sites opened for one item share a single return check.
        const open = Object.values(this.state.checks).find(
          (c) => c.tripId === tripId && c.itemId === itemId && c.status === 'open',
        );
        if (open) {
          if (!open.openedOtas.includes(ota)) open.openedOtas.push(ota);
          return open;
        }
        const check = {
          id: this.id('check'),
          tripId,
          itemId,
          openedOtas: [ota],
          status: 'open' as const,
        };
        this.state.checks[check.id] = check;
        return check;
      },
      pending: ({ tripId }) => {
        this.trip(tripId);
        return Object.values(this.state.checks).filter(
          (c) => c.tripId === tripId && c.status === 'open',
        );
      },
      close: ({ checkId, outcome }) => {
        const check = this.owned(this.state.checks[checkId]);
        check.status = outcome;
        return check;
      },
    },
    proofs: {
      upload: ({ tripId, fileName, bytes }) => {
        const { doc } = this.trip(tripId);
        const { failure, extraction } = extractProof(fileName, bytes, doc);
        const proof: Proof = {
          id: this.id('proof'),
          tripId,
          fileName,
          status: failure ? 'failed' : 'pending_confirmation',
          failure,
          extraction,
          matches: extraction?.bookings.map((b) => matchProofItems(doc, b)) ?? [],
        };
        this.state.proofs[proof.id] = proof;
        return proof;
      },
      list: ({ tripId }) => {
        this.trip(tripId);
        return Object.values(this.state.proofs).filter((p) => p.tripId === tripId);
      },
      confirm: ({
        proofId,
        bookingIndex,
        paymentStatus,
        itemIds,
        amountIdr,
        clientMutationId,
        baseVersion,
      }) => {
        const proof = this.proof(proofId);
        const record = this.trip(proof.tripId);
        if (record.doc.recentMutationIds.includes(clientMutationId)) {
          return { status: 'duplicate', trip: record.doc };
        }
        const booking = proof.extraction?.bookings[bookingIndex];
        if (proof.status !== 'pending_confirmation' || !booking) {
          throw new SnaptripError('CONFLICT', 'This booking file is not waiting for review');
        }
        const ops = proofConfirmOps(record.doc, booking, {
          paymentStatus,
          itemIds,
          amountIdr,
          documentId: proof.id,
          newId: () => this.id('item'),
        });
        const result = this.userMutation(record, ops, clientMutationId, baseVersion);
        const isLast = bookingIndex === proof.extraction!.bookings.length - 1;
        if (result.status === 'applied' && isLast) proof.status = 'confirmed';
        return result;
      },
      discard: ({ proofId }) => {
        const proof = this.proof(proofId);
        if (proof.status === 'confirmed') {
          throw new SnaptripError('CONFLICT', 'This booking file was already confirmed');
        }
        proof.status = 'discarded';
        return proof;
      },
    },
    feed: {
      list: ({ filters, cursor }) => {
        const matches = this.feed()
          .filter((e) => matchesFilters(e, filters))
          .sort(feedOrder(filters.sort ?? 'featured'));
        // Keyset cursor: continue after the last id, wherever new entries were added.
        const start = cursor ? matches.findIndex((e) => e.id === cursor) + 1 : 0;
        if (cursor && start === 0) throw new SnaptripError('STALE', 'Reload the feed to continue');
        const entries = matches.slice(start, start + PAGE_SIZE);
        const more = start + PAGE_SIZE < matches.length;
        return { entries, nextCursor: more ? entries.at(-1)!.id : null };
      },
      saved: () =>
        (this.state.saves[this.userId] ?? []).map((slug) => ({
          slug,
          entry: this.feed().find((e) => e.slug === slug && e.kind === 'trip') ?? null,
        })),
      save: ({ slug }) => {
        this.setSaved(slug, true);
        return {};
      },
      unsave: ({ slug }) => {
        this.setSaved(slug, false);
        return {};
      },
    },
    stories: {
      get: ({ slug }) => {
        const { story, ownerId } = this.story(slug);
        return { story, isOwner: ownerId !== null && ownerId === this.state.session?.userId };
      },
      preview: (input) => {
        const { doc } = this.trip(input.tripId);
        const bookings = Object.values(doc.bookings);
        return {
          story: this.snapshot(input, 'preview'),
          leftOut: {
            proofs: bookings.filter((b) => b.documentId).length,
            bookingCodes: bookings.filter((b) => b.confirmationMasked).length,
            privateNotes: Object.values(doc.items).filter((i) => i.notes || i.type === 'note')
              .length,
            photosWithMetadata: 0,
          },
        };
      },
      publish: (input) => {
        const record = this.trip(input.tripId);
        if (record.publishedSlug) return { status: 'published_public', slug: record.publishedSlug };
        const words = input.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const slug = `${words.slice(0, 80) || 'trip'}-${++this.state.counter}`;
        const story = this.snapshot(input, slug);
        this.state.stories[slug] = { story, ownerId: this.userId, gone: false };
        const { title, destinations, durationDays, tags, provenance, tripState, publishedAt } =
          story;
        this.state.communityFeed.unshift({
          id: `${slug}.trip`,
          kind: 'trip',
          slug,
          title,
          destinations,
          durationDays,
          tags,
          provenance,
          tripState,
          publishedAt,
          perPersonIdr: story.costSummary?.perPersonIdr ?? null,
          cover: null,
          remixCount: 0,
          saved: false,
        });
        record.publishedSlug = slug;
        return { status: 'published_public', slug };
      },
      unpublish: ({ slug }) => {
        if (this.story(slug).ownerId !== this.userId)
          throw new SnaptripError('NOT_FOUND', 'Story not found');
        this.withdraw(slug);
        for (const t of Object.values(this.state.trips))
          if (t.publishedSlug === slug) t.publishedSlug = null;
        return {};
      },
      report: ({ slug }) => {
        this.story(slug);
        return {};
      },
      hide: ({ slug }) => {
        this.story(slug);
        this.withdraw(slug);
        return {};
      },
    },
    remix: {
      start: ({ slug, setup }) => this.remix(slug, setup),
      diff: ({ tripId }) => {
        const { doc, remix } = this.trip(tripId);
        if (!remix) throw new SnaptripError('NOT_FOUND', 'This trip is not a remix');
        return {
          entries: Object.entries(remix.originals).map(([itemId, original]) => {
            const item = doc.items[itemId];
            const adapted = item !== undefined && item.label !== original;
            const checked = remix.checked.includes(itemId);
            const running = this.activeRun(tripId) !== undefined;
            return {
              itemId,
              label: item?.label ?? original,
              originalLabel: adapted || !item ? original : null,
              state:
                !item || (!checked && !adapted)
                  ? ('needs_attention' as const)
                  : adapted
                    ? ('adapted' as const)
                    : ('kept' as const),
              progress: adapted
                ? ('adapted' as const)
                : checked
                  ? ('checked' as const)
                  : running
                    ? ('carried_over' as const)
                    : ('not_checked' as const),
              reason: item ? null : 'This stop was removed',
            };
          }),
        };
      },
      restore: ({ tripId, itemId, clientMutationId }) => {
        const record = this.trip(tripId);
        const original = record.remix?.originals[itemId];
        if (!original) throw new SnaptripError('NOT_FOUND', 'There is no original stop to restore');
        const op: TripOp = record.doc.items[itemId]
          ? { type: 'update_item', itemId, patch: { label: original } }
          : { type: 'add_item', itemId, dayId: null, item: { type: 'activity', label: original } };
        return this.userMutation(record, [op], clientMutationId, record.doc.version);
      },
    },
  };
}

function publicIntent({ oauthState: _state, ...intent }: MockState['intents'][string]) {
  return intent;
}

type Filters = Parameters<EndpointHandlers['feed']['list']>[0]['filters'];

function matchesFilters(e: FeedEntry, f: Filters): boolean {
  const days = e.durationDays;
  const cost = e.perPersonIdr;
  const duration = {
    '1-2': days <= 2,
    '3-4': days === 3 || days === 4,
    '5-7': days >= 5 && days <= 7,
    '8+': days >= 8,
  };
  const budget = {
    lt3: cost !== null && cost < 3e6,
    '3-7': cost !== null && cost >= 3e6 && cost < 7e6,
    '7-15': cost !== null && cost >= 7e6 && cost <= 15e6,
    gt15: cost !== null && cost > 15e6,
  };
  return (
    (!f.destination ||
      e.destinations.some((d) => d.toLowerCase().includes(f.destination!.toLowerCase()))) &&
    (!f.duration || duration[f.duration]) &&
    (!f.budget || budget[f.budget]) &&
    (!f.tag || e.tags.includes(f.tag))
  );
}

function feedOrder(sort: NonNullable<Filters['sort']>) {
  return (a: FeedEntry, b: FeedEntry): number => {
    const primary = {
      featured: 0,
      recent: a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0,
      budget: (a.perPersonIdr ?? Infinity) - (b.perPersonIdr ?? Infinity) || 0,
      remixed: b.remixCount - a.remixCount,
    }[sort];
    return primary || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  };
}

import {
  applyOps,
  buildReceipt,
  buildStorySnapshot,
  computeLedger,
  countTravelers,
  createTrip,
  forkStory,
  isApprovalStale,
  itemsInDay,
  matchProofItems,
  proofConfirmOps,
  SnaptripError,
  tripFromSetup,
  undo,
  type ApplyContext,
  type ApplyResult,
  type Approval,
  type ChangeReceipt,
  type DraftPhoto,
  type EphemeralLiveContext,
  type FeedEntry,
  type MutationResult,
  type Offer,
  type Proof,
  type Publication,
  type Run,
  type RunEvent,
  type RunScope,
  type SnaptripDataProvider,
  type StoredReceipt,
  type StoryPhoto,
  type TripDocument,
  type TripOp,
  type TripSetup,
  type UndoScope,
} from '@snaptrip/shared';
import { bindEndpoints, type EndpointHandlers } from '../bind.js';
import { readRunEvents } from '../run-events.js';
import { FEED, MOCK_SENTINEL, STORIES, storyOutline } from './blueprints.js';
import {
  detectPhotoMimeType,
  hasExifMetadata,
  MAX_PHOTOS_PER_TRIP,
  validatePhotoUpload,
} from './photos.js';
import { lookupMockPlaces } from './places.js';
import {
  base64ToBytes,
  bytesToBase64,
  contentHash,
  detectProofMimeType,
  extractProof,
} from './proofs.js';
import { buildLiveContext, routeSingleLeg } from './routing.js';
import { getScenario, pickScenarioKey, type ScenarioApi } from './scenarios.js';
import { plainWords } from './requests.js';
import { seedDemoAccount } from './seed.js';
import {
  defaultPublication,
  emptyState,
  memoryFlags,
  memoryStorage,
  type MockBackendOptions,
  type MockFlagsStore,
  type MockState,
  type MockStorage,
  type PublishRequest,
  type ScenarioKey,
  type StoredPhoto,
  type StoredProof,
  type StoredRun,
  type TripRecord,
} from './state.js';
import { mockWire } from './stream.js';
import { buildFlightOffers, compareMockStays, isGroundOnlyPair } from './travel.js';

const HEARTBEAT_MS = 8_000;
const HOUR_MS = 3_600_000;
const PAGE_SIZE = 12;
const MAX_STORED_PROOF_BYTES = 400 * 1024;
const PUBLISH_CHECK_MS = 1_200;
const SLOW_CHECK_MS = 8_000;
const TERMINAL: Run['status'][] = ['completed', 'stopped', 'interrupted', 'failed'];

const SCENARIO_TAG_RE =
  /\[(slow|concurrent|approval|throttled|kiwi-down|ask|research|remix|adapt|disconnect)\]/gi;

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
  private readonly flags: MockFlagsStore;
  private readonly controllers = new Map<string, AbortController>();
  private readonly settled = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();
  private readonly checkingDays = new Map<string, string[]>();
  private readonly proofBytes = new Map<
    string,
    { mimeType: string; bytes: Uint8Array<ArrayBuffer> }
  >();
  /** Test and demo switch for the flight provider. */
  kiwi: 'live' | 'down' = 'live';

  constructor(
    private readonly storage: MockStorage = memoryStorage(),
    private readonly options: MockBackendOptions = {},
  ) {
    this.flags = options.flags ?? memoryFlags();
    const saved = storage.read();
    const base = emptyState();
    const loaded = saved ? (JSON.parse(saved) as Partial<MockState>) : {};
    this.state = {
      ...base,
      ...loaded,
      proofFiles: loaded.proofFiles ?? {},
      photos: loaded.photos ?? {},
      media: loaded.media ?? {},
      seededUsers: loaded.seededUsers ?? [],
    };
    for (const record of Object.values(this.state.trips)) {
      record.publication ??= defaultPublication();
      if (record.remix) record.remix.reasons ??= {};
    }
    for (const proof of Object.values(this.state.proofs)) {
      proof.duplicateOf ??= null;
      proof.contentHash ??= '';
    }
    for (const story of STORIES) {
      this.state.stories[story.slug] ??= { story, ownerId: null, gone: false };
    }
    // Runs do not survive a restart; the traveler can resume them.
    for (const run of Object.values(this.state.runs)) {
      if (!TERMINAL.includes(run.status)) {
        this.finishRun(run.id, 'interrupted', 'Koper was interrupted');
      }
    }
    this.save();
  }

  /** Resolves mock public story photo URLs to in-memory/stored data URLs. */
  resolveMedia(url: string): string | undefined {
    return this.state.media[url];
  }

  createProvider(): SnaptripDataProvider {
    return bindEndpoints(
      async (name, endpoint, raw) => {
        await this.applyLatency();
        const flags = this.flags.read();
        if (flags.expireSession && endpoint.access !== 'public') {
          this.state.session = null;
          this.flags.write({ ...flags, expireSession: false });
          this.save();
          throw new SnaptripError('UNAUTHORIZED', 'Your session expired. Sign in again.');
        }
        if (name === 'trips.applyOps' && (flags.failSave ?? 0) > 0) {
          this.flags.write({ ...flags, failSave: flags.failSave! - 1 });
          throw new SnaptripError('UPSTREAM_DEGRADED', 'Could not save changes. Try again.');
        }
        if (name === 'feed.list' && (flags.failFeed ?? 0) > 0) {
          this.flags.write({ ...flags, failFeed: flags.failFeed! - 1 });
          throw new SnaptripError('UPSTREAM_DEGRADED', 'Could not load the Explore feed.');
        }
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
    try {
      this.storage.write(JSON.stringify(this.state));
    } catch {
      // Ignore browser storage quota errors when many photos are uploaded.
    }
  }

  private async applyLatency(): Promise<void> {
    const flags = this.flags.read();
    const configured = flags.latencyMs ?? this.options.latencyMs ?? 0;
    if (configured <= 0) {
      await Promise.resolve();
      return;
    }
    const ms =
      flags.latencyMs !== undefined
        ? Math.max(0, flags.latencyMs)
        : Math.min(500, Math.max(150, configured + Math.floor(Math.random() * 250)));
    await new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  private get userId(): string {
    if (!this.state.session) throw new SnaptripError('UNAUTHORIZED', 'Sign in to continue');
    return this.state.session.userId;
  }

  /** Someone else's trip looks exactly like a missing one. */
  private trip(tripId: string): TripRecord {
    const record = this.state.trips[tripId];
    if (!record || record.ownerId !== this.userId) {
      throw new SnaptripError('NOT_FOUND', 'Trip not found');
    }
    return record;
  }

  private owned<T extends { tripId: string }>(entity: T | undefined): T {
    if (!entity) throw new SnaptripError('NOT_FOUND', 'Not found');
    this.trip(entity.tripId);
    return entity;
  }

  private publicRun(run: StoredRun): Run {
    const { events: _events, scenario: _s, disconnect: _d, declined: _o, ...rest } = run;
    return rest;
  }

  private publicProof(proof: StoredProof): Proof {
    const { contentHash: _hash, ...rest } = proof;
    return rest;
  }

  private publicPhoto(photo: StoredPhoto): DraftPhoto {
    const { dataUrl: _dataUrl, ...rest } = photo;
    return rest;
  }

  private publicPublication(pub: TripRecord['publication']): Publication {
    const { dueAt: _due, pendingInput: _pending, ...rest } = pub;
    return rest;
  }

  private activeRun(tripId: string) {
    return Object.values(this.state.runs).find(
      (r) => r.tripId === tripId && !TERMINAL.includes(r.status),
    );
  }

  /** Removed in this visit, so a removal can be undone. */
  private readonly removedPhotos = new Map<string, StoredPhoto>();

  private tripPhotos(tripId: string): StoredPhoto[] {
    return Object.values(this.state.photos).filter((p) => p.tripId === tripId);
  }

  private addTrip(doc: TripDocument, remix: TripRecord['remix'] = null): TripRecord {
    const record: TripRecord = {
      ownerId: this.userId,
      doc,
      log: [],
      updatedAt: this.now(),
      publishedSlug: null,
      publication: defaultPublication(),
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
    return buildLiveContext(doc, this.now(), this.checkingDays.get(doc.id) ?? []);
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
    Object.assign(this.state.runs[runId]!, { status, endedAt: this.now() });
    this.emit(runId, 'run.finished', { status, receipt, message, suggestions });
  }

  private startRun(
    tripId: string,
    rawPrompt: string,
    opts: {
      scenario?: ScenarioKey;
      scope?: RunScope | null;
      initialRemix?: boolean;
      declined?: TripOp[];
    } = {},
  ): Run {
    const record = this.trip(tripId);
    if (this.activeRun(tripId)) {
      throw new SnaptripError('CONFLICT', 'Koper is already working on this trip');
    }
    const scenario = opts.scenario ?? pickScenarioKey(rawPrompt, record.doc);
    const disconnect = rawPrompt.includes('[disconnect]');
    const cleaned = rawPrompt.replace(SCENARIO_TAG_RE, '').replace(/\s+/g, ' ').trim();
    const prompt = cleaned || rawPrompt.trim();
    const run: StoredRun = {
      id: this.id('run'),
      tripId,
      turnId: this.id('turn'),
      status: 'running',
      prompt,
      lastSeq: 0,
      createdAt: this.now(),
      endedAt: null,
      events: [],
      scenario,
      scope: opts.scope ?? null,
      ...(disconnect && { disconnect: true }),
      ...(opts.declined && { declined: opts.declined }),
    };
    this.state.runs[run.id] = run;
    const controller = new AbortController();
    this.controllers.set(run.id, controller);
    const work = this.execute(run, record, controller.signal, opts.initialRemix ?? false);
    this.settled.set(run.id, work);
    return this.publicRun(run);
  }

  private async execute(
    run: StoredRun,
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
    const defaultSleep = (ms: number) =>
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

    const wait: ScenarioApi['wait'] = async (ms) => {
      if (this.options.delay) {
        if (signal.aborted) throw new StopSignal();
        await this.options.delay(ms, signal);
        if (signal.aborted) throw new StopSignal();
        return;
      }
      const until = Date.now() + ms;
      while (Date.now() < until) {
        const untilBeat = lastEventAt + HEARTBEAT_MS - Date.now();
        await defaultSleep(Math.max(0, Math.min(until - Date.now(), untilBeat)));
        if (Date.now() - lastEventAt >= HEARTBEAT_MS) emit('heartbeat', { at: this.now() });
      }
    };

    const api: ScenarioApi = {
      prompt: plainWords(run.prompt),
      scope: run.scope,
      emit,
      wait,
      read: () => {
        baseVersion = record.doc.version;
        return record.doc;
      },
      live: () => this.liveContext(record.doc),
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
      markChecked: (itemId, reason) => {
        if (!record.remix) return;
        if (!record.remix.checked.includes(itemId)) record.remix.checked.push(itemId);
        if (reason) record.remix.reasons[itemId] = reason;
      },
      setCheckingDays: (dayIds) => {
        if (dayIds.length) this.checkingDays.set(record.doc.id, [...dayIds]);
        else this.checkingDays.delete(record.doc.id);
      },
      remixOriginalIds: () => Object.keys(record.remix?.originals ?? {}),
      declined: () => run.declined ?? [],
      lastQuestion: () => {
        const before = Object.values(this.state.runs)
          .filter((r) => r.tripId === run.tripId && r.id !== run.id)
          .at(-1);
        const asked = before?.events.findLast((e) => e.type === 'ask_user');
        return asked?.type === 'ask_user'
          ? { question: asked.data.question, prompt: plainWords(before!.prompt) }
          : null;
      },
      unfinished: () => {
        const before = Object.values(this.state.runs)
          .filter((r) => r.tripId === run.tripId && r.id !== run.id)
          .at(-1);
        return before?.scenario === 'cold_start' && before.status === 'stopped';
      },
      remixCosts: () => record.remix?.source.costs?.byCategory ?? null,
    };

    try {
      const { message, suggestions } = await getScenario(run.scenario)(api);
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
        this.finishRun(
          run.id,
          'stopped',
          receipt.changes.some((c) => c.entity === 'item')
            ? 'Stopped. Everything already added is saved.'
            : receipt.changes.length
              ? 'Stopped. No stop was added yet.'
              : 'Stopped. Nothing changed.',
          receipt,
        );
        return;
      }
      const known = error instanceof SnaptripError;
      Object.assign(run, { status: 'failed', endedAt: this.now() });
      this.emit(run.id, 'run.error', {
        error: {
          code: known ? error.code : 'UPSTREAM_DEGRADED',
          message: known ? error.message : 'Koper stopped unexpectedly',
        },
        // The same words would only be refused again.
        retryable: !known || error.code !== 'VALIDATION',
      });
      if (!known) throw error;
    } finally {
      this.checkingDays.delete(record.doc.id);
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
    // Two open proposals about the same thing would leave it unclear which one a “yes” answers.
    const about = (a: Approval) => new Set(a.targets.map((t) => `${t.entity}:${t.id}:${t.group}`));
    const mine = about(approval);
    for (const older of Object.values(this.state.approvals)) {
      if (older.tripId !== approval.tripId || older.status !== 'pending') continue;
      if ([...about(older)].some((t) => mine.has(t))) older.status = 'stale';
    }
    this.state.approvals[approval.id] = approval;
    return approval;
  }

  private refreshApproval(approval: Approval): Approval {
    if (approval.status !== 'pending') return approval;
    if (Date.parse(approval.expiresAt) <= Date.now()) approval.status = 'expired';
    else if (isApprovalStale(this.trip(approval.tripId).doc, approval.targets)) {
      approval.status = 'stale';
    }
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
          dropAfter: run.disconnect && connections++ === 0 ? 3 : null,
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
    const destination = doc.brief.destinations.value[0] ?? null;
    if (isGroundOnlyPair(origin, destination)) {
      return { status: 'not_needed' as const, offers: [] as Offer[], trip: doc };
    }
    const mode = forced ?? this.flags.read().kiwi ?? this.kiwi;
    if (mode === 'down') {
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
    const offers = buildFlightOffers({
      origin,
      destination,
      startDate: dates.startDate,
      endDate: dates.endDate,
      travelers,
      capturedAt: this.now(),
      newOfferRef: () => this.id('offer'),
    });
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
      displayName: userId === 'operator' ? 'Operator' : 'Demo Traveler',
      avatarUrl: null,
      isOperator: userId === 'operator',
    };
    if ((this.options.seedDemoTrips ?? true) && userId === 'user-1') {
      seedDemoAccount(this.state, userId, { id: this.id, now: this.now });
    }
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
    if (intent.status === 'created' && Date.parse(intent.expiresAt) <= Date.now()) {
      intent.status = 'expired';
    }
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
      const trip = this.newTrip(this.id('mut'), action.setup);
      intent.resultTripId = trip.doc.id;
      this.startRun(trip.doc.id, action.prompt);
    } else if (action.kind === 'remix') {
      intent.resultTripId = this.remix(action.slug, action.setup).trip.id;
    } else {
      this.setSaved(action.slug, true);
    }
    intent.status = 'claimed_and_consumed';
    return intent;
  }

  private newTrip(mutationId: string, setup: TripSetup | null): TripRecord {
    const ids = { id: this.id('trip'), mutationId, newId: () => this.id('day') };
    return this.addTrip(setup ? tripFromSetup(setup, ids) : createTrip(ids));
  }

  // --- stories & publication ---------------------------------------------------------------------

  private story(slug: string) {
    const entry = this.state.stories[slug];
    if (!entry) throw new SnaptripError('NOT_FOUND', 'Story not found');
    if (entry.gone) throw new SnaptripError('GONE', 'This trip is no longer public');
    return entry;
  }

  private setSaved(slug: string, saved: boolean): void {
    if (saved) this.story(slug);
    const mine = (this.state.saves[this.userId] ??= []).filter((s) => s !== slug);
    this.state.saves[this.userId] = saved ? [...mine, slug] : mine;
  }

  private withdraw(slug: string): void {
    const entry = this.state.stories[slug];
    if (entry) entry.gone = true;
    this.state.communityFeed = this.state.communityFeed.filter((e) => e.slug !== slug);
    const prefix = `/uploads/stories/${slug}/`;
    for (const url of Object.keys(this.state.media)) {
      if (url.startsWith(prefix)) delete this.state.media[url];
    }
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
    const record = this.addTrip(doc, {
      originals,
      checked: [],
      reasons: {},
      source: { slug, title: story.title, costs: story.costSummary },
    });
    const prompt = setup.note.trim() || `Adapt "${story.title}" for my dates and budget`;
    const run = this.startRun(doc.id, prompt, { scenario: 'remix', initialRemix: true });
    return { trip: record.doc, run };
  }

  private buildPublicPhotos(
    tripId: string,
    slug: string,
    persistMedia: boolean,
  ): { itemId: string | null; isCover: boolean; photo: StoryPhoto }[] {
    return this.tripPhotos(tripId).map((p) => {
      const url = `/uploads/stories/${slug}/${p.id}.webp`;
      if (persistMedia && p.dataUrl) this.state.media[url] = p.dataUrl;
      return {
        itemId: p.itemId,
        isCover: p.isCover,
        photo: {
          url,
          caption: p.caption,
          credit: null,
          aiIllustration: false,
        },
      };
    });
  }

  private snapshot(record: TripRecord, input: PublishRequest, slug: string, persistMedia: boolean) {
    const photos = this.buildPublicPhotos(record.doc.id, slug, persistMedia);
    const { legs } = this.liveContext(record.doc);
    return buildStorySnapshot(record.doc, {
      ...input,
      suggestedMode: (legId) => legs[legId]?.mode ?? null,
      slug,
      publishedAt: this.now(),
      photos,
    });
  }

  private advancePublication(record: TripRecord): TripRecord['publication'] {
    const pub = record.publication;
    if (pub.state !== 'checking' || pub.dueAt === null || Date.now() < pub.dueAt) return pub;
    const pending = pub.pendingInput;
    if (!pending) return pub;

    const photos = this.tripPhotos(record.doc.id);
    const rejectedPhoto = photos.find((p) => p.caption.includes('[reject]'));
    if (rejectedPhoto || pending.title.includes('[reject]')) {
      record.publication = {
        state: 'rejected',
        slug: null,
        reason: rejectedPhoto
          ? 'A photo caption did not pass the community safety check.'
          : 'This story title did not pass the community safety check.',
        photoId: rejectedPhoto?.id ?? null,
        dueAt: null,
        pendingInput: null,
      };
      return record.publication;
    }

    const words = pending.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const slug = `${words.slice(0, 80) || 'trip'}-${++this.state.counter}`;
    const story = this.snapshot(record, pending, slug, true);
    this.state.stories[slug] = { story, ownerId: record.ownerId, gone: false };
    const { title, destinations, durationDays, tags, provenance, tripState, publishedAt } = story;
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
      costBasis: story.costSummary?.basis ?? null,
      cover: story.cover,
      remixCount: 0,
      saved: false,
      outline: storyOutline(story),
      dayNumber: null,
    });
    record.publishedSlug = slug;
    record.publication = {
      state: 'published_public',
      slug,
      reason: null,
      photoId: null,
      dueAt: null,
      pendingInput: null,
    };
    return record.publication;
  }

  private proof(proofId: string): StoredProof {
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
          .map((record) => {
            this.advancePublication(record);
            const { doc, updatedAt, publishedSlug } = record;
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
            const stopsPerDay = doc.days.map(
              (d) => itemsInDay(doc, d.id).filter((i) => i.type !== 'note').length,
            );
            const proofCount = Object.values(this.state.proofs).filter(
              (p) => p.tripId === doc.id && p.status !== 'discarded',
            ).length;
            return {
              id: doc.id,
              title: doc.brief.title.value,
              destinations: doc.brief.destinations.value,
              startDate: doc.brief.dates.value?.startDate ?? null,
              endDate: doc.brief.dates.value?.endDate ?? null,
              projectedIdr: computeLedger(doc).projectedIdr,
              travelers: Math.max(1, countTravelers(doc)),
              opening: (
                doc.days
                  .map((d) => itemsInDay(doc, d.id).filter((i) => i.type !== 'note'))
                  .find((stops) => stops.length > 0) ?? []
              )
                .slice(0, 3)
                .map((i) => i.label),
              attention,
              stopsPerDay,
              publishedSlug,
              proofCount,
              updatedAt,
            };
          }),
      get: ({ tripId }) => this.trip(tripId).doc,
      create: ({ clientMutationId, setup }) => {
        const existing = Object.values(this.state.trips).find(
          (t) =>
            t.ownerId === this.userId && t.doc.brief.title.stamp.mutationId === clientMutationId,
        );
        return (existing ?? this.newTrip(clientMutationId, setup)).doc;
      },
      delete: async ({ tripId }) => {
        const { publishedSlug } = this.trip(tripId);
        const active = this.activeRun(tripId);
        if (active) await this.stopRun(active.id);
        if (publishedSlug) this.withdraw(publishedSlug);
        for (const [id, proof] of Object.entries(this.state.proofs)) {
          if (proof.tripId === tripId) {
            delete this.state.proofs[id];
            delete this.state.proofFiles[id];
            this.proofBytes.delete(id);
          }
        }
        for (const [id, photo] of Object.entries(this.state.photos)) {
          if (photo.tripId === tripId) {
            delete this.state.photos[id];
            delete this.state.media[photo.previewUrl];
          }
        }
        for (const all of [this.state.runs, this.state.approvals, this.state.checks]) {
          for (const [id, entity] of Object.entries(all)) {
            if (entity.tripId === tripId) delete all[id];
          }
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
      list: ({ tripId }) => {
        this.trip(tripId);
        return Object.values(this.state.runs)
          .filter((r) => r.tripId === tripId)
          .map((r) => this.publicRun(r));
      },
      start: ({ tripId, prompt, scope }) => this.startRun(tripId, prompt, { scope }),
      stop: ({ runId }) => this.stopRun(runId),
      stopAndSend: async ({ runId, prompt, scope }) => {
        const { tripId } = await this.stopRun(runId);
        return this.startRun(tripId, prompt, { scope });
      },
      resume: ({ runId }) => {
        const run = this.owned(this.state.runs[runId]);
        if (run.status !== 'interrupted') {
          throw new SnaptripError('CONFLICT', 'Only an interrupted run can be resumed');
        }
        const record = this.trip(run.tripId);
        const nextScenario =
          run.scenario === 'slow' ? pickScenarioKey(run.prompt, record.doc) : run.scenario;
        return this.startRun(run.tripId, run.prompt, {
          scenario: nextScenario,
          scope: run.scope,
          initialRemix: nextScenario === 'remix',
        });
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
        const run = this.startRun(approval.tripId, 'Work around it', {
          scenario: 'adapt',
          declined: approval.ops,
        });
        if (approval.status === 'pending') approval.status = 'rejected';
        return run;
      },
    },
    travel: {
      searchFlights: ({ tripId }) => this.searchFlights(this.trip(tripId)),
      routeLeg: ({ tripId, fromItemId, toItemId, mode }) =>
        routeSingleLeg(this.trip(tripId).doc, fromItemId, toItemId, mode),
      compareStays: ({ tripId, itemId }) => {
        const { doc } = this.trip(tripId);
        if (!doc.items[itemId]) throw new SnaptripError('NOT_FOUND', 'Item not found');
        return compareMockStays(doc.brief.destinations.value[0] ?? null);
      },
      lookupPlaces: ({ tripId, query }) => {
        const { doc } = this.trip(tripId);
        return lookupMockPlaces(query, doc.brief.destinations.value[0] ?? null);
      },
    },
    handoff: {
      links: ({ tripId, itemId }) => {
        if (!this.trip(tripId).doc.items[itemId]) {
          throw new SnaptripError('NOT_FOUND', 'Item not found');
        }
        return [
          { ota: 'traveloka' as const, url: 'https://www.traveloka.com/en-id', prefilled: false },
          { ota: 'tiket' as const, url: 'https://www.tiket.com', prefilled: false },
          { ota: 'booking' as const, url: 'https://www.booking.com', prefilled: false },
        ];
      },
      opened: ({ tripId, itemId, ota }) => {
        if (!this.trip(tripId).doc.items[itemId]) {
          throw new SnaptripError('NOT_FOUND', 'Item not found');
        }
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
        const hash = contentHash(bytes);
        const duplicate = Object.values(this.state.proofs).find(
          (p) => p.tripId === tripId && p.status !== 'discarded' && p.contentHash === hash,
        );
        const { failure, extraction } = extractProof(fileName, bytes, doc);
        const id = this.id('proof');
        const proof: StoredProof = {
          id,
          tripId,
          fileName,
          status: failure ? 'failed' : 'pending_confirmation',
          failure,
          extraction,
          matches: extraction?.bookings.map((b) => matchProofItems(doc, b)) ?? [],
          duplicateOf: duplicate ? duplicate.fileName : null,
          contentHash: hash,
        };
        this.state.proofs[id] = proof;
        const mimeType = detectProofMimeType(bytes) ?? 'application/octet-stream';
        const copy = new Uint8Array(new ArrayBuffer(bytes.length));
        copy.set(bytes);
        this.proofBytes.set(id, { mimeType, bytes: copy });
        if (bytes.length <= MAX_STORED_PROOF_BYTES) {
          this.state.proofFiles[id] = { mimeType, base64: bytesToBase64(bytes) };
        }
        return this.publicProof(proof);
      },
      list: ({ tripId }) => {
        this.trip(tripId);
        return Object.values(this.state.proofs)
          .filter((p) => p.tripId === tripId)
          .map((p) => this.publicProof(p));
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
        return this.publicProof(proof);
      },
      file: ({ proofId }) => {
        const proof = this.proof(proofId);
        const mem = this.proofBytes.get(proof.id);
        if (mem) {
          const copy = new Uint8Array(new ArrayBuffer(mem.bytes.length));
          copy.set(mem.bytes);
          return { mimeType: mem.mimeType, bytes: copy };
        }
        const stored = this.state.proofFiles[proof.id];
        if (stored) {
          return { mimeType: stored.mimeType, bytes: base64ToBytes(stored.base64) };
        }
        throw new SnaptripError('NOT_FOUND', 'Booking file not found');
      },
      remove: ({ proofId }) => {
        const proof = this.proof(proofId);
        const record = this.trip(proof.tripId);
        const detachOps: TripOp[] = Object.values(record.doc.bookings)
          .filter((b) => b.documentId === proofId)
          .map((b) => ({
            type: 'upsert_booking',
            bookingId: b.id,
            patch: { documentId: null },
          }));
        if (detachOps.length) {
          this.mutate(record, detachOps, {
            actor: 'user',
            mutationId: this.id('mut'),
            baseVersion: record.doc.version,
          });
        }
        delete this.state.proofs[proofId];
        delete this.state.proofFiles[proofId];
        this.proofBytes.delete(proofId);
        return { trip: record.doc };
      },
    },
    photos: {
      list: ({ tripId }) => {
        this.trip(tripId);
        return this.tripPhotos(tripId).map((p) => this.publicPhoto(p));
      },
      upload: async ({ tripId, fileName, bytes }) => {
        this.trip(tripId);
        const existing = this.tripPhotos(tripId);
        validatePhotoUpload(existing.length, bytes);
        const mime = detectPhotoMimeType(bytes)!;
        const processed = this.options.processPhoto
          ? await this.options.processPhoto(bytes)
          : {
              dataUrl: `data:${mime};base64,${bytesToBase64(bytes)}`,
              hadMetadata: hasExifMetadata(bytes),
            };
        const id = this.id('photo');
        const previewUrl = `/uploads/drafts/${tripId}/${id}.webp`;
        this.state.media[previewUrl] = processed.dataUrl;
        const photo: StoredPhoto = {
          id,
          tripId,
          fileName,
          previewUrl,
          itemId: null,
          caption: '',
          isCover: existing.length === 0,
          hadMetadata: processed.hadMetadata,
          dataUrl: processed.dataUrl,
        };
        this.state.photos[id] = photo;
        return this.publicPhoto(photo);
      },
      update: ({ photoId, itemId, caption, isCover }) => {
        const photo = this.owned(this.state.photos[photoId]);
        if (itemId !== undefined) {
          if (itemId !== null && !this.trip(photo.tripId).doc.items[itemId]) {
            throw new SnaptripError('NOT_FOUND', 'Item not found');
          }
          photo.itemId = itemId;
        }
        if (caption !== undefined) photo.caption = caption;
        if (isCover !== undefined) {
          if (isCover) {
            for (const other of this.tripPhotos(photo.tripId)) {
              if (other.id !== photo.id) other.isCover = false;
            }
          }
          photo.isCover = isCover;
        }
        return this.publicPhoto(photo);
      },
      remove: ({ photoId }) => {
        const photo = this.owned(this.state.photos[photoId]);
        delete this.state.photos[photoId];
        delete this.state.media[photo.previewUrl];
        this.removedPhotos.set(photoId, photo);
        const left = this.tripPhotos(photo.tripId);
        if (photo.isCover && left[0]) left[0].isCover = true;
        return {};
      },
      restore: ({ photoId }) => {
        const photo = this.removedPhotos.get(photoId);
        if (!photo) throw new SnaptripError('NOT_FOUND', 'This photo is already deleted');
        this.trip(photo.tripId);
        const others = this.tripPhotos(photo.tripId);
        if (others.length >= MAX_PHOTOS_PER_TRIP) {
          throw new SnaptripError('VALIDATION', `A trip can have ${MAX_PHOTOS_PER_TRIP} photos`);
        }
        if (photo.isCover) for (const other of others) other.isCover = false;
        this.removedPhotos.delete(photoId);
        this.state.photos[photoId] = photo;
        if (photo.dataUrl) this.state.media[photo.previewUrl] = photo.dataUrl;
        return this.tripPhotos(photo.tripId).map((p) => this.publicPhoto(p));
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
        const record = this.trip(input.tripId);
        const { doc } = record;
        const bookings = Object.values(doc.bookings);
        const photos = this.tripPhotos(input.tripId);
        return {
          story: this.snapshot(record, input, 'preview', false),
          leftOut: {
            proofs: bookings.filter((b) => b.documentId).length,
            bookingCodes: bookings.filter((b) => b.confirmationMasked).length,
            privateNotes: Object.values(doc.items).filter((i) => i.notes || i.type === 'note')
              .length,
            photosWithMetadata: photos.filter((p) => p.hadMetadata).length,
          },
        };
      },
      publish: (input) => {
        const record = this.trip(input.tripId);
        this.advancePublication(record);
        if (record.publication.state === 'hidden_by_operator') {
          throw new SnaptripError(
            'CONFLICT',
            'This story was hidden by a moderator and cannot be republished',
          );
        }
        if (record.publication.state === 'published_public' && record.publishedSlug) {
          return { status: 'published_public', slug: record.publishedSlug };
        }
        if (record.publication.state === 'checking') {
          return { status: 'checking', slug: null };
        }
        // Validate trip has at least one scheduled stop and destination before entering checking.
        this.snapshot(record, input, 'preview', false);
        const photos = this.tripPhotos(input.tripId);
        const slowCheck =
          photos.some((p) => p.caption.includes('[slow-check]')) ||
          input.title.includes('[slow-check]');
        record.publication = {
          state: 'checking',
          slug: null,
          reason: null,
          photoId: null,
          dueAt: Date.now() + (slowCheck ? SLOW_CHECK_MS : PUBLISH_CHECK_MS),
          pendingInput: {
            title: input.title,
            tripState: input.tripState,
            includeCosts: input.includeCosts,
            includeDates: input.includeDates,
          },
        };
        return { status: 'checking', slug: null };
      },
      publication: ({ tripId }) => {
        const record = this.trip(tripId);
        return this.publicPublication(this.advancePublication(record));
      },
      unpublish: ({ slug }) => {
        if (this.story(slug).ownerId !== this.userId) {
          throw new SnaptripError('NOT_FOUND', 'Story not found');
        }
        this.withdraw(slug);
        for (const t of Object.values(this.state.trips)) {
          if (t.publishedSlug === slug) {
            t.publishedSlug = null;
            t.publication = {
              state: 'unpublished',
              slug: null,
              reason: null,
              photoId: null,
              dueAt: null,
              pendingInput: null,
            };
          }
        }
        return {};
      },
      report: ({ slug }) => {
        this.story(slug);
        return {};
      },
      hide: ({ slug }) => {
        this.story(slug);
        this.withdraw(slug);
        for (const t of Object.values(this.state.trips)) {
          if (t.publishedSlug === slug) {
            t.publishedSlug = null;
            t.publication = {
              state: 'hidden_by_operator',
              slug: null,
              reason: 'Removed by a moderator.',
              photoId: null,
              dueAt: null,
              pendingInput: null,
            };
          }
        }
        return {};
      },
    },
    remix: {
      start: ({ slug, setup }) => this.remix(slug, setup),
      diff: ({ tripId }) => {
        const { doc, remix } = this.trip(tripId);
        if (!remix) return { original: null, entries: [] };
        return {
          original: remix.source,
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
              reason: remix.reasons[itemId] ?? (item ? null : 'This stop was removed'),
            };
          }),
        };
      },
      restore: ({ tripId, itemId, clientMutationId }) => {
        const record = this.trip(tripId);
        const original = record.remix?.originals[itemId];
        if (!original) throw new SnaptripError('NOT_FOUND', 'There is no original stop to restore');
        const item = record.doc.items[itemId];
        const ops: TripOp[] = item
          ? [
              { type: 'update_item', itemId, patch: { label: original } },
              // The name of a price follows its stop.
              ...(item.bookingId
                ? [
                    {
                      type: 'upsert_booking' as const,
                      bookingId: item.bookingId,
                      patch: { title: original },
                    },
                  ]
                : []),
            ]
          : [
              {
                type: 'add_item',
                itemId,
                dayId: null,
                item: { type: 'activity', label: original },
              },
            ];
        return this.userMutation(record, ops, clientMutationId, record.doc.version);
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
  const needle = f.destination?.trim().toLowerCase();
  // Days and routes are for browsing. A search lists each trip once.
  const searching = Boolean(needle || f.duration || f.budget || f.tag);
  return (
    (!searching || e.kind === 'trip') &&
    (!needle ||
      e.destinations.some((d) => d.toLowerCase().includes(needle)) ||
      e.title.toLowerCase().includes(needle)) &&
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
    return primary || (sort === 'featured' ? 0 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  };
}

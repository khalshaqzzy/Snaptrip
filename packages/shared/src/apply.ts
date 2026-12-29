import { countFlyers } from './party.js';
import {
  assertNever,
  SnaptripError,
  type Actor,
  type ApiError,
  type FieldGroup,
  type Stamp,
} from './common.js';
import { diffDocuments, getEntity, getStamp, groupsOf, setStamp, type Entity } from './changes.js';
import {
  bookingReferences,
  completeTiming,
  layoutDays,
  orderKey,
  placeItem,
  pruneLegs,
  slotByTime,
} from './document.js';
import { deepEqual, hashOps } from './hash.js';
import type { Approval, ApprovalReason, Change, EntityKind, OpOf, Target, TripOp } from './ops.js';
import { allLegIds, bookingOf, isBooked, isProtected, legId } from './schedule.js';
import { itemStart, shiftTiming } from './time.js';
import {
  TripDocumentSchema,
  type Booking,
  type BriefKey,
  type Item,
  type TripDocument,
} from './trip.js';

export const OFFER_TTL_MS = 30 * 60_000;
const MAX_RECENT_MUTATIONS = 50;
const MAX_TOMBSTONES = 100;
/** Far more than fits a trip of two weeks. */
const MAX_ENTITIES = 400;
const MAJOR_REPLACEMENT_MIN_ITEMS = 4;
const MAJOR_REPLACEMENT_RATIO = 0.4;

export interface ApplyContext {
  actor: Actor;
  /** Client mutation id; applying the same id twice changes nothing. */
  mutationId: string;
  /** Document version the writer last saw. */
  baseVersion: number;
  /** ISO instant. */
  now: string;
  newId: () => string;
  turnId?: string;
  /** Snapshot from the start of the agent turn, for the cumulative replacement limit. */
  turnStart?: TripDocument;
  /** The first Remix pass may replace any number of unlocked forked items. */
  initialRemix?: boolean;
  /** Set when executing ops the user approved. Forbidden writes stay forbidden. */
  approved?: boolean;
}

export type Notice =
  | { kind: 'PARKED'; itemIds: string[] }
  | { kind: 'RESTORED'; itemIds: string[] }
  | { kind: 'LEG_RESET'; legIds: string[] }
  | { kind: 'OFFERS_OUTDATED'; offerRefs: string[] };

export interface Conflict extends Target {
  /** Current value of the field group; null when the entity is gone. */
  current: Record<string, unknown> | null;
}

export type ApplyResult =
  | { status: 'applied'; doc: TripDocument; changes: Change[]; notices: Notice[] }
  | { status: 'duplicate'; doc: TripDocument }
  | { status: 'conflict'; conflicts: Conflict[] }
  | {
      status: 'needs_approval';
      reasons: ApprovalReason[];
      opHash: string;
      targets: Approval['targets'];
    }
  | { status: 'error'; error: ApiError };

class ConflictSignal extends Error {
  constructor(readonly conflicts: Conflict[]) {
    super('conflict');
  }
}

const fail = (message: string): never => {
  throw new SnaptripError('VALIDATION', message);
};

class Reducer {
  readonly draft: TripDocument;
  readonly stamp: Stamp;
  readonly conflicts: Conflict[] = [];
  readonly restored: string[] = [];
  private readonly bookingsToCollect = new Set<string>();

  constructor(
    private readonly original: TripDocument,
    private readonly ctx: ApplyContext,
  ) {
    this.draft = structuredClone(original);
    this.stamp = {
      rev: original.version + 1,
      actor: ctx.actor,
      turnId: ctx.turnId ?? null,
      mutationId: ctx.mutationId,
    };
  }

  run(ops: readonly TripOp[]): { changes: Change[]; notices: Notice[] } {
    for (const op of ops) this.apply(op);
    if (this.conflicts.length) throw new ConflictSignal(this.conflicts);
    for (const all of ['items', 'bookings'] as const) {
      const count = Object.keys(this.draft[all]).length;
      if (count > MAX_ENTITIES && count > Object.keys(this.original[all]).length) {
        fail('This trip is full. Remove something first');
      }
    }
    return this.finish();
  }

  /**
   * User writes win over anything the agent wrote. They conflict only with a newer write by the
   * same user from another tab. Agent writes conflict with any newer user write.
   */
  private check(entity: EntityKind, id: string, groups: FieldGroup[]): void {
    const existing = getEntity(this.original, entity, id);
    const current = getEntity(this.draft, entity, id);
    if (!existing || !current) return;
    for (const group of groups) {
      const last = getStamp(entity, existing, group);
      if (last.rev <= this.ctx.baseVersion || last.actor !== 'user') continue;
      if (this.conflicts.some((c) => c.id === id && c.entity === entity && c.group === group))
        continue;
      const fields = groupsOf(entity).find(([g]) => g === group)![1];
      const source = existing as unknown as Record<string, unknown>;
      this.conflicts.push({
        entity,
        id,
        group,
        current: Object.fromEntries(fields.map((f) => [f, source[f]])),
      });
    }
  }

  private item(id: string): Item | null {
    const found = this.draft.items[id];
    if (found) return found;
    const grave = this.draft.tombstones[id];
    if (grave?.entity === 'item' && grave.stamp.rev > this.ctx.baseVersion) {
      if (this.ctx.actor === 'user' && grave.stamp.actor === 'agent')
        return this.revive(grave.value);
      if (grave.stamp.actor === 'user') {
        this.conflicts.push({ entity: 'item', id, group: 'position', current: null });
        return null;
      }
    }
    throw new SnaptripError('NOT_FOUND', 'This item is no longer in the trip', { itemId: id });
  }

  private revive(value: Item): Item {
    const item = structuredClone(value);
    delete this.draft.tombstones[item.id];
    if (item.bookingId && !this.draft.bookings[item.bookingId]) {
      const grave = this.draft.tombstones[item.bookingId];
      if (grave?.entity === 'booking') {
        this.draft.bookings[item.bookingId] = structuredClone(grave.value);
        delete this.draft.tombstones[item.bookingId];
      } else item.bookingId = null;
    }
    if (item.dayId && !this.draft.days.some((d) => d.id === item.dayId)) item.dayId = null;
    this.draft.items[item.id] = item;
    this.restored.push(item.id);
    return item;
  }

  private day(id: string | null) {
    if (id === null) return null;
    const day = this.draft.days.find((d) => d.id === id);
    if (!day)
      throw new SnaptripError('NOT_FOUND', 'This day is no longer in the trip', { dayId: id });
    return day;
  }

  private apply(op: TripOp): void {
    switch (op.type) {
      case 'add_item':
        return this.addItem(op);
      case 'update_item':
        return this.updateItem(op);
      case 'move_item': {
        const item = this.item(op.itemId);
        if (!item) return;
        const day = this.day(op.dayId);
        const changesDate = day !== null && day.date !== item.startDate;
        this.check('item', item.id, changesDate ? ['position', 'time'] : ['position']);
        return placeItem(this.draft, item, day, op.afterItemId);
      }
      case 'remove_item': {
        const item = this.item(op.itemId);
        if (!item) return;
        this.check('item', item.id, ['text', 'time', 'position', 'money']);
        if (item.bookingId) {
          this.check('booking', item.bookingId, ['money', 'text']);
          this.bookingsToCollect.add(item.bookingId);
        }
        delete this.draft.items[item.id];
        return;
      }
      case 'set_lock': {
        const item = this.item(op.itemId);
        if (!item) return;
        if (this.ctx.actor === 'agent' && !op.locked && item.locked) {
          fail('Only the traveler can unlock an item');
        }
        this.check('item', item.id, ['time']);
        item.locked = op.locked;
        return;
      }
      case 'upsert_booking':
        return this.upsertBooking(op);
      case 'link_booking':
        return this.linkBooking(op);
      case 'set_mode':
        return this.setMode(op);
      case 'set_meta':
        return this.setMeta(op);
      case 'put_offers':
        if (this.ctx.actor !== 'system') fail('Flight offers are recorded by the server');
        return this.putOffers(op);
      default:
        return assertNever(op);
    }
  }

  /** Fares nobody chose are dropped once they are too old to choose, or a trip would only grow. */
  private putOffers(op: OpOf<'put_offers'>): void {
    const chosen = new Set(Object.values(this.draft.bookings).map((b) => b.offerRef));
    for (const { value } of Object.values(this.draft.tombstones)) {
      if ('offerRef' in value) chosen.add(value.offerRef);
    }
    for (const offer of Object.values(this.draft.offers)) {
      if (!chosen.has(offer.offerRef) && isOfferStale(offer, this.ctx.now)) {
        delete this.draft.offers[offer.offerRef];
      }
    }
    for (const offer of op.offers) this.draft.offers[offer.offerRef] = structuredClone(offer);
  }

  private addItem(op: OpOf<'add_item'>): void {
    if (this.draft.items[op.itemId]) fail('An item with this id already exists');
    const day = this.day(op.dayId);
    const zone = this.draft.brief.timeZone.value;
    const item: Item = {
      id: op.itemId,
      notes: '',
      placeId: null,
      flight: null,
      startDate: null,
      startTime: null,
      startZone: zone,
      endDate: null,
      endTime: null,
      endZone: op.item.startZone ?? zone,
      durationMin: null,
      flexibility: this.ctx.actor === 'user' && op.item.startTime ? 'preferred' : 'flexible',
      ...structuredClone(op.item),
      locked: false,
      dayId: null,
      order: 'a0',
      bookingId: null,
      stamps: {
        money: { ...this.stamp },
        time: { ...this.stamp },
        position: { ...this.stamp },
        text: { ...this.stamp },
      },
    };
    placeItem(this.draft, item, day, op.afterItemId);
    completeTiming(item, day?.date ?? null);
    if (day && op.afterItemId === undefined) {
      item.order = orderKey(this.draft, day.id, slotByTime(this.draft, item), item.id);
    }
    this.draft.items[item.id] = item;
  }

  private updateItem(op: OpOf<'update_item'>): void {
    const item = this.item(op.itemId);
    if (!item) return;
    const { patch } = op;
    const touched = groupsOf('item')
      .filter(([, fields]) => fields.some((f) => f in patch))
      .map(([group]) => group);
    this.check('item', item.id, touched);

    const before = structuredClone(item);
    Object.assign(item, structuredClone(patch));
    const movesStart = 'startTime' in patch || 'startDate' in patch || 'startZone' in patch;
    const setsEnd = 'endTime' in patch || 'endDate' in patch || 'durationMin' in patch;
    const day = item.dayId ? this.day(item.dayId) : null;
    if (item.startTime && !item.startDate) item.startDate = day?.date ?? null;
    const start = itemStart(item);
    if (movesStart && !setsEnd && start !== null && itemStart(before) !== null) {
      // Keep the real duration when only the start moves.
      Object.assign(item, shiftTiming({ ...before, startZone: item.startZone }, start));
    }
    if (
      this.ctx.actor === 'user' &&
      patch.startTime &&
      patch.flexibility === undefined &&
      item.flexibility === 'flexible'
    ) {
      item.flexibility = 'preferred';
    }
    completeTiming(item, day?.date ?? null);
    if (day && 'startDate' in patch && item.startDate && item.startDate !== day.date) {
      const target = this.draft.days.find((d) => d.date === item.startDate);
      if (target) placeItem(this.draft, item, target, undefined);
      else if (!isBooked(bookingOf(this.draft, item))) fail('That date is outside the trip');
    }
  }

  private upsertBooking(op: OpOf<'upsert_booking'>): void {
    const { actor } = this.ctx;
    const { patch } = op;
    if (op.fromProof && actor !== 'user') fail('Only the traveler can confirm a booking proof');
    if (actor === 'agent' && patch.paymentStatus && patch.paymentStatus !== 'unbooked') {
      fail('Only the traveler can mark a booking as booked or paid');
    }
    const priced = 'amountIdr' in patch || 'originalAmount' in patch || 'originalCurrency' in patch;
    if (op.offerRef && priced) fail('Send either an offer or an amount, not both');

    const manualSource = op.fromProof
      ? 'proof_extracted'
      : actor === 'agent' || op.estimated
        ? 'ai_estimate'
        : 'user_edited';
    let booking = this.draft.bookings[op.bookingId];
    if (booking) {
      this.check('booking', booking.id, [
        ...(priced || op.offerRef || patch.paymentStatus || patch.rooms || patch.per
          ? (['money'] as const)
          : []),
        ...(patch.title || patch.category || 'confirmationMasked' in patch || 'documentId' in patch
          ? (['text'] as const)
          : []),
      ]);
    } else {
      if (!patch.title || !patch.category)
        return fail('A new booking needs a title and a category');
      booking = {
        id: op.bookingId,
        title: patch.title,
        category: patch.category,
        confirmationMasked: null,
        documentId: null,
        amountIdr: null,
        originalAmount: null,
        originalCurrency: null,
        priceSource: manualSource,
        paymentStatus: 'unbooked',
        offerRef: null,
        capturedAt: null,
        stamps: { money: { ...this.stamp }, text: { ...this.stamp } },
      } satisfies Booking;
      this.draft.bookings[booking.id] = booking;
    }
    Object.assign(booking, structuredClone(patch));
    if (priced) {
      booking.priceSource = manualSource;
      booking.offerRef = null;
      booking.capturedAt = null;
      const foreign = booking.originalAmount !== null && booking.originalCurrency !== 'IDR';
      if (foreign && !('amountIdr' in patch)) booking.amountIdr = null;
    }
    if (op.offerRef) {
      const offer = this.draft.offers[op.offerRef];
      if (!offer) throw new SnaptripError('NOT_FOUND', 'This flight offer is no longer available');
      if (isOfferStale(offer, this.ctx.now)) {
        throw new SnaptripError('STALE', 'This fare needs a fresh check before it can be used');
      }
      Object.assign(booking, {
        amountIdr: offer.amountIdr,
        originalAmount: null,
        originalCurrency: null,
        priceSource: 'kiwi_quote',
        offerRef: offer.offerRef,
        capturedAt: offer.capturedAt,
      } satisfies Partial<Booking>);
    }
    if (isBooked(booking)) this.lockLinkedItems(booking.id);
  }

  private lockLinkedItems(bookingId: string): void {
    for (const item of Object.values(this.draft.items)) {
      if (item.bookingId === bookingId) item.locked = true;
    }
  }

  private linkBooking(op: OpOf<'link_booking'>): void {
    const booking = op.bookingId ? this.draft.bookings[op.bookingId] : null;
    if (op.bookingId && !booking)
      throw new SnaptripError('NOT_FOUND', 'This booking does not exist');
    if (op.target.kind === 'item') {
      const item = this.item(op.target.itemId);
      if (!item) return;
      this.check('item', item.id, ['money']);
      if (item.bookingId && item.bookingId !== op.bookingId)
        this.bookingsToCollect.add(item.bookingId);
      item.bookingId = op.bookingId;
    } else {
      const leg = this.leg(op.target.fromItemId, op.target.toItemId);
      this.check('leg', leg.id, ['money']);
      if (leg.bookingId && leg.bookingId !== op.bookingId)
        this.bookingsToCollect.add(leg.bookingId);
      leg.bookingId = op.bookingId;
    }
    if (booking && isBooked(booking)) this.lockLinkedItems(booking.id);
  }

  private leg(fromItemId: string, toItemId: string) {
    const id = legId(fromItemId, toItemId);
    if (!allLegIds(this.draft).has(id)) fail('These stops are not next to each other');
    return (this.draft.legs[id] ??= {
      id,
      fromItemId,
      toItemId,
      mode: 'DRIVE',
      manual: this.ctx.actor === 'user',
      bufferMin: 0,
      customDurationMin: null,
      notes: '',
      bookingId: null,
      stamps: {
        money: { ...this.stamp },
        time: { ...this.stamp },
        position: { ...this.stamp },
        text: { ...this.stamp },
      },
    });
  }

  private setMode({ target }: OpOf<'set_mode'>): void {
    if (target.scope === 'day') {
      const day = this.day(target.dayId)!;
      this.check('day', day.id, ['time']);
      day.transportMode = target.mode;
      return;
    }
    const id = legId(target.fromItemId, target.toItemId);
    this.check('leg', id, target.notes === undefined ? ['time'] : ['time', 'text']);
    if (target.mode === null) {
      const existing = this.draft.legs[id];
      if (existing?.bookingId) fail('Remove the booking from this leg first');
      delete this.draft.legs[id];
      return;
    }
    const leg = this.leg(target.fromItemId, target.toItemId);
    leg.mode = target.mode;
    leg.manual = this.ctx.actor === 'user';
    if (target.bufferMin !== undefined) leg.bufferMin = target.bufferMin;
    if (target.customDurationMin !== undefined) leg.customDurationMin = target.customDurationMin;
    if (target.notes !== undefined) leg.notes = target.notes;
    if (leg.mode !== 'CUSTOM') leg.customDurationMin = null;
    else if (leg.customDurationMin === null) fail('A custom leg needs a duration');
  }

  private setMeta(op: OpOf<'set_meta'>): void {
    const { actor } = this.ctx;
    for (const [name, patch] of Object.entries(op.patch)) {
      if (!patch) continue;
      const key = name as BriefKey;
      this.check('brief', key, ['text']);
      const field = this.draft.brief[key] as { value: unknown; provenance: string };
      const changed = !deepEqual(field.value, patch.value);
      field.value = structuredClone(patch.value);
      if (actor === 'user') field.provenance = 'stated';
      else if (patch.provenance === 'stated') field.provenance = 'stated';
      else if (changed) field.provenance = 'assumed';
      if (!changed) continue;
      if (key === 'dates') {
        layoutDays(
          this.draft,
          this.draft.brief.dates.value,
          this.stamp,
          (date) => op.dayIds?.[date] ?? this.ctx.newId(),
        );
        const ids = this.draft.days.map((day) => day.id);
        if (new Set(ids).size < ids.length) fail('Two days cannot have the same id');
      }
      const flies = key === 'travelers' && countFlyers(this.draft) !== countFlyers(this.original);
      if (key === 'dates' || key === 'origin' || key === 'destinations' || flies) {
        for (const offer of Object.values(this.draft.offers)) offer.outdated = true;
      }
    }
  }

  private finish(): { changes: Change[]; notices: Notice[] } {
    const { draft, original } = this;
    const notices: Notice[] = [];
    const refs = bookingReferences(draft);
    for (const id of this.bookingsToCollect) if (!refs.has(id)) delete draft.bookings[id];
    const legIds = pruneLegs(draft);
    if (legIds.length) notices.push({ kind: 'LEG_RESET', legIds });

    const changes = diffDocuments(original, draft);
    stampChanges(draft, changes, this.stamp);
    for (const change of changes) {
      if (change.kind === 'created') delete draft.tombstones[change.id];
      if (change.kind !== 'removed') continue;
      if (change.entity === 'item' || change.entity === 'booking') {
        draft.tombstones[change.id] = {
          entity: change.entity,
          value: change.before,
          stamp: { ...this.stamp },
        } as TripDocument['tombstones'][string];
      }
    }
    trimTombstones(draft);

    const parked = Object.values(draft.items).filter(
      (i) => i.dayId === null && original.items[i.id] && original.items[i.id]!.dayId !== null,
    );
    if (parked.length) notices.push({ kind: 'PARKED', itemIds: parked.map((i) => i.id) });
    if (this.restored.length) notices.push({ kind: 'RESTORED', itemIds: this.restored });
    const offerRefs = Object.values(draft.offers)
      .filter((o) => o.outdated && original.offers[o.offerRef]?.outdated === false)
      .map((o) => o.offerRef);
    if (offerRefs.length) notices.push({ kind: 'OFFERS_OUTDATED', offerRefs });

    commitVersion(draft, this.stamp);
    return { changes, notices };
  }
}

export function commitVersion(draft: TripDocument, stamp: Stamp): void {
  draft.version = stamp.rev;
  draft.recentMutationIds = [...draft.recentMutationIds, stamp.mutationId].slice(
    -MAX_RECENT_MUTATIONS,
  );
}

function trimTombstones(doc: TripDocument): void {
  const sorted = Object.entries(doc.tombstones).sort(([, a], [, b]) => b.stamp.rev - a.stamp.rev);
  for (const [id] of sorted.slice(MAX_TOMBSTONES)) delete doc.tombstones[id];
}

function stampChanges(doc: TripDocument, changes: Change[], stamp: Stamp): void {
  for (const change of changes) {
    if (change.kind === 'removed') continue;
    const entity = getEntity(doc, change.entity, change.id) as Entity;
    const groups =
      change.kind === 'created' ? groupsOf(change.entity).map(([g]) => g) : [change.group];
    for (const group of groups) setStamp(change.entity, entity, group, { ...stamp });
  }
}

export function isOfferStale(
  offer: { capturedAt: string; outdated: boolean },
  now: string | number,
): boolean {
  const at = typeof now === 'number' ? now : Date.parse(now);
  return offer.outdated || at - Date.parse(offer.capturedAt) > OFFER_TTL_MS;
}

/** Decides whether an agent mutation must be staged for approval. */
export function approvalReasons(
  before: TripDocument,
  after: TripDocument,
  changes: readonly Change[],
  ctx: Pick<ApplyContext, 'turnId' | 'turnStart' | 'initialRemix'>,
): ApprovalReason[] {
  const reasons = new Set<ApprovalReason>();
  const anyBooked = Object.values(before.bookings).some(isBooked);

  for (const change of changes) {
    if (change.kind === 'created') continue;
    if (change.entity === 'item') {
      if (isProtected(before, before.items[change.id]!)) reasons.add('PROTECTED_ITEM');
    } else if (change.entity === 'leg') {
      if (isBooked(bookingOf(before, before.legs[change.id]!))) reasons.add('PROTECTED_ITEM');
    } else if (change.entity === 'booking') {
      const booking = before.bookings[change.id]!;
      if (isBooked(booking)) reasons.add('PROTECTED_ITEM');
      const touchesMoney = change.kind === 'removed' || change.group === 'money';
      if (booking.priceSource === 'user_edited' && touchesMoney) reasons.add('USER_PRICE');
    } else if (
      change.entity === 'brief' &&
      (change.id === 'dates' || change.id === 'destinations')
    ) {
      const field = before.brief[change.id];
      const isSet = Array.isArray(field.value) ? field.value.length > 0 : field.value !== null;
      // Judged from the start of the turn, or emptying the trip first would be a way around this.
      const isEmptyTrip = Object.keys((ctx.turnStart ?? before).items).length === 0;
      const valueChanged = !deepEqual(field.value, after.brief[change.id].value);
      if (valueChanged && isSet && !isEmptyTrip && (field.provenance === 'stated' || anyBooked)) {
        reasons.add('STATED_TRIP_CHANGE');
      }
    }
  }

  const start = ctx.turnStart ?? before;
  const ids = Object.keys(start.items);
  if (!ctx.initialRemix && ids.length >= MAJOR_REPLACEMENT_MIN_ITEMS) {
    const mine = (stamp: Stamp) => stamp.actor === 'agent' && stamp.turnId === (ctx.turnId ?? null);
    const replaced = ids.filter((id) => {
      const was = start.items[id]!;
      const now = after.items[id];
      if (!now) {
        const grave = after.tombstones[id];
        return grave !== undefined && mine(grave.stamp);
      }
      const parked = was.dayId !== null && now.dayId === null && mine(now.stamps.position);
      const identity = (i: Item) => [i.type, i.label, i.placeId];
      return parked || (mine(now.stamps.text) && !deepEqual(identity(was), identity(now)));
    });
    if (replaced.length > ids.length * MAJOR_REPLACEMENT_RATIO) reasons.add('MAJOR_REPLACEMENT');
  }
  return [...reasons];
}

function approvalTargets(before: TripDocument, changes: readonly Change[]): Approval['targets'] {
  const targets = new Map<string, Approval['targets'][number]>();
  const add = (entity: EntityKind, id: string, group: FieldGroup) => {
    const current = getEntity(before, entity, id);
    const rev = current ? getStamp(entity, current, group).rev : null;
    targets.set(`${entity}:${id}:${group}`, { entity, id, group, rev });
  };
  for (const change of changes) {
    if (change.kind === 'updated') add(change.entity, change.id, change.group);
    else for (const [group] of groupsOf(change.entity)) add(change.entity, change.id, group);
  }
  add('brief', 'dates', 'text');
  add('brief', 'destinations', 'text');
  return [...targets.values()];
}

/** True when anything the proposal touches was written after it was made. */
export function isApprovalStale(doc: TripDocument, targets: Approval['targets']): boolean {
  return targets.some(({ entity, id, group, rev }) => {
    const current = getEntity(doc, entity, id);
    return (current ? getStamp(entity, current, group).rev : null) !== rev;
  });
}

/**
 * The single mutation path. A batch applies completely or not at all, and the input document is
 * never modified.
 */
export function applyOps(
  doc: TripDocument,
  ops: readonly TripOp[],
  ctx: ApplyContext,
): ApplyResult {
  if (doc.recentMutationIds.includes(ctx.mutationId)) return { status: 'duplicate', doc };
  if (ctx.baseVersion > doc.version) {
    return {
      status: 'error',
      error: { code: 'STALE', message: 'The trip changed; reload it first' },
    };
  }
  const reducer = new Reducer(doc, ctx);
  try {
    const { changes, notices } = reducer.run(ops);
    if (ctx.actor === 'agent' && !ctx.approved) {
      const reasons = approvalReasons(doc, reducer.draft, changes, ctx);
      if (reasons.length) {
        return {
          status: 'needs_approval',
          reasons,
          opHash: hashOps(ops),
          targets: approvalTargets(doc, changes),
        };
      }
    }
    const parsed = TripDocumentSchema.safeParse(reducer.draft);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      fail(`${issue.path.join('.')}: ${issue.message}`);
    }
    return { status: 'applied', doc: reducer.draft, changes, notices };
  } catch (error) {
    if (error instanceof ConflictSignal) return { status: 'conflict', conflicts: error.conflicts };
    if (error instanceof SnaptripError) {
      const { code, message, details } = error;
      return { status: 'error', error: { code, message, ...(details && { details }) } };
    }
    throw error;
  }
}

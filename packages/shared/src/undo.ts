import type { FieldGroup, Stamp } from './common.js';
import {
  deleteEntity,
  diffDocuments,
  getEntity,
  getStamp,
  groupsOf,
  pick,
  putEntity,
  setStamp,
  type Entity,
} from './changes.js';
import { commitVersion } from './apply.js';
import { layoutDays, pruneLegs } from './document.js';
import type { Change, EntityKind } from './ops.js';
import { dateRange } from './time.js';
import type { Item, TripDocument } from './trip.js';

export type UndoScope =
  | { kind: 'turn'; turnId: string }
  /** One direct edit by the user in the current tab. */
  | { kind: 'mutation'; mutationId: string };

export interface UndoContext {
  mutationId: string;
  newId: () => string;
}

export interface UndoResult {
  doc: TripDocument;
  changes: Change[];
  /** Entities put back to their earlier state. */
  reverted: string[];
  /** Entities left alone, fully or partly, because something newer wrote to them. */
  kept: string[];
}

interface History {
  entity: EntityKind;
  id: string;
  /** State before the first write in scope; null when the scope created the entity. */
  original: Entity | null;
  /** Groups to restore on an entity that still exists. */
  groups: Map<FieldGroup, { before: Record<string, unknown>; stamp: Stamp }>;
}

function collect(changes: readonly Change[]): History[] {
  const all = new Map<string, History>();
  const created = new Set<string>();
  for (const change of changes) {
    const key = `${change.entity}:${change.id}`;
    let h = all.get(key);
    if (!h) {
      h = { entity: change.entity, id: change.id, original: null, groups: new Map() };
      all.set(key, h);
      if (change.kind === 'created') created.add(key);
    }
    // Once removed in scope, the state before the removal is all that matters.
    if (created.has(key) || h.original) continue;
    if (change.kind === 'updated' && !h.groups.has(change.group)) {
      h.groups.set(change.group, { before: change.before, stamp: change.beforeStamp });
    }
    if (change.kind === 'removed') {
      h.original = structuredClone(change.before) as Entity;
      for (const [group, { before, stamp }] of h.groups) {
        Object.assign(h.original, before);
        setStamp(h.entity, h.original, group, stamp);
      }
    }
  }
  return [...all.values()].map((h) =>
    created.has(`${h.entity}:${h.id}`) ? { ...h, original: null, groups: new Map() } : h,
  );
}

/**
 * Reverses the writes in scope that are still the latest ones. `changes` is the op log of the
 * scope, oldest first. Restored fields get their earlier author back, so an older edit can be
 * undone next and user-owned values stay protected.
 */
export function undo(
  doc: TripDocument,
  changes: readonly Change[],
  scope: UndoScope,
  ctx: UndoContext,
): UndoResult {
  const draft = structuredClone(doc);
  const rev = doc.version + 1;
  const mine = (stamp: Stamp) =>
    scope.kind === 'turn' ? stamp.turnId === scope.turnId : stamp.mutationId === scope.mutationId;
  const untouched = (kind: EntityKind, entity: Entity) =>
    groupsOf(kind).every(([group]) => mine(getStamp(kind, entity, group)));

  const histories = collect(changes);
  const existedBefore = (h: History) => h.original !== null || h.groups.size > 0;
  const createdNow = histories.filter((h) => !existedBefore(h) && getEntity(draft, h.entity, h.id));
  const kept = new Set<string>();
  const reverted = new Set<string>();

  // A created item stays when its booking was edited later, and a booking stays with its item.
  const keepCreated = new Set(
    createdNow
      .filter((h) => !untouched(h.entity, getEntity(draft, h.entity, h.id)!))
      .map((h) => `${h.entity}:${h.id}`),
  );
  const createdBookingIds = new Set(
    createdNow.filter((h) => h.entity === 'booking').map((h) => h.id),
  );
  for (const h of createdNow) {
    if (h.entity !== 'item') continue;
    const { bookingId } = getEntity(draft, 'item', h.id) as Item;
    const booking = bookingId ? draft.bookings[bookingId] : undefined;
    if (booking && !untouched('booking', booking) && createdBookingIds.has(booking.id)) {
      keepCreated.add(`item:${h.id}`);
    }
  }
  const createdItems = new Set(createdNow.filter((h) => h.entity === 'item').map((h) => h.id));
  for (const item of Object.values(draft.items)) {
    const stays = !createdItems.has(item.id) || keepCreated.has(`item:${item.id}`);
    const linkedLater = !mine(item.stamps.money);
    if (item.bookingId && stays && (keepCreated.has(`item:${item.id}`) || linkedLater)) {
      keepCreated.add(`booking:${item.bookingId}`);
    }
  }

  // Days come first so restored items find their day again.
  const rank: Record<EntityKind, number> = { day: 0, brief: 1, booking: 2, item: 3, leg: 4 };
  for (const h of [...histories].sort((a, b) => rank[a.entity] - rank[b.entity])) {
    const current = getEntity(draft, h.entity, h.id);
    if (!existedBefore(h)) {
      if (!current) continue;
      if (keepCreated.has(`${h.entity}:${h.id}`)) kept.add(h.id);
      else {
        deleteEntity(draft, h.entity, h.id);
        reverted.add(h.id);
      }
      continue;
    }
    if (!current) {
      const grave = draft.tombstones[h.id];
      const removedByUs = grave ? mine(grave.stamp) : h.entity === 'day' || h.entity === 'leg';
      if (!h.original || !removedByUs) {
        kept.add(h.id);
        continue;
      }
      const restored = structuredClone(h.original);
      for (const [group] of groupsOf(h.entity)) {
        setStamp(h.entity, restored, group, { ...getStamp(h.entity, restored, group), rev });
      }
      putEntity(draft, h.entity, h.id, restored);
      delete draft.tombstones[h.id];
      reverted.add(h.id);
      continue;
    }
    // Removed and recreated: every group goes back to its state before the removal.
    const { original } = h;
    const groups = original
      ? groupsOf(h.entity).map(([group, fields]) => ({
          group,
          before: pick(original, fields),
          stamp: getStamp(h.entity, original, group),
        }))
      : [...h.groups].map(([group, saved]) => ({ group, ...saved }));
    for (const { group: g, before, stamp } of groups) {
      if (!mine(getStamp(h.entity, current, g))) {
        kept.add(h.id);
        continue;
      }
      Object.assign(current, structuredClone(before));
      setStamp(h.entity, current, g, { ...stamp, rev });
      reverted.add(h.id);
    }
  }

  repair(draft, { rev, actor: 'system', turnId: null, mutationId: ctx.mutationId }, ctx.newId);
  const undoChanges = diffDocuments(doc, draft);
  commitVersion(draft, { rev, actor: 'user', turnId: null, mutationId: ctx.mutationId });
  return { doc: draft, changes: undoChanges, reverted: [...reverted], kept: [...kept] };
}

/** Restores cross-entity rules that a partial undo can break. */
function repair(doc: TripDocument, stamp: Stamp, newId: () => string): void {
  doc.days.sort((a, b) => (a.date < b.date ? -1 : 1));
  const range = doc.brief.dates.value;
  const expected = range ? dateRange(range.startDate, range.endDate) : [];
  if (expected.join() !== doc.days.map((d) => d.date).join()) layoutDays(doc, range, stamp, newId);
  const dayIds = new Set(doc.days.map((d) => d.id));
  for (const item of Object.values(doc.items)) {
    if (item.dayId && !dayIds.has(item.dayId)) item.dayId = null;
    if (item.bookingId && !doc.bookings[item.bookingId]) item.bookingId = null;
  }
  pruneLegs(doc);
  for (const leg of Object.values(doc.legs)) {
    if (leg.bookingId && !doc.bookings[leg.bookingId]) leg.bookingId = null;
  }
}

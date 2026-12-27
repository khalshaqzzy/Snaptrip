import type { FieldGroup, Stamp } from './common.js';
import { canonicalJson, deepEqual } from './hash.js';
import type { Change, EntityKind } from './ops.js';
import type { Booking, Brief, BriefKey, Day, Item, TransitLeg, TripDocument } from './trip.js';

/** Which fields belong to which revision group. Every mutable field appears exactly once. */
export const GROUP_FIELDS = {
  item: {
    text: ['type', 'label', 'notes', 'placeId', 'flight'],
    time: [
      'startDate',
      'startTime',
      'startZone',
      'endDate',
      'endTime',
      'endZone',
      'durationMin',
      'flexibility',
      'locked',
    ],
    position: ['dayId', 'order'],
    money: ['bookingId'],
  },
  booking: {
    text: ['title', 'category', 'confirmationMasked', 'documentId'],
    money: [
      'amountIdr',
      'originalAmount',
      'originalCurrency',
      'priceSource',
      'paymentStatus',
      'offerRef',
      'capturedAt',
    ],
  },
  leg: {
    position: ['fromItemId', 'toItemId'],
    time: ['mode', 'manual', 'bufferMin', 'customDurationMin'],
    text: ['notes'],
    money: ['bookingId'],
  },
  day: { position: ['date'], time: ['transportMode'] },
  brief: { text: ['value', 'provenance'] },
} as const satisfies Record<EntityKind, Partial<Record<FieldGroup, readonly string[]>>>;

export type Entity = Item | Booking | TransitLeg | Day | Brief[BriefKey];

export function groupsOf(entity: EntityKind): [FieldGroup, readonly string[]][] {
  return Object.entries(GROUP_FIELDS[entity]) as [FieldGroup, readonly string[]][];
}

export function pick(entity: object, fields: readonly string[]): Record<string, unknown> {
  const source = entity as Record<string, unknown>;
  return Object.fromEntries(fields.map((f) => [f, source[f]]));
}

export function getStamp(kind: EntityKind, entity: Entity, group: FieldGroup): Stamp {
  if (kind === 'brief') return (entity as Brief[BriefKey]).stamp;
  return (entity as { stamps: Record<string, Stamp> }).stamps[group]!;
}

export function setStamp(kind: EntityKind, entity: Entity, group: FieldGroup, stamp: Stamp): void {
  if (kind === 'brief') (entity as Brief[BriefKey]).stamp = stamp;
  else (entity as { stamps: Record<string, Stamp> }).stamps[group] = stamp;
}

export function getEntity(doc: TripDocument, kind: EntityKind, id: string): Entity | undefined {
  switch (kind) {
    case 'item':
      return doc.items[id];
    case 'booking':
      return doc.bookings[id];
    case 'leg':
      return doc.legs[id];
    case 'day':
      return doc.days.find((d) => d.id === id);
    case 'brief':
      return doc.brief[id as BriefKey];
  }
}

export function putEntity(doc: TripDocument, kind: EntityKind, id: string, entity: Entity): void {
  if (kind === 'item') doc.items[id] = entity as Item;
  else if (kind === 'booking') doc.bookings[id] = entity as Booking;
  else if (kind === 'leg') doc.legs[id] = entity as TransitLeg;
  else if (kind === 'day') {
    doc.days = [...doc.days.filter((d) => d.id !== id), entity as Day].sort((a, b) =>
      a.date < b.date ? -1 : 1,
    );
  }
}

export function deleteEntity(doc: TripDocument, kind: EntityKind, id: string): void {
  if (kind === 'item') delete doc.items[id];
  else if (kind === 'booking') delete doc.bookings[id];
  else if (kind === 'leg') delete doc.legs[id];
  else if (kind === 'day') doc.days = doc.days.filter((d) => d.id !== id);
}

function entries(doc: TripDocument): Map<string, [EntityKind, string, Entity]> {
  const out = new Map<string, [EntityKind, string, Entity]>();
  const add = (kind: EntityKind, id: string, e: Entity) => out.set(`${kind}:${id}`, [kind, id, e]);
  for (const [id, e] of Object.entries(doc.brief)) add('brief', id, e);
  for (const d of doc.days) add('day', d.id, d);
  for (const e of Object.values(doc.items)) add('item', e.id, e);
  for (const e of Object.values(doc.legs)) add('leg', e.id, e);
  for (const e of Object.values(doc.bookings)) add('booking', e.id, e);
  return out;
}

/** Field-group level difference between two documents. */
export function diffDocuments(before: TripDocument, after: TripDocument): Change[] {
  const changes: Change[] = [];
  const old = entries(before);
  const now = entries(after);
  for (const [key, [entity, id, next]] of now) {
    const prev = old.get(key)?.[2];
    if (!prev) {
      changes.push({ kind: 'created', entity, id, after: next });
      continue;
    }
    for (const [group, fields] of groupsOf(entity)) {
      const a = pick(prev, fields);
      const b = pick(next, fields);
      if (deepEqual(a, b)) continue;
      const beforeStamp = getStamp(entity, prev, group);
      changes.push({ kind: 'updated', entity, id, group, before: a, after: b, beforeStamp });
    }
  }
  for (const [key, [entity, id, prev]] of old) {
    if (!now.has(key)) changes.push({ kind: 'removed', entity, id, before: prev });
  }
  return changes;
}

/** Document content without revision metadata; used to compare states. */
export function contentKey(doc: TripDocument): string {
  const strip = (e: object) => {
    const { stamps: _stamps, stamp: _stamp, ...rest } = e as Record<string, unknown>;
    return rest;
  };
  const map = (r: Record<string, object>) =>
    Object.fromEntries(Object.entries(r).map(([k, v]) => [k, strip(v)]));
  return canonicalJson({
    brief: map(doc.brief),
    days: doc.days.map(strip),
    items: map(doc.items),
    legs: map(doc.legs),
    bookings: map(doc.bookings),
  });
}

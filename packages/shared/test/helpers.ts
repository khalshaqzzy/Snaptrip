import {
  applyOps,
  createTrip,
  type ApplyContext,
  type ApplyResult,
  type BriefKey,
  type BriefValues,
  type Change,
  type TripDocument,
  type TripOp,
} from '../src/index.js';

export const NOW = '2027-02-01T03:00:00Z';
let counter = 0;
export const newId = () => `gen-${++counter}`;

export function trip(brief: Partial<BriefValues> = {}, stated: BriefKey[] = []): TripDocument {
  return createTrip({
    id: 'trip-1',
    mutationId: 'create',
    newId,
    stated,
    brief: {
      dates: { startDate: '2027-02-12', endDate: '2027-02-15' },
      travelers: { adults: 2, children: 0, infants: 0 },
      timeZone: 'Asia/Makassar',
      ...brief,
    },
  });
}

export function ctx(doc: TripDocument, over: Partial<ApplyContext> = {}): ApplyContext {
  return { actor: 'user', mutationId: newId(), baseVersion: doc.version, now: NOW, newId, ...over };
}

export const agent = (turnId = 'turn-1', over: Partial<ApplyContext> = {}) =>
  ({ actor: 'agent', turnId, ...over }) satisfies Partial<ApplyContext>;

export function run(
  doc: TripDocument,
  ops: TripOp[],
  over: Partial<ApplyContext> = {},
): ApplyResult {
  return applyOps(doc, ops, ctx(doc, over));
}

export function applied(
  doc: TripDocument,
  ops: TripOp[],
  over: Partial<ApplyContext> = {},
): { doc: TripDocument; changes: Change[] } & Extract<ApplyResult, { status: 'applied' }> {
  const result = run(doc, ops, over);
  if (result.status !== 'applied') throw new Error(`Not applied: ${JSON.stringify(result)}`);
  return result;
}

export function stop(
  itemId: string,
  dayId: string | null,
  startTime?: string,
  durationMin = 60,
  extra: Partial<Extract<TripOp, { type: 'add_item' }>['item']> = {},
): TripOp {
  return {
    type: 'add_item',
    itemId,
    dayId,
    item: {
      type: 'activity',
      label: `Stop ${itemId}`,
      durationMin,
      ...(startTime && { startTime }),
      flexibility: 'flexible',
      ...extra,
    },
  };
}

export function booking(
  bookingId: string,
  amountIdr: number | null,
  itemIds: string[],
  extra: Partial<Extract<TripOp, { type: 'upsert_booking' }>['patch']> = {},
): TripOp[] {
  return [
    {
      type: 'upsert_booking',
      bookingId,
      patch: { title: `Booking ${bookingId}`, category: 'activity', amountIdr, ...extra },
    },
    ...itemIds.map((itemId): TripOp => ({
      type: 'link_booking',
      target: { kind: 'item', itemId },
      bookingId,
    })),
  ];
}

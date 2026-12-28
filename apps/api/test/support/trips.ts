import type { SnaptripDataProvider, TripDocument, TripOp } from '@snaptrip/shared';

let counter = 0;
export const newId = (prefix = 'c') => `${prefix}-${++counter}`;

export async function apply(
  provider: SnaptripDataProvider,
  trip: TripDocument,
  ops: TripOp[],
  clientMutationId = newId('m'),
): Promise<TripDocument> {
  const result = await provider.trips.applyOps({
    tripId: trip.id,
    clientMutationId,
    baseVersion: trip.version,
    ops,
  });
  if (result.status !== 'applied') throw new Error(JSON.stringify(result));
  return result.trip;
}

/** Four days in Bali for two, without stops. */
export async function plannedTrip(provider: SnaptripDataProvider): Promise<TripDocument> {
  const trip = await provider.trips.create({ clientMutationId: newId('t'), setup: null });
  return apply(provider, trip, [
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
}

export const stop = (trip: TripDocument, itemId: string, startTime = '10:00', day = 0): TripOp => ({
  type: 'add_item',
  itemId,
  dayId: trip.days[day]!.id,
  item: { type: 'activity', label: `Stop ${itemId}`, startTime, durationMin: 60 },
});

export const rename = (itemId: string, label: string): TripOp => ({
  type: 'update_item',
  itemId,
  patch: { label },
});

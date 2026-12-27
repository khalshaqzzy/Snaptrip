import { z } from 'zod';
import { IdSchema, IsoInstantSchema, LatLngSchema, TravelModeSchema } from './common.js';

// Session-only data. Google-derived values live here and must never reach persistent storage.

const MinuteOfDay = z.int().min(0).max(1440);
export const LivePlaceSchema = z.strictObject({
  displayName: z.string().nullable(),
  location: LatLngSchema.nullable(),
  /** Local opening periods; weekday 0 is Sunday. A close at or before open ends the next day. */
  openingPeriods: z
    .array(
      z.strictObject({ weekday: z.int().min(0).max(6), open: MinuteOfDay, close: MinuteOfDay }),
    )
    .nullable(),
  rating: z.number().nullable(),
  attribution: z.string(),
});
export type LivePlace = z.infer<typeof LivePlaceSchema>;

export const TransitStepSchema = z.strictObject({
  kind: z.enum(['walk', 'ride']),
  durationMin: z.number().min(0),
  line: z.string().nullable(),
  vehicle: z.string().nullable(),
  fromStop: z.string().nullable(),
  toStop: z.string().nullable(),
  headsign: z.string().nullable(),
  stopCount: z.int().min(0).nullable(),
  departureTime: IsoInstantSchema.nullable(),
  arrivalTime: IsoInstantSchema.nullable(),
});

export const LiveLegSchema = z.strictObject({
  mode: TravelModeSchema,
  status: z.enum(['ok', 'updating', 'unavailable', 'estimated']),
  durationMin: z.number().min(0).nullable(),
  distanceM: z.number().min(0).nullable(),
  polyline: z.string().nullable(),
  steps: z.array(TransitStepSchema),
  fare: z.strictObject({ amount: z.number(), currency: z.string() }).nullable(),
  /** Google requires a beta notice for walking, cycling and two-wheeler routes. */
  betaNotice: z.boolean(),
  /** Why live routing is unavailable, in traveler wording. */
  message: z.string().nullable(),
});
export type LiveLeg = z.infer<typeof LiveLegSchema>;

export const EphemeralLiveContextSchema = z.strictObject({
  now: IsoInstantSchema,
  places: z.record(z.string(), LivePlaceSchema),
  legs: z.record(IdSchema, LiveLegSchema),
  /** Days an active run is still building; their findings are held back. */
  checkingDayIds: z.array(IdSchema),
});
export type EphemeralLiveContext = z.infer<typeof EphemeralLiveContextSchema>;

export function emptyLiveContext(now: string): EphemeralLiveContext {
  return { now, places: {}, legs: {}, checkingDayIds: [] };
}

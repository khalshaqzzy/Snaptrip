import { z } from 'zod';

export const ID_PATTERN = /^[A-Za-z0-9_:.-]{1,120}$/;
export const IdSchema = z.string().regex(ID_PATTERN);
export const IsoDateSchema = z.iso.date();
export const IsoInstantSchema = z.iso.datetime({ offset: true });
export const LocalTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const IdrSchema = z.int().min(0).max(1_000_000_000_000);

const zoneCache = new Map<string, boolean>();
export function isTimeZone(zone: string): boolean {
  let valid = zoneCache.get(zone);
  if (valid === undefined) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone });
      valid = true;
    } catch {
      valid = false;
    }
    zoneCache.set(zone, valid);
  }
  return valid;
}
export const TimeZoneSchema = z.string().max(64).refine(isTimeZone, 'Unknown IANA time zone');

export const ActorSchema = z.enum(['user', 'agent', 'system']);
export type Actor = z.infer<typeof ActorSchema>;

export const FieldGroupSchema = z.enum(['money', 'time', 'position', 'text']);
export type FieldGroup = z.infer<typeof FieldGroupSchema>;

/** Last writer of one field group. `mutationId` lets undo find exactly what a mutation wrote. */
export const StampSchema = z.strictObject({
  rev: z.int().min(0),
  actor: ActorSchema,
  turnId: IdSchema.nullable(),
  mutationId: IdSchema,
});
export type Stamp = z.infer<typeof StampSchema>;

export const TravelModeSchema = z.enum([
  'DRIVE',
  'TRANSIT',
  'TWO_WHEELER',
  'WALK',
  'BICYCLE',
  'CUSTOM',
]);
export type TravelMode = z.infer<typeof TravelModeSchema>;
export const ModePreferenceSchema = z.enum([
  'AUTO',
  'DRIVE',
  'TRANSIT',
  'TWO_WHEELER',
  'WALK',
  'BICYCLE',
]);
export type ModePreference = z.infer<typeof ModePreferenceSchema>;

export const LatLngSchema = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type LatLng = z.infer<typeof LatLngSchema>;

export const ErrorCodeSchema = z.enum([
  'CONFLICT',
  'STALE',
  'NOT_FOUND',
  'GONE',
  'UNAUTHORIZED',
  'RATE_LIMITED',
  'UPSTREAM_DEGRADED',
  'VALIDATION',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ApiErrorSchema = z.strictObject({
  code: ErrorCodeSchema,
  message: z.string(),
  retryAfterMs: z.int().min(0).optional(),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export class SnaptripError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
    /** How long to wait before asking again, when the server said so. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'SnaptripError';
  }
}

/** Exhaustiveness guard. */
export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
}

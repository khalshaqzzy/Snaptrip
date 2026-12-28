import { z } from 'zod';
import { IdrSchema, LocalTimeSchema, TimeZoneSchema, TravelModeSchema } from './common.js';
import { SlugSchema } from './social.js';
import { BookingCategorySchema, ItemTypeSchema } from './trip.js';

// Source format of content/blueprints/<slug>.json: team-authored text and rough estimates only.
// Coordinates, opening hours and anything else from Google are not part of it.

const Label = z.string().trim().min(1).max(200);

export const BlueprintPhotoSchema = z.strictObject({
  /** File name without extension under `/uploads/seed/<slug>/`. */
  file: z.string().regex(/^[a-z0-9-]+$/),
  caption: z.string().max(300),
});

export const BlueprintSchema = z.strictObject({
  slug: SlugSchema,
  title: Label,
  region: z.enum(['indonesia', 'global']),
  destinations: z.array(Label).min(1).max(4),
  timeZone: TimeZoneSchema,
  tags: z
    .array(z.string().regex(/^[a-z][a-z ]*$/))
    .min(1)
    .max(4),
  /** Rough cost for one person in a party of two, without the trip to the destination. */
  perPersonIdr: IdrSchema,
  byCategory: z.partialRecord(BookingCategorySchema, IdrSchema),
  cover: BlueprintPhotoSchema.nullable(),
  days: z
    .array(
      z.strictObject({
        title: Label.nullable().default(null),
        /** How this day gets around; `CUSTOM` is a boat or a private driver. */
        mode: TravelModeSchema.default('DRIVE'),
        stops: z
          .array(
            z.strictObject({
              /** Stable within the blueprint, such as `uluwatu`. */
              key: z.string().regex(/^[a-z0-9-]+$/),
              type: ItemTypeSchema.exclude(['note', 'flight']),
              label: Label,
              startTime: LocalTimeSchema.nullable(),
              durationMin: z.int().min(15).max(900).nullable(),
              photo: BlueprintPhotoSchema.nullable(),
            }),
          )
          .min(1)
          .max(10),
      }),
    )
    .min(1)
    .max(14),
});
export type Blueprint = z.infer<typeof BlueprintSchema>;

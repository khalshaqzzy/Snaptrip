import type { EphemeralLiveContext, LiveLeg } from './live.js';
import { deriveLegs } from './schedule.js';
import type { References } from './sse.js';
import { legTiming } from './transport.js';
import type { TripDocument } from './trip.js';

type Time = References['times'][number];

/** The days whose rides a time is about. */
export const daysOfTime = (
  doc: TripDocument,
  { rides }: Pick<Time, 'rides'>,
): TripDocument['days'] => {
  if (rides.of === 'trip') return doc.days;
  if (rides.of === 'day') return doc.days.slice(rides.day - 1, rides.day);
  return doc.days.filter((day) =>
    deriveLegs(doc, day).some((l) => l.from.id === rides.fromItemId && l.to.id === rides.toItemId),
  );
};

/** Minutes of these rides together; null as soon as one of them is not known. */
export function minutesOf(
  doc: TripDocument,
  time: Pick<Time, 'rides' | 'mode'>,
  legs: Record<string, LiveLeg>,
  now: string,
): { minutes: number | null; betaNotice: boolean } {
  const { rides, mode } = time;
  const wanted = daysOfTime(doc, time)
    .flatMap((day) => deriveLegs(doc, day))
    .filter(
      (l) => rides.of !== 'ride' || (l.from.id === rides.fromItemId && l.to.id === rides.toItemId),
    );
  const live: EphemeralLiveContext = { now, places: {}, legs, checkingDayIds: [] };
  let minutes: number | null = wanted.length || rides.of !== 'ride' ? 0 : null;
  for (const leg of wanted) {
    // Minutes that were typed in belong to the way that is planned.
    const { travelMin } = legTiming(mode ? { ...leg, override: null } : leg, live);
    minutes = travelMin === null || minutes === null ? null : minutes + travelMin;
  }
  return { minutes, betaNotice: wanted.some((leg) => legs[leg.id]?.betaNotice) };
}

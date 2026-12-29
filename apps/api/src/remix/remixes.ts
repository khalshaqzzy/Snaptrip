import {
  forkStory,
  remixDiff,
  restoreStopOps,
  stopTimes,
  zoneForCity,
  type MutationResult,
  type RemixDiff,
  type RemixSetup,
  type Run,
} from '@snaptrip/shared';
import { notFound } from '../core/errors.js';
import type { Runtime } from '../core/runtime.js';
import type { Unit, Units } from '../core/unit.js';
import type { Runs } from '../runs/runs.js';
import type { Stories } from '../stories/stories.js';
import { toMutationResult, type StoredTrip, type TripStore } from '../trips/trip-store.js';

/** Trips made from the story of another one. */
export class Remixes {
  constructor(
    private readonly units: Units,
    private readonly runtime: Runtime,
    private readonly store: TripStore,
    private readonly runs: Runs,
    private readonly stories: Stories,
  ) {}

  async start(
    userId: string,
    requestId: string,
    request: { slug: string; setup: RemixSetup },
  ): Promise<{ trip: StoredTrip; run: Run }> {
    return this.units.run((unit) => this.begin(unit, userId, requestId, request));
  }

  /** The copy and the run that adapts it, or the ones this request made before. */
  async begin(
    unit: Unit,
    userId: string,
    requestId: string,
    { slug, setup }: { slug: string; setup: RemixSetup },
  ): Promise<{ trip: StoredTrip; run: Run }> {
    const known = await this.store.byRequest(unit.tx, userId, requestId);
    const trip = known ?? (await this.copy(unit, userId, requestId, slug, setup));
    const run = await this.runs.begin(unit, trip, {
      requestId,
      // Without the title: someone else wrote it, and this is read as the traveler's own message.
      prompt: setup.note.trim() || 'Adapt this trip for my dates and budget',
      kind: 'remix',
    });
    return { trip, run };
  }

  private async copy(
    unit: Unit,
    userId: string,
    requestId: string,
    slug: string,
    setup: RemixSetup,
  ): Promise<StoredTrip> {
    const { story } = await this.stories.published(slug, unit.tx);
    const timeZone = zoneForCity(story.destinations[0]);
    return this.store.create(unit.tx, userId, requestId, (tripId) => {
      const doc = forkStory(story, setup, {
        tripId,
        mutationId: requestId,
        newId: () => this.runtime.id('item'),
        now: this.runtime.iso(),
        ...(timeZone && { timeZone }),
      });
      const originals = Object.fromEntries(Object.values(doc.items).map((i) => [i.id, i.label]));
      const source = { slug, title: story.title, costs: story.costSummary };
      return { doc, remix: { originals, times: stopTimes(doc), checked: [], reasons: {}, source } };
    });
  }

  /** What became of each stop of the original. Empty for a trip that was not copied. */
  async diff(userId: string, tripId: string): Promise<RemixDiff> {
    const { doc, remix } = await this.store.owned(userId, tripId);
    if (!remix) return remixDiff(doc, null, false);
    return remixDiff(doc, remix, (await this.runs.active(userId, tripId)) !== null);
  }

  /** Puts a stop back as the original had it. */
  async restore(
    userId: string,
    input: { tripId: string; itemId: string; clientMutationId: string },
  ): Promise<MutationResult> {
    return this.units.run(async ({ tx }) => {
      const trip = await this.store.lock(tx, userId, input.tripId);
      const originals = new Map(Object.entries(trip.remix?.originals ?? {}));
      const original = originals.get(input.itemId);
      if (!original) throw notFound('This stop of the original');
      const applied = await this.store.apply(
        tx,
        trip,
        restoreStopOps(trip.doc, input.itemId, original, trip.remix?.times?.[input.itemId]),
        { actor: 'user', mutationId: input.clientMutationId, baseVersion: trip.doc.version },
      );
      return toMutationResult(trip, applied);
    });
  }
}

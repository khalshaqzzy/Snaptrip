import { forkStory, zoneForCity, type RemixSetup, type Run } from '@snaptrip/shared';
import type { Runtime } from '../core/runtime.js';
import type { Unit, Units } from '../core/unit.js';
import type { Runs } from '../runs/runs.js';
import type { Stories } from '../stories/stories.js';
import type { StoredTrip, TripStore } from '../trips/trip-store.js';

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
      prompt: setup.note.trim() || `Adapt “${trip.doc.brief.title.value}” for my dates and budget`,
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
    const { trip } = await this.store.create(unit.tx, userId, requestId, (tripId) => {
      const doc = forkStory(story, setup, {
        tripId,
        mutationId: requestId,
        newId: () => this.runtime.id('item'),
        now: this.runtime.iso(),
        ...(timeZone && { timeZone }),
      });
      const originals = Object.fromEntries(Object.values(doc.items).map((i) => [i.id, i.label]));
      const source = { slug, title: story.title, costs: story.costSummary };
      return { doc, remix: { originals, checked: [], reasons: {}, source } };
    });
    return trip;
  }
}

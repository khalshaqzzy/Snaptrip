import { SnaptripError } from '@snaptrip/shared';
import type { Stays } from '../agent/stays.js';
import type { Approvals } from '../approvals/approvals.js';
import { HOUR_MS } from '../core/runtime.js';
import type { Limits } from '../core/limits.js';
import type { Intents } from '../intents/intents.js';
import type { Photos } from '../media/photos.js';
import type { Feed } from '../feed/feed.js';
import type { Publications } from '../publish/publications.js';
import type { Proofs } from '../proofs/proofs.js';
import type { Remixes } from '../remix/remixes.js';
import type { Flights } from '../kiwi/flights.js';
import type { Handoff } from '../handoff/handoff.js';
import type { LiveContexts } from '../maps/live-contexts.js';
import type { Places } from '../maps/places.js';
import type { TripStore } from '../trips/trip-store.js';
import type { RideTimes } from '../runs/ride-times.js';
import type { Runs } from '../runs/runs.js';
import type { Stories } from '../stories/stories.js';
import type { Trips } from '../trips/trips.js';
import type { Handlers } from './router.js';

export interface Services {
  limits: Limits;
  intents: Intents;
  trips: Trips;
  runs: Runs;
  rideTimes: RideTimes;
  approvals: Approvals;
  stories: Stories;
  publications: Publications;
  remixes: Remixes;
  feed: Feed;
  store: TripStore;
  flights: Flights;
  handoff: Handoff;
  live: LiveContexts;
  places: Places;
  stays: Stays;
  proofs: Proofs;
  photos: Photos;
}

/** What each endpoint of the registry does. Signing in is added where the response is at hand. */
export function createHandlers(s: Services): Omit<Handlers, 'session'> {
  return {
    intents: {
      create: ({ action }, caller) => {
        s.limits.take(`intents:${caller.limitKey}`, { max: 200, perMs: HOUR_MS });
        return s.intents.create(action);
      },
      get: ({ intentId }, caller) => s.intents.get(intentId, caller.session?.userId ?? null),
      claim: ({ intentId }, { userId }) => s.intents.claim(intentId, userId),
    },
    trips: {
      list: (_input, { userId }) => s.trips.list(userId),
      get: ({ tripId }, { userId }) => s.trips.get(userId, tripId),
      create: ({ clientMutationId, setup }, { userId }) => {
        s.limits.take(`trips:${userId}`, { max: 60, perMs: HOUR_MS });
        return s.trips.create(userId, clientMutationId, setup);
      },
      delete: async ({ tripId }, { userId }) => {
        await s.trips.remove(userId, tripId);
        return {};
      },
      applyOps: (input, { userId }) => s.trips.edit(userId, input),
      undoTurn: ({ tripId, turnId, clientMutationId }, { userId }) =>
        s.trips.undo(userId, tripId, { kind: 'turn', turnId }, clientMutationId),
      undoMutation: ({ tripId, mutationId, clientMutationId }, { userId }) =>
        s.trips.undo(userId, tripId, { kind: 'mutation', mutationId }, clientMutationId),
      wishes: ({ tripId }, { userId }) => s.trips.wishes(userId, tripId),
      forgetWish: ({ tripId, wishId }, { userId }) => s.trips.forgetWish(userId, tripId, wishId),
      getLiveContext: async ({ tripId }, { userId }) => {
        const { doc } = await s.store.owned(userId, tripId);
        // Dragging stops for a minute is fine. A script is not.
        s.limits.take(`live:${userId}`, { max: 600, perMs: HOUR_MS });
        return s.live.of(doc, { for: userId, checkingDayIds: await s.runs.building(doc) });
      },
    },
    runs: {
      active: ({ tripId }, { userId }) => s.runs.active(userId, tripId),
      list: ({ tripId }, { userId }) => s.runs.list(userId, tripId),
      start: ({ tripId, clientRequestId, prompt, scope }, { userId }) =>
        s.runs.start(userId, tripId, { requestId: clientRequestId, prompt, scope }),
      stop: ({ runId }, { userId }) => s.runs.stop(userId, runId),
      stopAndSend: ({ runId, clientRequestId, prompt, scope }, { userId }) =>
        s.runs.stopAndSend(userId, runId, { requestId: clientRequestId, prompt, scope }),
      steer: ({ runId, clientRequestId, prompt, scope }, { userId }) =>
        s.runs.steer(userId, runId, { requestId: clientRequestId, prompt, scope }),
      resume: ({ runId }, { userId }) => s.runs.resume(userId, runId),
      rideTime: ({ runId, refId }, { userId }) => {
        s.limits.take(`live:${userId}`, { max: 600, perMs: HOUR_MS });
        return s.rideTimes.fill(userId, runId, refId);
      },
    },
    approvals: {
      list: ({ tripId }, { userId }) => s.approvals.list(userId, tripId),
      approve: ({ approvalId }, { userId }) => s.approvals.approve(userId, approvalId),
      reject: ({ approvalId }, { userId }) => s.approvals.reject(userId, approvalId),
      adapt: ({ approvalId }, { userId }) => s.runs.adapt(userId, approvalId),
    },
    travel: {
      searchFlights: ({ tripId }, { userId }) => {
        s.limits.take(`flights:${userId}`, { max: 60, perMs: HOUR_MS });
        return s.flights.search(userId, tripId);
      },
      routeLeg: async ({ tripId, fromItemId, toItemId, mode }, { userId }) => {
        const { doc } = await s.store.owned(userId, tripId);
        s.limits.take(`live:${userId}`, { max: 600, perMs: HOUR_MS });
        return s.live.leg(doc, fromItemId, toItemId, mode, userId);
      },
      compareStays: ({ tripId, itemId }, { userId }) => {
        s.limits.take(`stays:${userId}`, { max: 60, perMs: HOUR_MS });
        return s.stays.compare(userId, tripId, itemId);
      },
      lookupPlaces: async ({ tripId, query }, { userId }) => {
        const { doc } = await s.store.owned(userId, tripId);
        s.limits.take(`places:${userId}`, { max: 120, perMs: HOUR_MS });
        const found = await s.places.search(query, await s.places.around(doc));
        if (found.ok) return found.value;
        throw new SnaptripError('UPSTREAM_DEGRADED', 'Places cannot be searched right now');
      },
    },
    handoff: {
      links: ({ tripId, itemId }, { userId }) => s.handoff.links(userId, tripId, itemId),
      opened: ({ tripId, itemId, ota }, { userId }) =>
        s.handoff.opened(userId, tripId, itemId, ota),
      pending: ({ tripId }, { userId }) => s.handoff.pending(userId, tripId),
      close: ({ checkId, outcome }, { userId }) => s.handoff.close(userId, checkId, outcome),
    },
    proofs: {
      upload: ({ tripId, fileName, bytes }, { userId }) => {
        s.limits.take(`files:${userId}`, { max: 60, perMs: HOUR_MS });
        return s.proofs.upload(userId, tripId, fileName, bytes);
      },
      list: ({ tripId }, { userId }) => s.proofs.list(userId, tripId),
      confirm: (input, { userId }) => s.proofs.confirm(userId, input),
      discard: ({ proofId }, { userId }) => s.proofs.discard(userId, proofId),
      file: ({ proofId }, { userId }) => s.proofs.file(userId, proofId),
      remove: async ({ proofId }, { userId }) => ({ trip: await s.proofs.remove(userId, proofId) }),
    },
    photos: {
      list: ({ tripId }, { userId }) => s.photos.list(userId, tripId),
      upload: ({ tripId, fileName, bytes }, { userId }) => {
        s.limits.take(`photos:${userId}`, { max: 120, perMs: HOUR_MS });
        return s.photos.upload(userId, tripId, fileName, bytes);
      },
      update: ({ photoId, ...change }, { userId }) => s.photos.update(userId, photoId, change),
      remove: async ({ photoId }, { userId }) => {
        await s.photos.remove(userId, photoId);
        return {};
      },
      restore: ({ photoId }, { userId }) => s.photos.restore(userId, photoId),
    },
    feed: {
      list: ({ filters, cursor }, caller) =>
        s.feed.list(filters, cursor, caller.session?.userId ?? null),
      saved: (_input, { userId }) => s.feed.saved(userId),
      save: async ({ slug }, { userId }) => {
        await s.stories.save(userId, slug);
        return {};
      },
      unsave: async ({ slug }, { userId }) => {
        await s.stories.unsave(userId, slug);
        return {};
      },
    },
    stories: {
      get: async ({ slug }, caller) => {
        const { story, ownerId } = await s.stories.published(slug);
        return { story, isOwner: ownerId !== null && ownerId === caller.session?.userId };
      },
      preview: (input, { userId }) => s.publications.preview(userId, input),
      publish: (input, { userId }) => {
        s.limits.take(`publish:${userId}`, { max: 20, perMs: HOUR_MS });
        return s.publications.publish(userId, input);
      },
      publication: ({ tripId }, { userId }) => s.publications.state(userId, tripId),
      unpublish: async ({ slug }, { userId }) => {
        await s.stories.unpublish(userId, slug);
        return {};
      },
      report: async ({ slug, reason }, caller) => {
        s.limits.take(`reports:${caller.limitKey}`, { max: 10, perMs: HOUR_MS });
        await s.stories.report(slug, reason);
        return {};
      },
      hide: async ({ slug }) => {
        await s.stories.hide(slug);
        return {};
      },
    },
    remix: {
      start: async ({ clientRequestId, ...request }, { userId }) => {
        const { trip, run } = await s.remixes.start(userId, clientRequestId, request);
        return { trip: trip.doc, run };
      },
      diff: ({ tripId }, { userId }) => s.remixes.diff(userId, tripId),
      restore: (input, { userId }) => s.remixes.restore(userId, input),
    },
  };
}

import { SnaptripError } from '@snaptrip/shared';
import type { Approvals } from '../approvals/approvals.js';
import { HOUR_MS } from '../core/runtime.js';
import type { Limits } from '../core/limits.js';
import type { Units } from '../core/unit.js';
import type { Intents } from '../intents/intents.js';
import type { Remixes } from '../remix/remixes.js';
import type { Runs } from '../runs/runs.js';
import type { Stories } from '../stories/stories.js';
import type { Trips } from '../trips/trips.js';
import type { Handlers } from './router.js';

export interface Services {
  units: Units;
  limits: Limits;
  intents: Intents;
  trips: Trips;
  runs: Runs;
  approvals: Approvals;
  stories: Stories;
  remixes: Remixes;
}

const later = (): never => {
  throw new SnaptripError('UPSTREAM_DEGRADED', 'This part of Snaptrip is not available yet');
};

/** What each endpoint of the registry does. Signing in is added where the response is at hand. */
export function createHandlers(s: Services): Omit<Handlers, 'session'> {
  return {
    intents: {
      create: ({ action }, caller) => {
        s.limits.take(`intents:${caller.limitKey}`, { max: 30, perMs: HOUR_MS });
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
        await s.runs.stopFor(userId, tripId);
        await s.units.run(({ tx }) => s.trips.remove(tx, userId, tripId));
        return {};
      },
      applyOps: (input, { userId }) => s.trips.edit(userId, input),
      undoTurn: ({ tripId, turnId, clientMutationId }, { userId }) =>
        s.trips.undo(userId, tripId, { kind: 'turn', turnId }, clientMutationId),
      undoMutation: ({ tripId, mutationId, clientMutationId }, { userId }) =>
        s.trips.undo(userId, tripId, { kind: 'mutation', mutationId }, clientMutationId),
      getLiveContext: later,
    },
    runs: {
      active: ({ tripId }, { userId }) => s.runs.active(userId, tripId),
      list: ({ tripId }, { userId }) => s.runs.list(userId, tripId),
      start: ({ tripId, clientRequestId, prompt, scope }, { userId }) =>
        s.runs.start(userId, tripId, { requestId: clientRequestId, prompt, scope }),
      stop: ({ runId }, { userId }) => s.runs.stop(userId, runId),
      stopAndSend: ({ runId, clientRequestId, prompt, scope }, { userId }) =>
        s.runs.stopAndSend(userId, runId, { requestId: clientRequestId, prompt, scope }),
      resume: ({ runId }, { userId }) => s.runs.resume(userId, runId),
    },
    approvals: {
      list: ({ tripId }, { userId }) => s.approvals.list(userId, tripId),
      approve: ({ approvalId }, { userId }) => s.approvals.approve(userId, approvalId),
      reject: ({ approvalId }, { userId }) => s.approvals.reject(userId, approvalId),
      adapt: ({ approvalId }, { userId }) => s.runs.adapt(userId, approvalId),
    },
    travel: { searchFlights: later, routeLeg: later, compareStays: later, lookupPlaces: later },
    handoff: { links: later, opened: later, pending: later, close: later },
    proofs: {
      upload: later,
      list: later,
      confirm: later,
      discard: later,
      file: later,
      remove: later,
    },
    photos: { list: later, upload: later, update: later, remove: later, restore: later },
    feed: {
      list: later,
      saved: later,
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
      preview: later,
      publish: later,
      publication: later,
      unpublish: later,
      report: later,
      hide: later,
    },
    remix: {
      start: async ({ clientRequestId, ...request }, { userId }) => {
        const { trip, run } = await s.remixes.start(userId, clientRequestId, request);
        return { trip: trip.doc, run };
      },
      diff: later,
      restore: later,
    },
  };
}

import type { TripSetup } from '@snaptrip/shared';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { useNavigate } from 'react-router';
import { askAfterRefusal, intentText, useGate } from '../../app/session.js';
import { data, errorCode, newId, queryClient } from '../../lib/data/client.js';

interface Request {
  prompt: string;
  /** Facts the traveler chose field by field, or null when the prompt is all there is. */
  setup: TripSetup | null;
}

/** Makes a trip, starts planning it and opens it. A guest signs in first and loses nothing. */
export function useStartTrip({
  returnTo,
  onStarted,
  onLeave,
}: {
  returnTo: string;
  onStarted: () => void;
  /** The page goes to Google first and comes back to the finished trip. */
  onLeave?: () => void;
}) {
  const gate = useGate();
  const navigate = useNavigate();
  // The same ids for the same request, so a second try after an error cannot make a second trip or run.
  const attempt = useRef({ key: '', id: '' });
  const start = useMutation({
    mutationFn: async ({ prompt, setup }: Request) => {
      const key = JSON.stringify([prompt, setup]);
      if (attempt.current.key !== key) attempt.current = { key, id: newId('trip') };
      const trip = await data().trips.create({ clientMutationId: attempt.current.id, setup });
      await data().runs.start({
        tripId: trip.id,
        clientRequestId: attempt.current.id,
        prompt,
        scope: null,
      });
      return trip;
    },
    onSuccess: async (trip, { prompt }) => {
      attempt.current = { key: '', id: '' };
      // The trip opens with what is known, instead of an empty page that asks for it again.
      queryClient.setQueryData(['trip', trip.id], trip);
      void queryClient.invalidateQueries({ queryKey: ['trips'] });
      await navigate(`/trip/${trip.id}`, {
        viewTransition: true,
        state: { prompt },
        // The form did its work. Going back to it would look as if the trip was lost.
        replace: returnTo === '/new',
      });
      onStarted();
    },
  });
  return {
    busy: start.isPending || start.isSuccess,
    error: errorCode(start.error) === 'UNAUTHORIZED' ? null : start.error,
    start: (request: Request) => {
      if (start.isPending) return;
      const wish = {
        ...intentText('plan_prompt'),
        action: { kind: 'plan_prompt' as const, ...request },
        returnTo,
        ...(onLeave && { onLeave }),
      };
      gate(wish, () => start.mutate(request, { onError: (error) => askAfterRefusal(error, wish) }));
    },
  };
}

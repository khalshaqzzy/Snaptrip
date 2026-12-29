import type { TripSetup } from '@snaptrip/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { askAfterRefusal, intentText, useGate } from '../../app/session.js';
import {
  data,
  errorCode,
  errorSentence,
  newId,
  persist,
  queryClient,
} from '../../lib/data/client.js';
import { toast } from '../../ui/toast.js';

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
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  const start = useMutation({
    mutationFn: async ({ prompt, setup }: Request) => {
      const key = JSON.stringify([prompt, setup]);
      if (attempt.current.key !== key) attempt.current = { key, id: newId('trip') };
      const { id } = attempt.current;
      const trip = await persist(() => data().trips.create({ clientMutationId: id, setup }));
      try {
        await persist(() =>
          data().runs.start({ tripId: trip.id, clientRequestId: id, prompt, scope: null }),
        );
      } catch (error) {
        // The trip is made. With Koper away it can still be planned by hand, so it opens anyway.
        const code = errorCode(error);
        if (code === null || code === 'UNAUTHORIZED') throw error;
        return { trip, refused: error };
      }
      return { trip, refused: null };
    },
    onSuccess: async ({ trip, refused }, { prompt }) => {
      attempt.current = { key: '', id: '' };
      // The trip opens with what is known, instead of an empty page that asks for it again.
      queryClient.setQueryData(['trip', trip.id], trip);
      void queryClient.invalidateQueries({ queryKey: ['trips'] });
      if (!here.current) {
        // The traveler went on to another page meanwhile, and is not pulled away from it.
        toast({
          message: refused ? 'Your trip is in My trips' : 'Your trip is being planned',
          action: { label: 'Open', run: () => void navigate(`/trip/${trip.id}`) },
        });
        return onStarted();
      }
      if (refused) (await import('../trip/runs.js')).startedWithout(trip.id, prompt, refused);
      await navigate(`/trip/${trip.id}`, {
        viewTransition: true,
        ...(!refused && { state: { prompt } }),
        // The form did its work. Going back to it would look as if the trip was lost.
        replace: returnTo === '/new',
      });
      onStarted();
    },
    onError: (error) => {
      if (here.current) return;
      toast({ message: `Your trip was not started. ${errorSentence(error)}`, tone: 'problem' });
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

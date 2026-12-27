import { useQuery } from '@tanstack/react-query';
import { useSession } from '../../app/session.js';
import { data } from '../../lib/data/client.js';

export function useTrips() {
  const { data: session } = useSession();
  return useQuery({
    queryKey: ['trips'],
    queryFn: () => data().trips.list({}),
    enabled: Boolean(session),
    // A trip that is being planned changes its card while you watch.
    refetchInterval: (query) =>
      query.state.data?.some((t) => t.attention === 'building') ? 3000 : false,
    refetchOnMount: 'always',
  });
}

export function useSaved() {
  const { data: session } = useSession();
  return useQuery({
    queryKey: ['saves'],
    queryFn: () => data().feed.saved({}),
    enabled: Boolean(session),
  });
}

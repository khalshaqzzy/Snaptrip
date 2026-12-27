import type { FeedEntry, FeedFilters } from '@snaptrip/shared';
import { useInfiniteQuery, useMutation, type InfiniteData } from '@tanstack/react-query';
import { intentText, useGate } from '../../app/session.js';
import { data, errorText, queryClient } from '../../lib/data/client.js';
import { toast } from '../../ui/toast.js';

type Page = { entries: FeedEntry[]; nextCursor: string | null };

export function useFeed(filters: FeedFilters) {
  return useInfiniteQuery({
    queryKey: ['feed', filters],
    queryFn: ({ pageParam }) => data().feed.list({ filters, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

function markSaved(slug: string, saved: boolean) {
  queryClient.setQueriesData<InfiniteData<Page>>({ queryKey: ['feed'] }, (old) =>
    old
      ? {
          ...old,
          pages: old.pages.map((p) => ({
            ...p,
            entries: p.entries.map((e) => (e.slug === slug ? { ...e, saved } : e)),
          })),
        }
      : old,
  );
}

/** Saves or unsaves a story. The change shows at once and rolls back if it fails. */
export function useSave() {
  const gate = useGate();
  const change = useMutation({
    mutationFn: ({ slug, saved }: { slug: string; saved: boolean }) =>
      saved ? data().feed.save({ slug }) : data().feed.unsave({ slug }),
    onMutate: ({ slug, saved }) => markSaved(slug, saved),
    onSuccess: (_, { slug, saved }) => {
      void queryClient.invalidateQueries({ queryKey: ['saves'] });
      toast({
        key: 'save',
        message: saved ? 'Saved' : 'Removed from saved',
        action: { label: 'Undo', run: () => change.mutate({ slug, saved: !saved }) },
      });
    },
    onError: (error, { slug, saved }) => {
      markSaved(slug, !saved);
      toast({ message: errorText(error), tone: 'problem' });
    },
  });
  return (slug: string, saved: boolean) =>
    gate(
      {
        ...intentText('save'),
        action: { kind: 'save', slug },
        returnTo: location.pathname + location.search,
      },
      () => change.mutate({ slug, saved }),
    );
}

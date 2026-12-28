import type { FeedEntry, FeedFilters, StoryPhoto } from '@snaptrip/shared';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useMutationState,
  useQuery,
  type InfiniteData,
} from '@tanstack/react-query';
import { useMemo } from 'react';
import { askAfterRefusal, intentText, useGate } from '../../app/session.js';
import { data, errorText, persist, queryClient } from '../../lib/data/client.js';
import { toast } from '../../ui/toast.js';
import { useSaved } from '../account/queries.js';

type Page = { entries: FeedEntry[]; nextCursor: string | null };

export const storyQuery = (slug: string) => ({
  queryKey: ['story', slug],
  queryFn: () => data().stories.get({ slug }),
});

/** Fetches a story before its page opens, but never makes a slow connection wait for it. */
export const warmStory = (slug: string) =>
  queryClient.getQueryData(['story', slug]) === undefined
    ? Promise.race([
        queryClient.prefetchQuery({ ...storyQuery(slug), staleTime: 60_000 }),
        new Promise((done) => setTimeout(done, 600)),
      ])
    : undefined;

export function useFeed(filters: FeedFilters) {
  return useInfiniteQuery({
    queryKey: ['feed', filters],
    queryFn: ({ pageParam }) => data().feed.list({ filters, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });
}

const isPhotoOf = (destination: string) => (e: FeedEntry) =>
  e.provenance === 'curated' &&
  e.cover !== null &&
  !e.cover.aiIllustration &&
  e.destinations.includes(destination);

/**
 * A curated photo of a place, so a private plan shows where it goes. undefined while it is looked
 * for, null when there is none.
 */
export function usePlacePhoto(destination: string | undefined) {
  const { data: photo } = useQuery({
    queryKey: ['place-photo', destination],
    enabled: destination !== undefined,
    staleTime: Infinity,
    retry: false,
    // Most places were on a page before, and then their photo is here at once.
    initialData: () =>
      destination === undefined
        ? undefined
        : queryClient
            .getQueriesData<InfiniteData<Page>>({ queryKey: ['feed'] })
            .flatMap(([, feed]) => feed?.pages.flatMap((p) => p.entries) ?? [])
            .find(isPhotoOf(destination))?.cover,
    queryFn: async (): Promise<StoryPhoto | null> => {
      const { entries } = await data().feed.list({
        filters: { destination: destination!, sort: 'featured' },
        cursor: null,
      });
      return entries.find(isPhotoOf(destination!))?.cover ?? null;
    },
  });
  return destination === undefined ? null : photo;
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

/** Whether a story is saved, counting a change that is still on its way. */
export function useIsSaved(slug: string): boolean {
  const known = useSaved().data?.some((s) => s.slug === slug) ?? false;
  const going = useMutationState({
    filters: { mutationKey: ['save'], status: 'pending' },
    select: (m) => m.state.variables as { slug: string; saved: boolean },
  }).findLast((v) => v.slug === slug);
  return going?.saved ?? known;
}

/** Saves or unsaves a story. The change shows at once and rolls back if it fails. */
export function useSave() {
  const gate = useGate();
  const change = useMutation({
    mutationKey: ['save'],
    // One after the other, or the first press could arrive last and win.
    scope: { id: 'save' },
    mutationFn: ({ slug, saved }: { slug: string; saved: boolean }) =>
      persist(() => (saved ? data().feed.save({ slug }) : data().feed.unsave({ slug }))),
    onMutate: ({ slug, saved }) => markSaved(slug, saved),
    onSuccess: (_, { slug, saved }) => {
      toast({
        key: 'save',
        message: saved ? 'Saved' : 'Removed from saved',
        action: { label: 'Undo', run: () => change.mutate({ slug, saved: !saved }) },
      });
      return queryClient.invalidateQueries({ queryKey: ['saves'] });
    },
    onError: (error, { slug, saved }) => {
      markSaved(slug, !saved);
      if (!askAfterRefusal(error, saveRequest(slug))) {
        toast({ message: errorText(error), tone: 'problem' });
      }
    },
  });
  return (slug: string, saved: boolean) =>
    gate(saveRequest(slug), () => change.mutate({ slug, saved }));
}
const saveRequest = (slug: string) => ({
  ...intentText('save'),
  action: { kind: 'save' as const, slug },
  returnTo: location.pathname + location.search,
});

/** Places with a curated trip and a photo, best first. */
export function usePopularPlaces(): { name: string; photo: StoryPhoto }[] | undefined {
  const { data: feed } = useFeed({ sort: 'featured' });
  return useMemo(() => {
    const places = new Map<string, StoryPhoto>();
    for (const e of feed?.pages.flatMap((p) => p.entries) ?? []) {
      const name = e.destinations[0]!;
      const usable = e.provenance === 'curated' && e.cover && !e.cover.aiIllustration;
      if (usable && !places.has(name)) places.set(name, e.cover!);
    }
    return feed && [...places].map(([name, photo]) => ({ name, photo }));
  }, [feed]);
}

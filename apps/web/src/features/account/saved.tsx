import { BookmarkSimpleIcon } from '@phosphor-icons/react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { data, errorSentence, errorText } from '../../lib/data/client.js';
import { useTitle } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { EmptyState, LoadFailed } from '../../ui/feedback.js';
import { Koper } from '../../ui/koper.js';
import { CardSkeleton, TripCard } from '../explore/cards.js';
import { useSave } from '../explore/queries.js';
import { SignedInOnly } from './gate.js';
import { useSaved } from './queries.js';
import { useEffect, useState } from 'react';
import { RemixSetup } from '../remix/setup.js';
import type { PublicStorySnapshot } from '@snaptrip/shared';
import { toast } from '../../ui/toast.js';

export default function SavedPage() {
  useTitle('Saved trips');
  return (
    <div className="page pt-4 md:pt-7">
      <h1 id="saved" tabIndex={-1} className="display w-fit text-3xl focus:outline-none">
        Saved trips
      </h1>
      <SignedInOnly
        title="Sign in to see saved trips"
        text="Trips you save while exploring are kept here."
      >
        <Saved />
      </SignedInOnly>
    </div>
  );
}

const grid = 'mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4 lg:gap-3.5';

function Saved() {
  const saved = useSaved();
  const save = useSave();
  const client = useQueryClient();
  const [story, setStory] = useState<PublicStorySnapshot | null>(null);
  const [open, setOpen] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  // A removed card takes the focus with it, so the page heading catches it.
  const count = saved.data?.length;
  useEffect(() => {
    if (document.activeElement === document.body) {
      document.getElementById('saved')?.focus({ preventScroll: true });
    }
  }, [count]);
  const plan = async (slug: string) => {
    if (opening) return;
    setOpening(slug);
    try {
      const result = await client.fetchQuery({
        queryKey: ['story', slug],
        queryFn: () => data().stories.get({ slug }),
      });
      setStory(result.story);
      setOpen(true);
    } catch (error) {
      toast({ message: errorText(error), tone: 'problem' });
    } finally {
      setOpening(null);
    }
  };

  if (saved.isPending) {
    return (
      <div className={grid} role="status" aria-label="Loading saved trips">
        {[0, 1, 2, 3].map((i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    );
  }
  if (saved.isError) {
    return (
      <div className="mt-4">
        <LoadFailed
          what="Saved trips"
          message={errorSentence(saved.error)}
          onRetry={() => void saved.refetch()}
        />
      </div>
    );
  }
  if (!saved.data.length) {
    return (
      <EmptyState
        art={<Koper className="size-16" />}
        title="Nothing saved yet"
        action={
          <Button asChild>
            <Link to="/explore" viewTransition>
              Explore trips
            </Link>
          </Button>
        }
      >
        Tap the bookmark on a trip to keep it here.
      </EmptyState>
    );
  }
  return (
    <>
      <div className={grid}>
        {saved.data.map(({ slug, entry }, i) =>
          entry ? (
            <TripCard
              key={slug}
              entry={{ ...entry, saved: true }}
              index={i}
              action={
                <Button
                  size="sm"
                  variant="soft"
                  className="relative z-10 mt-2 w-full"
                  busy={opening === slug}
                  onClick={() => void plan(slug)}
                >
                  Plan a similar trip
                </Button>
              }
            />
          ) : (
            <div
              key={slug}
              className="flex flex-col items-center justify-center gap-2 rounded-xl bg-well p-4 text-center"
            >
              <BookmarkSimpleIcon className="size-5 text-slate" aria-hidden />
              <p className="font-semibold">No longer available</p>
              <p className="text-sm text-slate">Its owner took it offline.</p>
              <Button size="sm" variant="secondary" onClick={() => save(slug, false)}>
                Remove
              </Button>
            </div>
          ),
        )}
      </div>
      {story && <RemixSetup key={story.slug} story={story} open={open} onOpenChange={setOpen} />}
    </>
  );
}

import type {
  DraftPhoto,
  PublicStorySnapshot,
  SnaptripDataProvider,
  TripDocument,
} from '@snaptrip/shared';
import {
  ArrowLeftIcon,
  ArrowSquareOutIcon,
  CheckIcon,
  LinkSimpleIcon,
} from '@phosphor-icons/react';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { data, errorCode, errorText, queryClient } from '../../lib/data/client.js';
import { dateSpan, dayMonthLong, plural } from '../../lib/format.js';
import { useDebounced, useDraft, useTitle } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { EmptyState, LoadFailed, Notice, Skeleton } from '../../ui/feedback.js';
import { Field, Input, Switch } from '../../ui/fields.js';
import { Koper } from '../../ui/koper.js';
import { CostPanel } from '../../ui/money.js';
import { Tag } from '../../ui/tag.js';
import { Segmented } from '../../ui/segmented.js';
import { toast } from '../../ui/toast.js';
import { SignedInOnly } from '../account/gate.js';
import { today } from '../remix/setup.js';
import { StoryDays, StoryHead } from '../story/parts.js';
import { TakeDownDialog } from '../story/story.js';
import { PhotoEditor, photosQuery } from './photos.js';

export default function PublishPage() {
  const { tripId = '' } = useParams();
  useTitle('Publish');
  return (
    <SignedInOnly
      title="Sign in to publish this trip"
      text="Only the person who made a trip can publish it."
    >
      <Loaded tripId={tripId} />
    </SignedInOnly>
  );
}

function Loaded({ tripId }: { tripId: string }) {
  const trip = useQuery({
    queryKey: ['trip', tripId],
    queryFn: () => data().trips.get({ tripId }),
  });
  if (trip.isPending) return <PublishSkeleton />;
  if (trip.isError) {
    return (
      <main id="main" className="page pt-6">
        {errorCode(trip.error) === 'NOT_FOUND' ? (
          <EmptyState
            art={<Koper mood="worried" className="size-16" />}
            title="This trip is not in your account"
            action={
              <Button asChild>
                <Link to="/trips">Open my trips</Link>
              </Button>
            }
          >
            It may have been deleted, or it belongs to another account.
          </EmptyState>
        ) : (
          <LoadFailed
            what="This trip"
            message={errorText(trip.error)}
            onRetry={() => void trip.refetch()}
          />
        )}
      </main>
    );
  }
  return <Editor key={tripId} doc={trip.data} />;
}

/** Draft photos have no public address yet, so the preview shows the private ones. */
function withDraftPhotos(story: PublicStorySnapshot, drafts: readonly DraftPhoto[]) {
  const urls = new Map(
    drafts.map((p) => [`/uploads/stories/preview/${p.id}.webp`, p.previewUrl] as [string, string]),
  );
  const own = <T extends { url: string }>(p: T): T => ({ ...p, url: urls.get(p.url) ?? p.url });
  return {
    ...story,
    cover: story.cover && own(story.cover),
    photos: story.photos.map(own),
    days: story.days.map((d) => ({
      ...d,
      stops: d.stops.map((s) => ({ ...s, photos: s.photos.map(own) })),
    })),
  };
}

type Choices = Omit<Parameters<SnaptripDataProvider['stories']['publish']>[0], 'tripId'>;
interface Draft extends Choices {
  /** Title that was last sent, to know if a refused one was changed since. */
  sent: string | null;
}

function Editor({ doc }: { doc: TripDocument }) {
  const tripId = doc.id;
  const dates = doc.brief.dates.value;
  const ended = dates !== null && dates.endDate < today();
  const [stored, store] = useDraft(`draft:publish:${tripId}`);
  const { sent, ...choices }: Draft = {
    sent: null,
    title: doc.brief.title.value,
    tripState: ended ? 'traveled' : 'planned',
    includeCosts: true,
    includeDates: false,
    ...(stored && (JSON.parse(stored) as Partial<Draft>)),
  };
  const set = (patch: Partial<Draft>) => store(JSON.stringify({ sent, ...choices, ...patch }));
  const [side, setSide] = useState<'edit' | 'preview'>('edit');
  const [takeDown, setTakeDown] = useState(false);
  const [fixed, setFixed] = useState(false);

  const publication = useQuery({
    queryKey: ['publication', tripId],
    queryFn: () => data().stories.publication({ tripId }),
    refetchInterval: (q) => (q.state.data?.state === 'checking' ? 1200 : false),
    refetchOnMount: 'always',
  });
  const state = publication.data?.state ?? 'private';
  const slug = publication.data?.slug ?? null;
  const live = state === 'published_public' && slug !== null;
  const checking = state === 'checking';

  const page = useQuery({
    queryKey: ['story', slug],
    queryFn: () => data().stories.get({ slug: slug! }),
    enabled: live,
  });
  const photos = useQuery(photosQuery(tripId));
  const input = useDebounced(
    JSON.stringify({ ...choices, title: choices.title.trim() || 'Untitled trip' }),
    250,
  );
  const preview = useQuery({
    queryKey: ['publish-preview', tripId, doc.version, input, photos.data],
    queryFn: async () => {
      const result = await data().stories.preview({ tripId, ...(JSON.parse(input) as Choices) });
      return { ...result, story: withDraftPhotos(result.story, photos.data ?? []) };
    },
    placeholderData: keepPreviousData,
    enabled: photos.isSuccess,
  });

  useEffect(() => {
    document.documentElement.style.setProperty('--dock', '3.5rem');
    return () => void document.documentElement.style.removeProperty('--dock');
  }, []);
  const publish = useMutation({
    mutationFn: () => data().stories.publish({ tripId, ...choices, title: choices.title.trim() }),
    onSuccess: () => {
      setFixed(false);
      set({ sent: choices.title });
      return queryClient.invalidateQueries({ queryKey: ['publication', tripId] });
    },
  });
  const before = useRef(state);
  useEffect(() => {
    if (before.current === 'checking' && state === 'published_public') {
      toast('Published');
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      void queryClient.invalidateQueries({ queryKey: ['trips'] });
    }
    if (before.current !== state) scrollTo({ top: 0 });
    before.current = state;
  });

  const cannot = preview.isError && errorCode(preview.error) === 'VALIDATION';
  const noTitle = !choices.title.trim();
  // A refusal is about one photo or about the words. Once that changed, it says nothing anymore.
  const badPhoto = state === 'rejected' ? (publication.data?.photoId ?? null) : null;
  const badTitle = state === 'rejected' && !badPhoto && (sent === null || sent === choices.title);
  const refused = badTitle || (!fixed && (photos.data?.some((p) => p.id === badPhoto) ?? false));
  const shown = live ? page.data?.story : preview.data?.story;
  const button = (className?: string) =>
    live ? (
      <Button asChild className={className}>
        <Link to={`/t/${slug}`}>
          <ArrowSquareOutIcon weight="bold" />
          View page
        </Link>
      </Button>
    ) : (
      <Button
        className={className}
        busy={publish.isPending || checking}
        disabled={cannot || noTitle || state === 'hidden_by_operator' || !preview.data}
        onClick={() => publish.mutate()}
      >
        {checking ? 'Checking' : 'Publish'}
      </Button>
    );

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-ink/6 bg-mist/90 backdrop-blur-lg">
        <div className="page flex h-13 items-center gap-2 md:h-15">
          <Link
            to={`/trip/${tripId}`}
            aria-label="Back to the trip"
            title="Back to the trip"
            className="hit -ml-2.5 grid size-9.5 shrink-0 place-items-center rounded-full hover:bg-ink/6"
          >
            <ArrowLeftIcon weight="bold" className="size-4.5" />
          </Link>
          <h1 className="display min-w-0 flex-1 truncate text-lg md:text-xl">
            {live ? 'Public page of' : 'Publish'} {doc.brief.title.value}
          </h1>
          {!live && (
            <Segmented
              label="Show"
              size="sm"
              className="lg:hidden"
              value={side}
              onChange={setSide}
              options={[
                { value: 'edit', label: 'Edit' },
                { value: 'preview', label: 'Preview' },
              ]}
            />
          )}
          {button('max-lg:hidden')}
        </div>
      </header>

      <main
        id="main"
        className="page grid flex-1 items-start gap-4 pt-3 pb-24 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:pt-5 lg:pb-10"
      >
        <div
          className={cx(
            'flex min-w-0 flex-col gap-2.5',
            !live && side === 'preview' && 'max-lg:hidden',
          )}
        >
          <Standing
            state={state === 'rejected' && !refused ? 'private' : state}
            slug={slug}
            reason={publication.data?.reason ?? null}
            onTakeDown={() => setTakeDown(true)}
          />
          {publish.isError && (
            <Notice tone="stop" role="alert" title="Not published">
              {errorText(publish.error)}
            </Notice>
          )}
          {cannot && (
            <Notice
              tone="warn"
              title="Not ready to publish"
              action={
                <Button asChild size="sm" variant="secondary">
                  <Link to={`/trip/${tripId}`}>Back to the trip</Link>
                </Button>
              }
            >
              {errorText(preview.error)}.
            </Notice>
          )}

          {!live && state !== 'hidden_by_operator' && (
            <>
              <section className="rounded-2xl bg-paper p-3.5 shadow-card md:p-4">
                <Field
                  label="Title"
                  error={
                    noTitle
                      ? 'Give the trip a title'
                      : badTitle
                        ? (publication.data?.reason ?? 'This title cannot be public')
                        : undefined
                  }
                  className="mb-3.5"
                >
                  {(p) => (
                    <Input
                      {...p}
                      maxLength={200}
                      disabled={checking}
                      value={choices.title}
                      onChange={(e) => set({ title: e.target.value })}
                    />
                  )}
                </Field>
                <div className="flex flex-col gap-1.5">
                  <p className="text-sm font-semibold">
                    {ended ? 'Did you go on this trip?' : 'Published as planned'}
                  </p>
                  {ended ? (
                    <Segmented
                      label="Did you go on this trip?"
                      fill
                      value={choices.tripState}
                      onChange={(tripState) => set({ tripState })}
                      options={[
                        { value: 'traveled', label: 'Yes, traveled' },
                        { value: 'planned', label: 'No, only planned' },
                      ]}
                    />
                  ) : (
                    <p className="text-sm text-slate">
                      {dates
                        ? `You can publish it as traveled after ${dayMonthLong(dates.endDate)}.`
                        : 'Add dates to the trip to publish it as traveled later.'}
                    </p>
                  )}
                </div>
              </section>

              <section className="rounded-2xl bg-paper p-3.5 shadow-card md:p-4">
                <h2 className="mb-2 text-base font-semibold">Photos</h2>
                <PhotoEditor
                  doc={doc}
                  disabled={checking}
                  flagged={fixed ? null : badPhoto}
                  onFix={() => setFixed(true)}
                />
              </section>

              <section className="rounded-2xl bg-paper px-3.5 py-2 shadow-card md:px-4">
                <Switch
                  label="Show the cost"
                  hint="Total per person and by category"
                  disabled={checking}
                  checked={choices.includeCosts}
                  onChange={(includeCosts) => set({ includeCosts })}
                />
                {dates && (
                  <div className="mt-1 border-t border-rule pt-1">
                    <Switch
                      label="Show the exact dates"
                      hint={dateSpan(dates.startDate, dates.endDate)}
                      disabled={checking}
                      checked={choices.includeDates}
                      onChange={(includeDates) => set({ includeDates })}
                    />
                    {choices.includeDates && dates.endDate >= today() && (
                      <Notice tone="warn" className="mb-2">
                        This tells everyone when you are away from home.
                      </Notice>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
          {preview.data && !live && <Receipt leftOut={preview.data.leftOut} />}
        </div>

        <section
          aria-label="Public page preview"
          className={cx(
            'min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:overscroll-contain lg:rounded-2xl lg:bg-paper lg:p-2.5 lg:shadow-card',
            !live && side === 'edit' && 'max-lg:hidden',
            !live && preview.isPlaceholderData && 'opacity-70',
          )}
        >
          <p className="px-1.5 pb-2 text-sm font-medium text-slate">
            {live ? 'Your public page' : 'What people will see'}
          </p>
          {shown ? (
            <>
              <StoryHead story={shown} as="h3" small />
              {shown.costSummary && <CostPanel {...shown.costSummary} className="mt-2" />}
              <StoryDays story={shown} className="mt-2" />
            </>
          ) : (live ? page : preview).isError ? (
            <p className="p-6 text-center text-slate">
              {errorText((live ? page : preview).error)}.
            </p>
          ) : (
            <Skeleton className="h-96 rounded-2xl" />
          )}
        </section>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/6 bg-paper/92 backdrop-blur-lg lg:hidden">
        <div className="page pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {button('w-full')}
        </div>
      </div>
      {slug && (
        <TakeDownDialog
          slug={slug}
          kind="unpublish"
          open={takeDown}
          onClose={() => setTakeDown(false)}
        />
      )}
    </div>
  );
}

/** Where the story stands: being checked, public, refused or taken down. */
function Standing({
  state,
  slug,
  reason,
  onTakeDown,
}: {
  state: string;
  slug: string | null;
  reason: string | null;
  onTakeDown: () => void;
}) {
  if (state === 'checking') {
    return (
      <div role="status" className="flex items-center gap-3 rounded-2xl bg-signal-wash p-3.5">
        <Koper mood="busy" className="size-11 shrink-0" />
        <div>
          <p className="font-semibold">Checking photos and text</p>
          <p className="text-sm text-ink/80">
            Your trip stays private until this is done. You can leave this page.
          </p>
        </div>
      </div>
    );
  }
  if (state === 'published_public' && slug) {
    const url = `${location.origin}/t/${slug}`;
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(url);
        toast({ key: 'share', message: 'Link copied' });
      } catch {
        toast({ tone: 'info', message: 'Select the link and copy it' });
      }
    };
    return (
      <section className="rounded-2xl bg-paper p-3.5 shadow-card md:p-4">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <Tag tone="ok">Published</Tag>
            <h2 className="display mt-1.5 text-xl">This trip is public</h2>
            <p className="mt-0.5 text-sm text-slate">
              Anyone can open the link, and it is listed in Explore.
            </p>
          </div>
          <Koper mood="happy" className="size-12 shrink-0" />
        </div>
        <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-well p-1.5 pl-3">
          <input
            readOnly
            aria-label="Public link"
            value={url}
            onFocus={(e) => e.target.select()}
            className="min-w-0 flex-1 truncate bg-transparent focus:outline-none"
          />
          <Button size="sm" icon={<LinkSimpleIcon weight="bold" />} onClick={() => void copy()}>
            Copy link
          </Button>
        </div>
        <p className="mt-3 text-sm text-slate">
          Changes to your plan do not appear on this page. To update it, take it offline, edit it
          and publish again. The new page gets a new link.
        </p>
        <Button size="sm" variant="soft" className="mt-3" onClick={onTakeDown}>
          Unpublish to edit
        </Button>
      </section>
    );
  }
  if (state === 'rejected') {
    return (
      <Notice tone="stop" role="alert" title="Not published yet">
        {reason ?? 'Something in this story cannot be public.'} Change it and publish again.
        Everything is still private.
      </Notice>
    );
  }
  if (state === 'hidden_by_operator') {
    return (
      <Notice tone="stop" title="A moderator took this trip offline">
        It cannot be published again. Your private trip is not affected.
      </Notice>
    );
  }
  if (state === 'unpublished') {
    return (
      <Notice title="This trip is offline">
        The old link no longer works. Publishing again creates a new one.
      </Notice>
    );
  }
  return null;
}

function Receipt({
  leftOut,
}: {
  leftOut: {
    proofs: number;
    bookingCodes: number;
    privateNotes: number;
    photosWithMetadata: number;
  };
}) {
  const rows = [
    leftOut.proofs > 0 && plural(leftOut.proofs, 'booking document'),
    leftOut.bookingCodes > 0 && plural(leftOut.bookingCodes, 'booking code'),
    leftOut.privateNotes > 0 && plural(leftOut.privateNotes, 'private note'),
    leftOut.photosWithMetadata > 0 &&
      `Location and camera data of ${plural(leftOut.photosWithMetadata, 'photo')}`,
    'Where you leave from',
    'Your email',
  ].filter((r) => r !== false);
  return (
    <section className="rounded-2xl bg-paper p-3.5 shadow-card md:p-4">
      <h2 className="text-base font-semibold">Left out of the public page</h2>
      <ul className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
        {rows.map((row) => (
          <li key={row} className="flex items-start gap-2 text-sm">
            <CheckIcon weight="bold" className="mt-0.75 size-3 shrink-0 text-ok" aria-hidden />
            {row}
          </li>
        ))}
      </ul>
      <p className="mt-3 border-t border-rule pt-2.5 text-sm text-slate">
        Stop names and captions are published exactly as you wrote them.
      </p>
    </section>
  );
}

function PublishSkeleton() {
  return (
    <div className="page pt-5" role="status" aria-label="Loading trip">
      <Skeleton className="h-8 w-64" />
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-96 rounded-2xl" />
        <Skeleton className="h-96 rounded-2xl max-lg:hidden" />
      </div>
    </div>
  );
}

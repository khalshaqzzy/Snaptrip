import type {
  DraftPhoto,
  Publication,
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
import { data, errorCode, errorSentence, persist, queryClient } from '../../lib/data/client.js';
import { dateSpan, dayMonthLong, plural, sentence } from '../../lib/format.js';
import { useDebounced, useDraft, useOnline, useTitle } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { Notice, Offline, Skeleton } from '../../ui/feedback.js';
import { Field, Input, Switch } from '../../ui/fields.js';
import { Koper } from '../../ui/koper.js';
import { CostPanel } from '../../ui/money.js';
import { Tag } from '../../ui/tag.js';
import { Segmented } from '../../ui/segmented.js';
import { toast } from '../../ui/toast.js';
import { SignedInOnly, SignedOut } from '../account/gate.js';
import { useSessionEnded } from '../../app/session.js';
import { notSaved, retrySaving, useEdits } from '../trip/edits.js';
import { today } from '../remix/setup.js';
import { StoryDays, StoryHead } from '../story/parts.js';
import { TakeDownDialog } from '../story/story.js';
import { TripForGuests, TripUnavailable } from '../trip/unavailable.js';
import { PhotoEditor, photosQuery, photosSaved } from './photos.js';

export default function PublishPage() {
  const { tripId = '' } = useParams();
  useTitle('Publish');
  return (
    <SignedInOnly
      title="Sign in to publish this trip"
      text="Only the person who made a trip can publish it."
      keep
      guest={TripForGuests}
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
    return <TripUnavailable error={trip.error} onRetry={() => void trip.refetch()} />;
  }
  return <Editor key={tripId} doc={trip.data} />;
}

/** Draft photos have no public address yet, so the preview shows the private ones. */
function withDraftPhotos(story: PublicStorySnapshot, drafts: readonly DraftPhoto[]) {
  const urls = new Map(
    drafts.map((p) => [`/uploads/stories/preview/${p.id}.webp`, p.previewUrl] as [string, string]),
  );
  // A photo that was just removed is still in the last preview for a moment.
  const own = <T extends { url: string }>(photos: T[]): T[] =>
    photos.flatMap((p) => (urls.has(p.url) ? [{ ...p, url: urls.get(p.url)! }] : []));
  const next = drafts.find((p) => p.isCover);
  return {
    ...story,
    cover: story.cover && next ? { ...story.cover, url: next.previewUrl } : null,
    photos: own(story.photos),
    days: story.days.map((d) => ({
      ...d,
      stops: d.stops.map((s) => ({ ...s, photos: own(s.photos) })),
    })),
  };
}

/** Fits two lines on a card and three on the cover of a phone. */
const MAX_TITLE = 70;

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
  const [tried, setTried] = useState('');
  const signedOut = useSessionEnded();
  const online = useOnline();
  // What people would see is the saved plan, and something taken out since would still be in it.
  const { failure, clash } = useEdits(tripId);
  const unsaved = clash !== null || failure !== null;
  useEffect(() => retrySaving(tripId), [tripId]);

  const publication = useQuery({
    queryKey: ['publication', tripId],
    queryFn: () => data().stories.publication({ tripId }),
    refetchInterval: (q) => (q.state.data?.state === 'checking' ? 1200 : false),
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: 'always',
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
    queryFn: () => data().stories.preview({ tripId, ...(JSON.parse(input) as Choices) }),
    placeholderData: keepPreviousData,
    enabled: photos.isSuccess,
  });

  useEffect(() => {
    document.documentElement.style.setProperty('--dock', '3.5rem');
    return () => void document.documentElement.style.removeProperty('--dock');
  }, []);
  /** Everything of the plan that people would read. */
  const words = JSON.stringify([
    doc.brief.destinations.value,
    Object.values(doc.items).map((i) => [i.dayId, i.label]),
    photos.data?.map((p) => p.caption),
  ]);
  const publish = useMutation({
    mutationFn: async () => {
      // The button does not wait for an edit on its way, so this does.
      if (await notSaved(tripId)) throw new Unsaved();
      await photosSaved();
      const request = { tripId, ...choices, title: choices.title.trim() };
      return data()
        .stories.publish(request)
        .catch(async (error: unknown) => {
          if (errorCode(error) !== null) throw error;
          // The answer was lost, and the trip can be public all the same.
          const now = await persist(() => data().stories.publication({ tripId })).catch(() => null);
          if (!now) throw new Unconfirmed();
          if (now.state !== 'checking' && now.state !== 'published_public') throw error;
        });
    },
    // Before the answer: a title that is refused at once was sent as well.
    onMutate: () => set({ sent: choices.title }),
    // Only now: a caption that was still being saved was sent as well.
    onError: () => setTried(words),
    onSuccess: () => {
      setFixed(false);
      return queryClient.invalidateQueries({ queryKey: ['publication', tripId] });
    },
  });
  const before = useRef(state);
  useEffect(() => {
    if (before.current === 'checking' && state === 'published_public') {
      void queryClient.invalidateQueries({ queryKey: ['feed'] });
      void queryClient.invalidateQueries({ queryKey: ['trips'] });
    }
    if (before.current !== state) {
      scrollTo({ top: 0 });
      // The button that was pressed is gone, so the result takes the focus.
      if (live) document.getElementById('published')?.focus({ preventScroll: true });
      else if (badTitle) document.querySelector<HTMLElement>('[name=title]')?.focus();
    }
    before.current = state;
  });

  const cannot = preview.isError && errorCode(preview.error) === 'VALIDATION';
  const noTitle = !choices.title.trim();
  // A refusal is about one photo or about the words. Once that changed, it says nothing anymore.
  const about = state === 'rejected' ? (publication.data?.about ?? 'other') : null;
  const badPhoto = about === 'photo' ? (publication.data?.photoId ?? null) : null;
  // Refused by the server before anyone had to look at it.
  // A session that ended has its own message, which goes once the traveler is back.
  const failed =
    publish.isError &&
    errorCode(publish.error) !== 'UNAUTHORIZED' &&
    !(publish.error instanceof Unsaved);
  const answer = failed ? errorSentence(publish.error) : null;
  const sameTitle = sent === null || sent === choices.title;
  const onTitle = answer?.startsWith('The title ') ?? false;
  // A stop or a caption was refused at once. After it changed, the refusal says nothing anymore.
  const rewritten =
    publish.isError && errorCode(publish.error) === 'VALIDATION' && !onTitle && tried !== words;
  // Read once more since the answer was lost, the trip is known to be public or not.
  const lost = publish.error instanceof Unconfirmed;
  const unsure = lost && publication.dataUpdatedAt <= (publish.error as Unconfirmed).at;
  const complaint =
    checking || live || (onTitle && !sameTitle) || rewritten
      ? null
      : lost && !unsure
        ? 'The connection was lost before it arrived. Your trip is still private, so you can publish it again.'
        : answer;
  const badTitle = (about === 'title' || onTitle) && sameTitle;
  const refused =
    badTitle ||
    about === 'stop' ||
    about === 'other' ||
    (!fixed && (photos.data?.some((p) => p.id === badPhoto) ?? false));
  const shown = live
    ? page.data?.story
    : preview.data && withDraftPhotos(preview.data.story, photos.data ?? []);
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
        disabled={
          cannot ||
          noTitle ||
          badTitle ||
          unsaved ||
          !online ||
          state === 'hidden_by_operator' ||
          !preview.data
        }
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
          {signedOut && <SignedOut>Sign in to publish. What you wrote here is kept.</SignedOut>}
          {!online && <Offline>You can publish once you are connected again.</Offline>}
          {unsaved && !signedOut && !live && (
            <Notice
              tone="stop"
              role="alert"
              title={
                clash ? 'A change waits for your choice' : 'Your last changes are not saved yet'
              }
              action={
                clash ? (
                  <Button asChild size="sm">
                    <Link to={`/trip/${tripId}`}>Back to the trip</Link>
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => retrySaving(tripId)}>
                    Try again
                  </Button>
                )
              }
            >
              {clash
                ? 'It was also changed in another window. Choose which one counts before you publish.'
                : 'What people will see does not have them. Save them before you publish.'}
            </Notice>
          )}
          <Standing
            // What was wrong the last time says nothing once a newer try got another answer.
            state={state === 'rejected' && (!refused || complaint) ? 'private' : state}
            slug={slug}
            reason={publication.data?.reason ?? null}
            about={about}
            tripId={tripId}
            onTakeDown={() => setTakeDown(true)}
          />
          {complaint && !signedOut && (
            <Notice
              tone={unsure ? 'warn' : 'stop'}
              role="alert"
              title={unsure ? 'Not confirmed yet' : 'Not published'}
            >
              {unsure
                ? 'The connection was lost while this was sent, so your trip may be public. This page shows it as soon as you are connected again.'
                : complaint}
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
              {errorSentence(preview.error)}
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
                        ? (complaint ?? publication.data?.reason ?? 'This title cannot be public')
                        : undefined
                  }
                  hint={
                    choices.title.length > MAX_TITLE - 20
                      ? `${choices.title.length} of ${MAX_TITLE} characters`
                      : undefined
                  }
                  className="mb-3.5"
                >
                  {(p) => (
                    <Input
                      {...p}
                      name="title"
                      maxLength={Math.max(MAX_TITLE, doc.brief.title.value.length)}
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
          tabIndex={0}
          className={cx(
            'min-w-0 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:-m-2 lg:overflow-y-auto lg:overscroll-contain lg:p-2',
            !live && side === 'edit' && 'max-lg:hidden',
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
              <div
                aria-hidden
                className="pointer-events-none sticky -bottom-2 -mb-2 h-10 bg-linear-to-t from-mist to-transparent max-lg:hidden"
              />
            </>
          ) : (live ? page : preview).isError ? (
            <p className="p-6 text-center text-slate">
              {errorSentence((live ? page : preview).error)}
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
          // A phone shows one side at a time, and what comes next is written on this one.
          onDone={() => setSide('edit')}
        />
      )}
    </div>
  );
}

/** Changes of the plan are not saved. The page says so by itself. */
class Unsaved extends Error {}
/** Sent, and nobody can say yet what came of it. */
class Unconfirmed extends Error {
  readonly at = Date.now();
}

const LONG_CHECK_MS = 20_000;
function Checking() {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), LONG_CHECK_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status" className="flex items-center gap-3 rounded-2xl bg-signal-wash p-3.5">
      <Koper mood="busy" className="size-11 shrink-0" />
      <div>
        <p className="font-semibold">Checking photos and text</p>
        <p className="text-sm text-ink/80">
          {long
            ? 'This takes longer than usual. You can leave this page, and the check goes on.'
            : 'Your trip stays private until this is done. You can leave this page.'}
        </p>
      </div>
    </div>
  );
}

/** Where the story stands: being checked, public, refused or taken down. */
function Standing({
  state,
  slug,
  reason,
  about,
  tripId,
  onTakeDown,
}: {
  state: string;
  slug: string | null;
  reason: string | null;
  /** What a refusal is about. */
  about: Publication['about'];
  tripId: string;
  onTakeDown: () => void;
}) {
  if (state === 'checking') return <Checking />;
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
            <h2 id="published" tabIndex={-1} className="display mt-1.5 text-xl focus:outline-none">
              This trip is public
            </h2>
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
      <Notice
        tone="stop"
        role="alert"
        title="Not published yet"
        action={
          about === 'stop' && (
            <Button asChild size="sm" variant="secondary">
              <Link to={`/trip/${tripId}`}>Back to the trip</Link>
            </Button>
          )
        }
      >
        {about === 'title'
          ? 'The title below needs another wording.'
          : sentence(reason ?? 'Something in this trip cannot be public')}{' '}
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

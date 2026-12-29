import type { FeedEntry, PublicStorySnapshot } from '@snaptrip/shared';
import {
  ArrowLeftIcon,
  BookmarkSimpleIcon,
  CaretDownIcon,
  DotsThreeIcon,
  EyeSlashIcon,
  FlagIcon,
  ShareFatIcon,
} from '@phosphor-icons/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useSession } from '../../app/session.js';
import {
  data,
  errorCode,
  errorSentence,
  persistRemoval,
  queryClient,
} from '../../lib/data/client.js';
import { addDays, dayMonth, formatIdr, weekday } from '../../lib/format.js';
import { useTitle } from '../../lib/hooks.js';
import { cameFromHere } from '../../ui/back.js';
import { Button, IconButton } from '../../ui/button.js';
import { EmptyState, LoadFailed, Notice, Skeleton } from '../../ui/feedback.js';
import { ChoiceCard, Field, Textarea } from '../../ui/fields.js';
import { cx, dayClass } from '../../ui/cx.js';
import { DayStrip } from '../../ui/day.js';
import { Koper } from '../../ui/koper.js';
import { CostPanel, COST_BASIS } from '../../ui/money.js';
import { Dialog, Menu, MenuItem } from '../../ui/overlay.js';
import { toast } from '../../ui/toast.js';
import { storyQuery, useIsSaved, useSave } from '../explore/queries.js';
import { RemixSetup } from '../remix/setup.js';
import { Photo } from '../../ui/photo.js';
import { Lightbox } from './lightbox.js';
import { galleryOf, StoryDays, StoryHead, titleSize } from './parts.js';

/** The days and the cost beside them. */
const columns =
  'grid gap-2.5 md:grid-cols-[minmax(0,1fr)_17rem] lg:grid-cols-[minmax(0,1fr)_18rem] xl:grid-cols-[minmax(0,1fr)_20rem]';

export default function StoryPage() {
  const { slug = '' } = useParams();
  const query = useQuery(storyQuery(slug));
  useTitle(query.data?.story.title ?? 'Trip');

  if (query.isPending) return <StorySkeleton />;
  if (query.isError) {
    const code = errorCode(query.error);
    if (code === 'GONE' || code === 'NOT_FOUND') {
      return (
        <EmptyState
          art={<Koper mood="worried" className="size-16" />}
          title={code === 'GONE' ? 'This trip is no longer public' : 'There is no trip here'}
          action={
            <Button asChild>
              <Link to="/explore">Explore other trips</Link>
            </Button>
          }
        >
          {code === 'GONE'
            ? 'It was taken offline, and its photos are deleted.'
            : 'The link may be mistyped.'}
        </EmptyState>
      );
    }
    return (
      <div className="page pt-6">
        <LoadFailed
          what="This trip"
          message={errorSentence(query.error)}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }
  return <StoryView key={slug} {...query.data} />;
}

function StoryView({ story, isOwner }: { story: PublicStorySnapshot; isOwner: boolean }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [setup, setSetup] = useState(false);
  const [shot, setShot] = useState<number | null>(null);
  const day = Number(params.get('day')) || null;
  const photos = galleryOf(story);
  const save = useSave();
  const saved = useIsSaved(story.slug);

  useEffect(() => {
    if (day) document.getElementById(`day-${day}`)?.scrollIntoView({ block: 'start' });
  }, [day]);
  useEffect(() => {
    document.documentElement.style.setProperty('--dock', '4rem');
  }, []);

  const cost = story.costSummary;
  return (
    <article className="page pt-2.5 md:pt-4">
      <div className="mb-2.5 flex items-center gap-1.5">
        <Button
          size="sm"
          variant="quiet"
          className="-ml-3"
          icon={<ArrowLeftIcon weight="bold" />}
          onClick={() =>
            cameFromHere() ? navigate(-1) : navigate('/explore', { viewTransition: true })
          }
        >
          Back
        </Button>
        <span className="flex-1" />
        <Button
          size="sm"
          variant="secondary"
          aria-pressed={saved}
          className="min-w-20.5"
          icon={<BookmarkSimpleIcon weight={saved ? 'fill' : 'bold'} />}
          onClick={() => save(story.slug, !saved)}
        >
          {saved ? 'Saved' : 'Save'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<ShareFatIcon weight="bold" />}
          onClick={() => void share(story.title)}
        >
          Share
        </Button>
        <StoryMenu slug={story.slug} isOwner={isOwner} />
      </div>

      <StoryHead story={story} onPhoto={setShot} />

      {story.days.length > 2 && <DayBar story={story} />}
      <div className={cx(columns, 'mt-2.5 items-start')}>
        <StoryDays
          story={story}
          highlight={day}
          columns
          onPhoto={(url) => setShot(photos.findIndex((p) => p.url === url))}
        />
        <aside className="md:sticky md:top-17.5">
          {cost ? (
            <CostPanel
              {...cost}
              id="cost"
              className="scroll-mt-20"
              action={
                <Button
                  variant="onInk"
                  className="w-full max-md:hidden"
                  onClick={() => setSetup(true)}
                >
                  Plan a similar trip
                </Button>
              }
            />
          ) : (
            <div className="rounded-2xl bg-paper p-4 shadow-card max-md:hidden">
              <p className="font-semibold">Cost not shared</p>
              <p className="mt-0.5 text-sm text-slate">Set your own budget when you plan it.</p>
              <Button className="mt-3 w-full" onClick={() => setSetup(true)}>
                Plan a similar trip
              </Button>
            </div>
          )}
          <p className="mt-2.5 px-1 text-sm text-slate max-md:hidden">
            You get your own copy to edit. Flights, times and prices are checked again for your
            dates.
          </p>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-ink/6 bg-paper md:hidden">
        <div className="page flex items-center gap-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {cost ? (
            <button
              type="button"
              className="min-w-0 flex-1 rounded-sm text-left text-xs text-slate"
              onClick={() =>
                document.getElementById('cost')?.scrollIntoView({ behavior: 'smooth' })
              }
            >
              <span className="block text-base font-semibold text-ink">
                {formatIdr(cost.perPersonIdr)}
              </span>
              <span className="flex items-center gap-1">
                {COST_BASIS[cost.basis].label}
                <CaretDownIcon weight="bold" className="size-3" aria-hidden />
              </span>
            </button>
          ) : (
            <p className="flex-1 text-xs text-slate">Cost not shared</p>
          )}
          <Button onClick={() => setSetup(true)}>Plan a similar trip</Button>
        </div>
      </div>

      <RemixSetup story={story} open={setup} onOpenChange={setSetup} />
      <Lightbox photos={photos} index={shot} onIndex={setShot} />
    </article>
  );
}

/** On phones: which day is on screen, and a way to any other. */
function DayBar({ story }: { story: PublicStorySnapshot }) {
  const [day, setDay] = useState(1);
  // A pressed day stays chosen while the page scrolls to it.
  const going = useRef(false);
  useEffect(() => {
    const panels = [...document.querySelectorAll<HTMLElement>('[data-day-panel]')];
    const follow = () => {
      if (going.current) return;
      const line = innerHeight * 0.35;
      const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
      const on = atEnd
        ? panels.findLast((p) => p.getBoundingClientRect().top < innerHeight * 0.7)
        : panels.findLast((p) => p.getBoundingClientRect().top < line);
      setDay(Number(on?.dataset.dayPanel ?? 1));
    };
    addEventListener('scroll', follow, { passive: true });
    return () => removeEventListener('scroll', follow);
  }, [story]);
  const go = (number: number) => {
    setDay(number);
    going.current = true;
    const done = () => {
      going.current = false;
      removeEventListener('scrollend', done);
      clearTimeout(late);
    };
    const late = setTimeout(done, 1200);
    addEventListener('scrollend', done);
    document.getElementById(`day-${number}`)?.scrollIntoView({ behavior: 'smooth' });
  };
  return (
    <div className="sticky top-0 z-20 -mx-4 mt-1 bg-mist px-4 py-1.5 md:hidden">
      <div className={cx(dayClass(day), 'tinted rounded-lg px-1.5 shadow-card')}>
        <DayStrip
          value={day}
          days={story.days.map((d) => {
            const date = story.dates && addDays(story.dates.startDate, d.number - 1);
            return {
              number: d.number,
              weekday: date ? weekday(date) : null,
              date: date ? dayMonth(date).split(' ')[0]! : `Day ${d.number}`,
              stops: d.stops.length,
            };
          })}
          onChange={go}
        />
      </div>
    </div>
  );
}

async function share(title: string) {
  const url = `${location.origin}${location.pathname}`;
  try {
    if (matchMedia('(pointer: coarse)').matches && 'share' in navigator) {
      await navigator.share({ title, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast({ key: 'share', message: 'Link copied' });
  } catch (error) {
    if ((error as Error).name === 'AbortError') return;
    toast({ message: 'Copy the link from the address bar instead', tone: 'info' });
  }
}

function StoryMenu({ slug, isOwner }: { slug: string; isOwner: boolean }) {
  const { data: session } = useSession();
  const [open, setOpen] = useState<'report' | 'unpublish' | 'hide' | null>(null);
  return (
    <>
      <Menu
        trigger={
          <IconButton size="sm" tone="paper" label="More actions">
            <DotsThreeIcon weight="bold" />
          </IconButton>
        }
      >
        <MenuItem icon={<FlagIcon />} onSelect={() => setOpen('report')}>
          Report this trip
        </MenuItem>
        {isOwner && (
          <MenuItem danger icon={<EyeSlashIcon />} onSelect={() => setOpen('unpublish')}>
            Unpublish
          </MenuItem>
        )}
        {session?.isOperator && !isOwner && (
          <MenuItem danger icon={<EyeSlashIcon />} onSelect={() => setOpen('hide')}>
            Hide from Snaptrip
          </MenuItem>
        )}
      </Menu>
      <ReportDialog slug={slug} open={open === 'report'} onClose={() => setOpen(null)} />
      <TakeDownDialog
        slug={slug}
        kind={open === 'hide' ? 'hide' : 'unpublish'}
        open={open === 'unpublish' || open === 'hide'}
        onClose={() => setOpen(null)}
      />
    </>
  );
}

const REASONS = ['Wrong or unsafe information', 'Private details', 'Offensive content', 'Spam'];

function ReportDialog({
  slug,
  open,
  onClose,
}: {
  slug: string;
  open: boolean;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<string | null>(null);
  const [detail, setDetail] = useState('');
  const send = useMutation({
    mutationFn: () =>
      data().stories.report({ slug, reason: [reason, detail.trim()].filter(Boolean).join(': ') }),
    onSuccess: () => {
      onClose();
      setReason(null);
      setDetail('');
      toast('Report sent. We will look at this trip');
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      size="sm"
      title="Report this trip"
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!reason} busy={send.isPending} onClick={() => send.mutate()}>
            Send report
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Reason" className="flex flex-col gap-1.5">
        {REASONS.map((r) => (
          <ChoiceCard key={r} name="reason" checked={reason === r} onChange={() => setReason(r)}>
            <span className="font-medium">{r}</span>
          </ChoiceCard>
        ))}
      </div>
      <Field label="What should we look at?" optional className="mt-4">
        {(p) => (
          <Textarea
            {...p}
            maxLength={900}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
          />
        )}
      </Field>
      {send.isError && (
        <Notice tone="stop" role="alert" className="mt-3">
          {errorSentence(send.error)}
        </Notice>
      )}
    </Dialog>
  );
}

export function TakeDownDialog({
  slug,
  kind,
  open,
  onClose,
  onDone,
}: {
  slug: string;
  kind: 'unpublish' | 'hide';
  open: boolean;
  onClose: () => void;
  onDone?: () => void;
}) {
  const run = useMutation({
    mutationFn: () => persistRemoval(() => data().stories[kind]({ slug }), 'GONE'),
    onSuccess: async () => {
      onClose();
      toast(kind === 'hide' ? 'Trip hidden' : 'Unpublished. The link no longer works');
      onDone?.();
      await queryClient.invalidateQueries();
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next || run.isPending) return;
        onClose();
        run.reset();
      }}
      size="sm"
      title={kind === 'hide' ? 'Hide this trip from everyone?' : 'Take this trip offline?'}
      description="The link stops working right away and its public photos are deleted. This cannot be undone."
      footer={
        <>
          <Button variant="quiet" disabled={run.isPending} onClick={onClose}>
            Keep it public
          </Button>
          <Button variant="danger" busy={run.isPending} onClick={() => run.mutate()}>
            {kind === 'hide' ? 'Hide' : 'Unpublish'}
          </Button>
        </>
      }
    >
      {kind === 'unpublish' && (
        <p>Your private trip stays as it is. Publishing again creates a new link.</p>
      )}
      {run.isError && (
        <Notice tone="stop" role="alert" className="mt-3">
          {errorSentence(run.error)}
        </Notice>
      )}
    </Dialog>
  );
}

/** What a card already knows about the trip, so its photo can grow into the cover. */
export interface StoryPeek {
  title: string;
  cover: FeedEntry['cover'];
}

function StorySkeleton() {
  const peek = useLocation().state as StoryPeek | null;
  return (
    <div className="page pt-4" role="status" aria-label="Loading trip">
      <Skeleton className="mb-2.5 h-8 w-20" />
      {peek?.cover ? (
        <div
          className="relative flex h-60 flex-col justify-end overflow-hidden rounded-2xl p-4 text-white md:h-84 md:p-5"
          style={{ viewTransitionName: 'cover' }}
        >
          <Photo photo={peek.cover} alt="" eager className="absolute! inset-0" />
          <span className="scrim absolute inset-0" />
          <p className={cx('display relative pb-6 md:pb-7', titleSize(peek.title))}>{peek.title}</p>
        </div>
      ) : peek ? (
        <div className="rounded-2xl bg-paper p-4 shadow-card md:p-5">
          <Skeleton className="-mx-2.5 -mt-2.5 mb-3 h-24 rounded-xl md:-mx-3.5 md:-mt-3.5 md:mb-4 md:h-36" />
          <Skeleton className="h-5.5 w-36" />
          <p className={cx('display mt-2', titleSize(peek.title))}>{peek.title}</p>
          <Skeleton className="mt-2 h-4 w-56" />
        </div>
      ) : (
        <Skeleton className="h-60 rounded-2xl md:h-84" />
      )}
      <Skeleton className="mt-2.5 h-14 rounded-lg md:hidden" />
      <div className={cx(columns, 'mt-2.5')}>
        <div className="grid gap-2.5 min-[68rem]:grid-cols-2">
          <Skeleton className="h-56 rounded-2xl" />
          <Skeleton className="h-56 rounded-2xl" />
        </div>
        <Skeleton className="h-64 rounded-2xl max-md:hidden" />
      </div>
    </div>
  );
}

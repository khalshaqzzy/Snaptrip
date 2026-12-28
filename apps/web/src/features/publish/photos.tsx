import type { DraftPhoto, TripDocument } from '@snaptrip/shared';
import { itemsInDay } from '@snaptrip/shared';
import {
  ArrowClockwiseIcon,
  CircleNotchIcon,
  ImageBrokenIcon,
  ImagesIcon,
  StarIcon,
  TrashIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { data, errorSentence, errorText, newId, queryClient } from '../../lib/data/client.js';
import { mediaUrl } from '../../lib/data/media.js';
import { plural } from '../../lib/format.js';
import { Button, IconButton } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { LoadFailed, Skeleton } from '../../ui/feedback.js';
import { Input, Select } from '../../ui/fields.js';
import { Tag } from '../../ui/tag.js';
import { toast } from '../../ui/toast.js';

const MAX_PHOTOS = 20;
const MAX_BYTES = 10 * 1024 * 1024;

interface Upload {
  key: string;
  file: File;
  url: string;
  /** Null while the photo is waiting or on its way. */
  error: string | null;
  /** A file that can never be accepted has no retry. */
  final: boolean;
}

export const photosQuery = (tripId: string) => ({
  queryKey: ['photos', tripId],
  queryFn: () => data().photos.list({ tripId }),
});
const patchPhotos = (tripId: string, change: (photos: DraftPhoto[]) => DraftPhoto[]) =>
  queryClient.setQueryData<DraftPhoto[]>(['photos', tripId], (old) => change(old ?? []));

/** Changes on their way, so publishing never overtakes the caption that was just typed. */
let saving: Promise<unknown> = Promise.resolve();
export const photosSaved = () => saving;
const save = <T,>(work: () => Promise<T>): Promise<T> => {
  const next = saving.then(work);
  saving = next.catch(() => undefined);
  return next;
};

/** Uploads one file after the other, so one bad photo never holds back the rest. */
function useUploads(tripId: string, used: number) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const chain = useRef(Promise.resolve());
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const held = urls.current;
    return () => held.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const drop = (key: string) => setUploads((all) => all.filter((u) => u.key !== key));
  const send = (u: Upload) => {
    setUploads((all) => all.map((x) => (x.key === u.key ? { ...x, error: null } : x)));
    chain.current = chain.current.then(async () => {
      try {
        const bytes = new Uint8Array(await u.file.arrayBuffer());
        const photo = await data().photos.upload({ tripId, fileName: u.file.name, bytes });
        patchPhotos(tripId, (all) => [...all, photo]);
        drop(u.key);
      } catch (error) {
        setUploads((all) =>
          all.map((x) => (x.key === u.key ? { ...x, error: errorText(error) } : x)),
        );
      }
    });
  };
  const add = (files: Iterable<File>) => {
    const list = [...files];
    const room = MAX_PHOTOS - used - uploads.length;
    if (list.length > room) {
      toast({
        tone: 'problem',
        message:
          room > 0
            ? `Only the first ${plural(room, 'photo')} fit. A trip can have ${MAX_PHOTOS}`
            : `A trip can have ${MAX_PHOTOS} photos. Remove one first`,
      });
    }
    const next = list.slice(0, Math.max(0, room)).map((file): Upload => {
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      const error =
        file.size > MAX_BYTES
          ? 'Larger than 10 MB'
          : /^image\/(png|jpeg|webp)$/.test(file.type)
            ? null
            : 'Not a JPEG, PNG or WebP photo';
      return { key: newId('upload'), file, url, error, final: error !== null };
    });
    setUploads((all) => [...all, ...next]);
    next.filter((u) => !u.final).forEach(send);
  };
  return { uploads, add, retry: send, drop };
}

export function PhotoEditor({
  doc,
  flagged,
  onFix,
  disabled,
}: {
  doc: TripDocument;
  /** The photo a safety check refused. */
  flagged: string | null;
  /** The refused photo got another caption. */
  onFix: () => void;
  disabled: boolean;
}) {
  const photos = useQuery(photosQuery(doc.id));
  const { uploads, add, retry, drop } = useUploads(doc.id, photos.data?.length ?? 0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [over, setOver] = useState(false);
  // The bin of the photo that took the removed one's place, so a keyboard stays in the list.
  const removed = useRef<number | null>(null);
  useEffect(() => {
    if (removed.current === null) return;
    const bins = list.current?.querySelectorAll<HTMLElement>('[data-bin]');
    const next =
      bins?.[Math.min(removed.current, bins.length - 1)] ??
      document.querySelector<HTMLElement>('[data-add]');
    removed.current = null;
    next?.focus({ preventScroll: true });
  }, [photos.data]);
  const count = photos.data?.length ?? 0;
  const uploading = uploads.filter((u) => !u.error).length;
  const pick = () => input.current?.click();

  if (photos.isPending) return <Skeleton className="h-24 rounded-xl" />;
  if (photos.isError) {
    return (
      <LoadFailed
        what="Your photos"
        message={errorSentence(photos.error)}
        onRetry={() => void photos.refetch()}
      />
    );
  }
  const empty = count === 0 && uploads.length === 0;
  return (
    <div
      onDragOver={(e) => {
        if (disabled || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={(e) => {
        if (disabled) return;
        e.preventDefault();
        setOver(false);
        add(e.dataTransfer.files);
      }}
      className={cx('rounded-xl', over && 'outline-2 outline-offset-4 outline-signal')}
    >
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          add(e.target.files ?? []);
          e.target.value = '';
        }}
      />
      {empty ? (
        <button
          type="button"
          data-add
          disabled={disabled}
          onClick={pick}
          className="flex w-full items-center gap-3 rounded-lg border border-dashed border-edge/60 bg-mist p-3 text-left transition-colors hover:border-ink hover:bg-well disabled:opacity-50"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-md bg-paper shadow-card">
            <ImagesIcon className="size-5" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold">Add photos</span>
            <span className="block text-sm text-slate">
              Up to {MAX_PHOTOS}, 10 MB each. Only you see them until you publish.
            </span>
          </span>
        </button>
      ) : (
        <>
          <ul ref={list} className="flex flex-col gap-1.5">
            {photos.data.map((photo, i) => (
              <PhotoRow
                key={photo.id}
                photo={photo}
                doc={doc}
                flagged={photo.id === flagged}
                onFix={onFix}
                onRemoved={() => (removed.current = i)}
                disabled={disabled}
              />
            ))}
            {uploads.map((u) => (
              <li
                key={u.key}
                className="flex items-center gap-2.5 rounded-lg bg-mist p-1.5 pr-1"
                aria-live="polite"
              >
                <span className="relative h-10 w-13 shrink-0 overflow-hidden rounded-sm bg-well">
                  {u.final ? (
                    <ImageBrokenIcon className="absolute inset-0 m-auto size-5 text-slate" />
                  ) : (
                    <img src={u.url} alt="" className="size-full object-cover opacity-50" />
                  )}
                  {!u.error && (
                    <CircleNotchIcon
                      weight="bold"
                      aria-hidden
                      className="absolute inset-0 m-auto size-4.5 animate-spin"
                    />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{u.file.name}</span>
                  <span className={cx('block text-sm', u.error ? 'text-stop' : 'text-slate')}>
                    {u.error ?? 'Uploading'}
                  </span>
                </span>
                {u.error && !u.final && (
                  <IconButton size="sm" label={`Try ${u.file.name} again`} onClick={() => retry(u)}>
                    <ArrowClockwiseIcon weight="bold" />
                  </IconButton>
                )}
                {u.error && (
                  <IconButton size="sm" label={`Remove ${u.file.name}`} onClick={() => drop(u.key)}>
                    <XIcon weight="bold" />
                  </IconButton>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-center gap-2.5">
            <Button
              size="sm"
              variant="soft"
              icon={<ImagesIcon weight="bold" />}
              disabled={disabled || count >= MAX_PHOTOS}
              onClick={pick}
            >
              Add photos
            </Button>
            <span className="text-sm text-slate">
              {count} of {MAX_PHOTOS}
              {uploading > 0 && `, uploading ${uploading}`}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

function PhotoRow({
  photo,
  doc,
  flagged,
  onFix,
  onRemoved,
  disabled,
}: {
  photo: DraftPhoto;
  doc: TripDocument;
  flagged: boolean;
  onFix: () => void;
  onRemoved: () => void;
  disabled: boolean;
}) {
  const [caption, setCaption] = useState(photo.caption);
  const row = useRef<HTMLLIElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!flagged) return;
    row.current?.scrollIntoView({ block: 'center' });
    field.current?.focus({ preventScroll: true });
  }, [flagged]);

  const update = useMutation({
    mutationFn: (change: { itemId?: string | null; caption?: string; isCover?: boolean }) =>
      save(() => data().photos.update({ photoId: photo.id, ...change })),
    onMutate: (change) => {
      patchPhotos(doc.id, (all) =>
        all.map((p) =>
          p.id === photo.id ? { ...p, ...change } : change.isCover ? { ...p, isCover: false } : p,
        ),
      );
    },
    onError: (error) => {
      toast({ tone: 'problem', message: errorText(error) });
      void queryClient.invalidateQueries({ queryKey: ['photos', doc.id] });
    },
  });
  const remove = useMutation({
    mutationFn: () => save(() => data().photos.remove({ photoId: photo.id })),
    onSuccess: () => {
      onRemoved();
      patchPhotos(doc.id, (all) => {
        const left = all.filter((p) => p.id !== photo.id);
        return photo.isCover ? left.map((p, i) => ({ ...p, isCover: i === 0 })) : left;
      });
      toast({
        key: 'photo',
        message: 'Photo removed',
        action: {
          label: 'Undo',
          run: () =>
            void save(() => data().photos.restore({ photoId: photo.id })).then(
              (photos) => patchPhotos(doc.id, () => photos),
              (error: unknown) => toast({ tone: 'problem', message: errorText(error) }),
            ),
        },
      });
    },
    onError: (error) => toast({ tone: 'problem', message: errorText(error) }),
  });

  return (
    <li
      ref={row}
      className={cx(
        'grid grid-cols-[5rem_minmax(0,1fr)_auto] gap-x-2 gap-y-1.5 rounded-lg p-1.5 sm:grid-cols-[6.25rem_minmax(0,1fr)_auto] sm:gap-x-2.5',
        flagged ? 'bg-stop-wash ring-1 ring-stop' : 'bg-mist',
      )}
    >
      <span className="relative h-15 overflow-hidden rounded-sm bg-well sm:row-span-2 sm:h-19.5">
        <img
          src={mediaUrl(photo.previewUrl)}
          alt={photo.caption || photo.fileName}
          className="size-full object-cover"
        />
        {photo.isCover && (
          <Tag tone="paper" className="absolute bottom-1 left-1 h-5 px-1.5">
            Cover
          </Tag>
        )}
      </span>
      <Input
        ref={field}
        aria-invalid={flagged || undefined}
        aria-describedby={flagged ? `${photo.id}-refused` : undefined}
        aria-label={`Caption for ${photo.fileName}`}
        placeholder="Caption"
        maxLength={300}
        disabled={disabled}
        className="col-span-3 h-9 px-2.5 sm:col-span-1 sm:col-start-2 sm:row-start-1"
        value={caption}
        onChange={(e) => setCaption(e.target.value)}
        onBlur={() => {
          if (caption.trim() === photo.caption) return;
          update.mutate({ caption: caption.trim() });
          if (flagged) onFix();
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <Select
        aria-label={`Stop shown in ${photo.fileName}`}
        disabled={disabled}
        className="col-start-2 row-start-1 h-9 self-center pl-2.5 sm:row-start-2"
        value={photo.itemId ?? ''}
        onChange={(e) => update.mutate({ itemId: e.target.value || null })}
      >
        <option value="">Whole trip</option>
        {doc.days.map((day, i) => {
          const stops = itemsInDay(doc, day.id).filter((s) => s.type !== 'note');
          return (
            stops.length > 0 && (
              <optgroup key={day.id} label={`Day ${i + 1}`}>
                {stops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </optgroup>
            )
          );
        })}
      </Select>
      <div className="col-start-3 row-start-1 flex items-center sm:row-span-2 sm:flex-col sm:justify-between">
        <IconButton
          size="sm"
          disabled={disabled}
          aria-pressed={photo.isCover}
          label={photo.isCover ? 'This is the cover' : `Use ${photo.fileName} as the cover`}
          onClick={() => !photo.isCover && update.mutate({ isCover: true })}
        >
          <StarIcon weight={photo.isCover ? 'fill' : 'bold'} />
        </IconButton>
        <IconButton
          size="sm"
          data-bin
          disabled={disabled || remove.isPending}
          label={`Remove ${photo.fileName}`}
          onClick={() => remove.mutate()}
        >
          <TrashIcon weight="bold" />
        </IconButton>
      </div>
      {flagged && (
        <p id={`${photo.id}-refused`} className="col-span-3 px-1 text-sm font-medium text-stop">
          {photo.caption
            ? 'Change this caption, or remove the photo.'
            : 'This photo cannot be public. Remove it to publish.'}
        </p>
      )}
    </li>
  );
}

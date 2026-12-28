import type { FeedEntry } from '@snaptrip/shared';
import { useState } from 'react';
import { mediaUrl } from '../lib/data/media.js';
import { cx } from './cx.js';

/** Photos this tab has shown. They are there at once the next time, also halfway a transition. */
const seen = new Set<string>();

type StoryPhoto = NonNullable<FeedEntry['cover']>;

/** A story photo that fades in over its placeholder and never leaves a broken image. */
export function Photo({
  photo,
  alt,
  className,
  sizes = '100vw',
  eager = false,
  style,
}: {
  photo: StoryPhoto | null;
  alt?: string;
  className?: string;
  sizes?: string;
  eager?: boolean;
  style?: React.CSSProperties;
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>(
    photo && seen.has(photo.url) ? 'ready' : 'loading',
  );
  const [url, setUrl] = useState(photo?.url);
  if (photo?.url !== url) {
    setUrl(photo?.url);
    setState(photo && seen.has(photo.url) ? 'ready' : 'loading');
  }
  return (
    <span
      className={cx(
        'relative block overflow-hidden bg-well',
        photo && state === 'loading' && 'animate-breathe',
        className,
      )}
      style={style}
    >
      {photo && state !== 'failed' && (
        <img
          src={mediaUrl(photo.url)}
          alt={alt ?? photo.caption}
          sizes={sizes}
          loading={eager ? 'eager' : 'lazy'}
          decoding={seen.has(photo.url) ? 'sync' : 'async'}
          draggable={false}
          ref={(img) => {
            if (!img?.complete || !img.naturalWidth || state !== 'loading') return;
            seen.add(photo.url);
            setState('ready');
          }}
          onLoad={() => {
            seen.add(photo.url);
            setState('ready');
          }}
          onError={() => setState('failed')}
          className={cx(
            'absolute inset-0 size-full object-cover transition-opacity duration-300',
            state === 'ready' ? 'opacity-100' : 'opacity-0',
          )}
        />
      )}
    </span>
  );
}

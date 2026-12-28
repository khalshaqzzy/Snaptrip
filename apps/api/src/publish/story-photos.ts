import type { PublicStorySnapshot, StoryPhoto } from '@snaptrip/shared';

/** Every photo of a story, wherever it stands. */
export const photosOf = (story: PublicStorySnapshot): StoryPhoto[] => [
  ...(story.cover ? [story.cover] : []),
  ...story.photos,
  ...story.days.flatMap((day) => day.stops.flatMap((stop) => stop.photos)),
];

/** The same story with other addresses for its photos. */
export function withAddresses(
  story: PublicStorySnapshot,
  address: (url: string) => string,
): PublicStorySnapshot {
  const moved = (photo: StoryPhoto) => ({ ...photo, url: address(photo.url) });
  return {
    ...story,
    cover: story.cover && moved(story.cover),
    photos: story.photos.map(moved),
    days: story.days.map((day) => ({
      ...day,
      stops: day.stops.map((stop) => ({ ...stop, photos: stop.photos.map(moved) })),
    })),
  };
}

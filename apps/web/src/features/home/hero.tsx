import { useState } from 'react';
import { cx } from '../../ui/cx.js';
import { Koper } from '../../ui/koper.js';
import { Obj, type ObjectName } from '../../ui/objects.js';
import { TripPrompt } from './prompt.js';

export interface Scene {
  key: string;
  chip: string;
  icon: ObjectName;
  prompt: string;
  day: number;
  /** What Koper packs for this trip, in the order it lands. */
  packed: readonly [ObjectName, ObjectName, ObjectName, ObjectName, ObjectName, ObjectName];
}

export const SCENES: readonly Scene[] = [
  {
    key: 'bali',
    chip: 'Bali',
    icon: 'gate',
    prompt:
      '4 days in Bali from Jakarta for 2 people, Feb 12–15, max Rp 8.5 million, coffee, temples and sunsets',
    day: 1,
    packed: ['gate', 'plane', 'cup', 'scooter', 'beach', 'tumpeng'],
  },
  {
    key: 'bandung',
    chip: 'Bandung',
    icon: 'mountain',
    prompt: 'Weekend di Bandung dari Jakarta buat berdua, naik mobil, budget 3 juta',
    day: 2,
    packed: ['mountain', 'cup', 'bed', 'car', 'camera', 'bowl'],
  },
  {
    key: 'tokyo',
    chip: 'Tokyo',
    icon: 'train',
    prompt: '5 days in Tokyo for a first visit, 2 people, by train and on foot',
    day: 3,
    packed: ['train', 'plane', 'bowl', 'shoe', 'bag', 'ticket'],
  },
  {
    key: 'labuan-bajo',
    chip: 'Labuan Bajo',
    icon: 'boat',
    prompt: 'Labuan Bajo 3 hari dari Surabaya, 4 orang, maksimal 20 juta',
    day: 5,
    packed: ['boat', 'camera', 'map', 'palm', 'mountain', 'beach'],
  },
];

/** Where the six objects rest around the prompt on wide screens. */
const SPOTS = [
  'left-[5%] top-[8%] size-[min(13vw,12rem)] -rotate-6',
  'right-[5%] top-[7%] size-[min(14vw,13rem)] rotate-6',
  'left-[14.5%] top-[43%] size-[min(9vw,8rem)] rotate-6',
  'left-[3.5%] bottom-[5%] size-[min(12.5vw,11.5rem)] rotate-3',
  'right-[3.5%] bottom-[5%] size-[min(13vw,12rem)] -rotate-3',
  'right-[14.5%] top-[42%] size-[min(9vw,8rem)] -rotate-6',
];

/** The first thing a visitor sees: one question, and a suitcase that packs the answer. */
export function Hero() {
  const [scene, setScene] = useState<Scene>(SCENES[0]!);
  const [mood, setMood] = useState<'ready' | 'happy'>('ready');
  return (
    <section
      className={cx(
        `day-${scene.day}`,
        'relative mx-3 overflow-hidden rounded-2xl bg-tint text-deep transition-colors duration-500 md:mx-6',
      )}
    >
      {scene.packed.map((name, i) => (
        <span
          key={`${scene.key}-${name}`}
          className={cx('absolute hidden animate-drop lg:block', SPOTS[i])}
          style={{ animationDelay: `${80 + i * 70}ms` }}
        >
          <Obj name={name} className="size-full" />
        </span>
      ))}
      <div className="relative mx-auto flex max-w-[43rem] flex-col items-center px-4 pt-10 pb-6 text-center md:pt-14 lg:pb-14">
        <h1 className="display text-4xl whitespace-nowrap max-sm:text-[2.375rem] sm:text-5xl">
          Where are we off to?
        </h1>
        <p className="mt-3 max-w-[31rem] text-lg font-medium text-deep/85 md:mt-4">
          Say a place, a few days and a budget. Snaptrip packs the plan: every stop, every ride and
          what it costs in rupiah.
        </p>
        <Koper
          mood={mood}
          className="relative z-10 mt-5 -mb-3 size-24 text-ink md:mt-7 md:size-28"
        />
        <TripPrompt
          scenes={SCENES}
          selected={scene.key}
          onPick={(next) => {
            setScene(next);
            setMood('happy');
          }}
        />
        <div className="mt-7 flex w-full max-w-sm items-end justify-between lg:hidden" aria-hidden>
          {scene.packed.slice(0, 5).map((name, i) => (
            <span
              key={`${scene.key}-${name}`}
              className="animate-drop"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <Obj name={name} className="size-14" />
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

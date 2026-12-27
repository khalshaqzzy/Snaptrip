import { useState } from 'react';
import { Link } from 'react-router';
import { formatIdr, minutes } from '../../lib/format.js';
import { mediaUrl } from '../../lib/data/media.js';
import { cx, dayClass } from '../../ui/cx.js';
import { DayStrip, Facts } from '../../ui/day.js';
import { EstimatePanel, EstimateStrip } from '../../ui/money.js';
import { Obj, ObjTile } from '../../ui/objects.js';
import { Tag } from '../../ui/tag.js';
import type { Scene } from './scenes.js';

/** What a message turns into: a real day panel, its budget and its place, all of it usable. */
export function PlanPreview({ scene }: { scene: Scene }) {
  // Opens on the second day, the first full one.
  const [number, setNumber] = useState(2);
  const [shown, setShown] = useState(scene.key);
  if (shown !== scene.key) {
    setShown(scene.key);
    setNumber(2);
  }
  // Every example has two days at least, and the new one may be shorter than the last.
  const day = scene.days[number - 1] ?? scene.days[1]!;
  const estimate = { people: scene.people, budget: scene.budget, costs: scene.costs };
  const cost = day.stops.reduce((sum, s) => sum + (s.cost ?? 0), 0);
  const travel = day.rides.reduce((sum, r) => sum + r.minutes, 0);
  return (
    <section
      aria-label={`Example plan: ${scene.title}`}
      className="grid min-w-0 grid-cols-1 gap-2 sm:gap-2.5 sm:max-lg:grid-cols-[minmax(0,1.32fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.32fr)_minmax(0,1fr)]"
    >
      <div
        className={cx(
          dayClass(number),
          'tinted relative order-2 flex min-w-0 flex-col rounded-2xl p-3 text-deep sm:p-3.5 sm:max-lg:order-none xl:order-none',
        )}
      >
        <Obj
          key={`${scene.key}-${number}-object`}
          name={day.object}
          className="absolute top-1.5 right-2.5 size-14 animate-land sm:-top-5 sm:right-2 sm:size-23 lg:max-xl:-top-1 lg:max-xl:size-18"
        />
        <div className="min-w-0 pr-16 pl-0.5 sm:pr-24">
          <p className="text-sm font-medium">Day {number}</p>
          <h2 className="display truncate text-xl" aria-live="polite">
            {day.title}
          </h2>
        </div>
        <DayStrip
          className="mt-2.5"
          value={number}
          onChange={setNumber}
          days={scene.days.map((d, i) => ({
            number: i + 1,
            weekday: d.weekday,
            date: d.date,
            stops: d.stops.length,
          }))}
        />
        <ol key={`${scene.key}-${number}`} className="mt-1.5 flex flex-1 flex-col text-ink">
          {day.stops.map((s, i) => (
            <li
              key={s.label}
              className="flex animate-rise flex-col"
              style={{ animationDelay: `${i * 80}ms` }}
            >
              <div className="flex items-center gap-2.5 rounded-lg bg-paper p-1.5 pr-3">
                <ObjTile name={s.object} className="size-9 rounded-sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{s.label}</span>
                  <span className="block text-xs text-slate">{s.time}</span>
                </span>
                {s.cost !== null && (
                  <span className="shrink-0 text-xs font-medium text-slate">
                    {s.cost ? formatIdr(s.cost) : 'Free'}
                  </span>
                )}
              </div>
              {day.rides[i] && (
                <div className="flex h-6.5 items-center gap-2.5 pl-1.5 text-xs font-medium text-deep">
                  <span className="relative flex w-9 items-center justify-center self-stretch">
                    <span aria-hidden className="absolute inset-y-0 w-0.5 bg-deep/20" />
                    <span className="relative grid size-6 place-items-center self-center rounded-full bg-paper">
                      <Obj name={day.rides[i].object} className="size-4.5" />
                    </span>
                  </span>
                  {minutes(day.rides[i].minutes)} {day.rides[i].by}
                </div>
              )}
            </li>
          ))}
        </ol>
        <Facts
          className="mt-2.5 px-0.5"
          facts={[
            { label: 'between stops', value: minutes(travel) },
            { label: `for ${scene.people} people`, value: cost ? formatIdr(cost) : 'Free' },
          ]}
        />
      </div>

      <EstimateStrip
        {...estimate}
        photo={mediaUrl(scene.photo)}
        title={scene.title}
        detail={`Example, ${scene.dates}`}
        className="order-1 sm:max-lg:hidden lg:order-3 xl:hidden"
      />
      <div className="flex flex-col gap-2.5 max-sm:hidden lg:max-xl:hidden">
        <div className="group relative min-h-28 flex-1 overflow-hidden rounded-2xl bg-well">
          <img
            key={scene.key}
            src={mediaUrl(scene.photo)}
            alt=""
            fetchPriority="high"
            className="absolute inset-0 size-full animate-fade object-cover transition-[scale] duration-300 ease-settle group-hover:scale-[1.025]"
          />
          <span className="scrim absolute inset-0" />
          <Tag tone="paper" className="absolute top-2.5 left-2.5">
            Example
          </Tag>
          <Link
            to={`/t/${scene.photo.split('/')[3]}`}
            className="absolute inset-0 flex flex-col justify-end rounded-2xl px-3.5 pb-3 text-white focus-visible:-outline-offset-4 focus-visible:outline-white"
          >
            <span className="display text-xl">{scene.title}</span>
            <span className="text-sm text-white/90">{scene.dates}</span>
            <span className="absolute top-2.5 right-2.5 flex h-6 items-center rounded-full bg-paper px-2.5 text-xs font-semibold text-ink">
              See a full trip
            </span>
          </Link>
        </div>
        <EstimatePanel {...estimate} />
      </div>
    </section>
  );
}

import { useState } from 'react';
import { formatIdr, minutes } from '../../lib/format.js';
import { mediaUrl } from '../../lib/data/media.js';
import { cx, dayClass } from '../../ui/cx.js';
import { DayStrip, Facts } from '../../ui/day.js';
import { MoneyPanel, MoneyStrip } from '../../ui/money.js';
import { Obj, ObjTile } from '../../ui/objects.js';
import { Tag } from '../../ui/tag.js';
import type { Scene } from './scenes.js';

/** What a message turns into: a real day panel, its budget and its place, all of it usable. */
export function PlanPreview({ scene }: { scene: Scene }) {
  // Opens on the second day, the first full one.
  const [number, setNumber] = useState(2);
  const day = scene.days[number - 1]!;
  const cost = day.stops.reduce((sum, s) => sum + (s.cost ?? 0), 0);
  const travel = day.rides.reduce((sum, r) => sum + r.minutes, 0);
  return (
    <section
      aria-label={`Example plan: ${scene.title}`}
      className="grid gap-2 sm:grid-cols-[minmax(0,1.32fr)_minmax(0,1fr)] sm:gap-2.5"
    >
      <div
        className={cx(
          dayClass(number),
          'tinted order-2 flex flex-col rounded-2xl p-3 text-deep sm:order-none sm:p-3.5',
        )}
      >
        <div className="flex items-start gap-2 pl-0.5">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Day {number}</p>
            <h2 className="display truncate text-xl" aria-live="polite">
              {day.title}
            </h2>
          </div>
          <Obj
            key={`${scene.key}-${number}`}
            name={day.object}
            className="-my-0.5 size-12 animate-rise"
          />
        </div>
        <DayStrip
          className="mt-2"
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
              style={{ animationDelay: `${i * 55}ms` }}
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
                    <Obj name={day.rides[i].object} className="relative size-5" />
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
            { label: `for ${scene.money.people} people`, value: cost ? formatIdr(cost) : 'Free' },
          ]}
        />
      </div>

      <div className="contents flex-col gap-2.5 sm:flex">
        <div className="relative order-1 h-29 overflow-hidden rounded-2xl bg-well sm:order-none sm:h-auto sm:min-h-36 sm:flex-1">
          <img
            key={scene.key}
            src={mediaUrl(scene.photo)}
            alt=""
            fetchPriority="high"
            className="absolute inset-0 size-full animate-fade object-cover"
          />
          <span className="scrim absolute inset-0" />
          <Tag tone="paper" className="absolute top-2.5 left-2.5">
            Example
          </Tag>
          <div className="absolute inset-x-3.5 bottom-3 text-white">
            <p className="display text-xl">{scene.title}</p>
            <p className="text-sm text-white/90">{scene.dates}</p>
          </div>
        </div>
        <MoneyPanel {...scene.money} ticks={36} className="rounded-2xl max-sm:hidden" />
        <MoneyStrip {...scene.money} className="order-3 rounded-2xl sm:hidden" />
      </div>
    </section>
  );
}

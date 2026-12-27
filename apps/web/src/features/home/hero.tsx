import { useState } from 'react';
import { PlanPreview } from './preview.js';
import { TripPrompt } from './prompt.js';
import { SCENES, type Scene } from './scenes.js';

/** One message on the left, the plan it becomes on the right. */
export function Hero() {
  const [scene, setScene] = useState<Scene>(SCENES[0]!);
  return (
    <section className="page grid grid-cols-1 items-center lg:max-xl:items-start gap-x-9 gap-y-4 pt-4 md:pt-8 lg:grid-cols-2 lg:pt-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.18fr)] xl:gap-x-14">
      <div className="min-w-0 lg:max-xl:pt-3">
        <h1 className="display text-[1.75rem]/[1.9375rem] tracking-[-0.036em] sm:text-4xl xl:text-5xl">
          Describe a trip. Get the days, the rides and the budget.
        </h1>
        <p className="mt-2 max-w-[27rem] text-slate max-sm:hidden md:mt-4 md:text-lg">
          Snaptrip turns one message into a plan you can edit, with every cost in rupiah.
        </p>
        <div className="mt-3 sm:mt-5 md:mt-6">
          <TripPrompt scenes={SCENES} selected={scene.key} onPick={setScene} />
        </div>
      </div>
      <PlanPreview scene={scene} />
    </section>
  );
}

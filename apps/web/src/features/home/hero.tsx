import { useState } from 'react';
import { PlanPreview } from './preview.js';
import { TripPrompt } from './prompt.js';
import { SCENES, type Scene } from './scenes.js';

/** One message on the left, the plan it becomes on the right. */
export function Hero() {
  const [scene, setScene] = useState<Scene>(SCENES[0]!);
  return (
    <section className="page grid items-center gap-x-14 gap-y-6 pt-5 md:pt-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.18fr)] xl:pt-10">
      <div className="min-w-0">
        <h1 className="display text-[2rem]/[2.125rem] tracking-[-0.036em] sm:text-4xl xl:text-5xl">
          Describe a trip. Get the days, the rides and the budget.
        </h1>
        <p className="mt-2.5 max-w-[27rem] text-slate md:mt-4 md:text-lg">
          Snaptrip turns one message into a plan you can edit, with every cost in rupiah.
        </p>
        <div className="mt-4 md:mt-6">
          <TripPrompt scenes={SCENES} selected={scene.key} onPick={setScene} />
        </div>
      </div>
      <PlanPreview key={scene.key} scene={scene} />
    </section>
  );
}

import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { useNavigate } from 'react-router';
import { intentText, useGate } from '../../app/session.js';
import { data, errorText, newId, queryClient } from '../../lib/data/client.js';
import { useDraft } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { Notice } from '../../ui/feedback.js';
import { Obj } from '../../ui/objects.js';
import type { Scene } from './hero.js';

/** Starts a trip from free text. Examples only fill the box; nothing is sent for the traveler. */
export function TripPrompt({
  scenes = [],
  selected,
  onPick,
}: {
  scenes?: readonly Scene[];
  selected?: string;
  onPick?: (scene: Scene) => void;
}) {
  const [prompt, setPrompt] = useDraft('draft:prompt');
  const box = useRef<HTMLTextAreaElement>(null);
  const gate = useGate();
  const navigate = useNavigate();
  const start = useMutation({
    mutationFn: async (text: string) => {
      const trip = await data().trips.create({ clientMutationId: newId('trip') });
      await data().runs.start({ tripId: trip.id, prompt: text, scope: null });
      return trip.id;
    },
    onSuccess: (tripId) => {
      setPrompt('');
      void queryClient.invalidateQueries({ queryKey: ['trips'] });
      void navigate(`/trip/${tripId}`);
    },
  });
  const text = prompt.trim();
  const submit = () => {
    if (!text) return box.current?.focus();
    gate(
      {
        ...intentText('plan_prompt'),
        action: { kind: 'plan_prompt', prompt: text },
        returnTo: '/',
      },
      () => start.mutate(text),
    );
  };

  return (
    <div className="w-full">
      <form
        className="rounded-xl bg-paper p-2.5 text-left text-ink transition-shadow focus-within:ring-3 focus-within:ring-ink"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor="trip-prompt" className="sr-only">
          Describe your trip
        </label>
        <textarea
          id="trip-prompt"
          ref={box}
          value={prompt}
          maxLength={4000}
          rows={2}
          placeholder="4 days in Bali for two, up to Rp 8,5 juta. Bahasa Indonesia works too."
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          className="field-sizing-content block max-h-48 min-h-18 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-lg placeholder:text-slate focus:outline-none"
        />
        <div className="flex justify-end">
          <Button type="submit" busy={start.isPending}>
            Plan this trip
          </Button>
        </div>
      </form>
      {start.error && (
        <Notice tone="stop" role="alert" className="mt-3 text-left">
          {errorText(start.error)}
        </Notice>
      )}
      {scenes.length > 0 && (
        <div
          role="group"
          aria-label="Examples that fill in the box"
          className="mt-4 flex flex-wrap justify-center gap-2"
        >
          {scenes.map((scene) => (
            <button
              key={scene.key}
              type="button"
              aria-pressed={scene.key === selected && prompt === scene.prompt}
              className="flex h-11 items-center gap-2 rounded-full bg-paper/60 pr-4 pl-2 font-semibold text-ink transition-colors hover:bg-paper aria-pressed:bg-paper"
              onClick={() => {
                setPrompt(scene.prompt);
                onPick?.(scene);
                box.current?.focus();
              }}
            >
              <Obj name={scene.icon} className="size-7" />
              {scene.chip}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';
import { useNavigate } from 'react-router';
import { intentText, useGate } from '../../app/session.js';
import { data, errorText, newId, queryClient } from '../../lib/data/client.js';
import { useDraft } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { Notice } from '../../ui/feedback.js';
import { Obj } from '../../ui/objects.js';
import type { Scene } from './scenes.js';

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
        className="rounded-xl bg-paper p-1.5 shadow-raised transition-shadow focus-within:ring-2 focus-within:ring-ink"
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
          placeholder="4 days in Bali for two, up to Rp 8,5 juta, coffee and temples"
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          className="field-sizing-content block max-h-40 min-h-15 w-full resize-none bg-transparent px-2.5 pt-2 pb-1 text-lg placeholder:text-slate focus:outline-none md:min-h-17"
        />
        <div className="flex items-center justify-between gap-3 pl-2.5">
          <span className="text-xs text-slate">English or Bahasa Indonesia</span>
          <Button type="submit" busy={start.isPending} className="rounded-lg">
            Plan this trip
          </Button>
        </div>
      </form>
      {start.error && (
        <Notice tone="stop" role="alert" className="mt-3">
          {errorText(start.error)}
        </Notice>
      )}
      {scenes.length > 0 && (
        <div
          role="group"
          aria-label="Examples that fill in the box"
          className="scroll-none -mx-4 mt-3 flex gap-1.5 overflow-x-auto px-4 py-0.5 sm:mx-0 sm:px-0"
        >
          {scenes.map((scene) => (
            <button
              key={scene.key}
              type="button"
              aria-pressed={scene.key === selected && prompt === scene.prompt}
              className="hit flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-paper pr-3 pl-2 text-sm font-medium shadow-card transition-colors hover:bg-well aria-pressed:bg-ink aria-pressed:text-white"
              onClick={() => {
                setPrompt(scene.prompt);
                onPick?.(scene);
                box.current?.focus();
              }}
            >
              <Obj name={scene.icon} className="size-4.5" />
              {scene.chip}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

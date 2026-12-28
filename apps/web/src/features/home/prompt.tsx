import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { intentText, useGate } from '../../app/session.js';
import { data, errorText, newId, queryClient } from '../../lib/data/client.js';
import { useDraft } from '../../lib/hooks.js';
import { Button } from '../../ui/button.js';
import { Notice } from '../../ui/feedback.js';
import { Obj } from '../../ui/objects.js';
import { toast } from '../../ui/toast.js';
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
  // One id per message, so a second try after an error cannot leave a second trip.
  const attempt = useRef({ text: '', id: '' });
  const start = useMutation({
    mutationFn: async (text: string) => {
      if (attempt.current.text !== text) attempt.current = { text, id: newId('trip') };
      const trip = await data().trips.create({ clientMutationId: attempt.current.id });
      await data().runs.start({ tripId: trip.id, prompt: text, scope: null });
      return trip.id;
    },
    onSuccess: (tripId) => {
      attempt.current = { text: '', id: '' };
      setPrompt('');
      void queryClient.invalidateQueries({ queryKey: ['trips'] });
      void navigate(`/trip/${tripId}`);
    },
  });
  const [hint, setHint] = useState(false);
  const text = prompt.trim();
  const pick = (scene: Scene) => {
    const typed = text && !scenes.some((s) => s.prompt === text) ? prompt : null;
    setPrompt(scene.prompt);
    setHint(false);
    onPick?.(scene);
    if (typed) {
      toast({
        key: 'example',
        message: 'Your text was replaced by the example',
        tone: 'info',
        action: { label: 'Undo', run: () => setPrompt(typed) },
      });
    }
    // On phones the keyboard would cover the plan that just changed.
    if (matchMedia('(pointer: fine)').matches) box.current?.focus();
  };
  const submit = () => {
    if (start.isPending) return;
    if (!text) {
      setHint(true);
      box.current?.focus();
      return;
    }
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
        {/* The space above stays still while a long message scrolls. */}
        <textarea
          id="trip-prompt"
          ref={box}
          value={prompt}
          readOnly={start.isPending}
          maxLength={4000}
          rows={1}
          placeholder="e.g. 4 days in Bali for two, Rp 8,5 juta"
          aria-describedby={hint ? 'prompt-hint' : undefined}
          onChange={(e) => {
            setPrompt(e.target.value);
            setHint(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          className="field-sizing-content mt-2 mb-1 block max-h-[6lh] min-h-8 w-full resize-none bg-transparent px-2.5 text-lg placeholder:text-slate focus:outline-none md:min-h-10"
        />
        <div className="flex items-center justify-between gap-3 pl-2.5">
          {hint ? (
            <span id="prompt-hint" role="alert" className="text-xs font-medium text-warn">
              Say where and for how long, or pick an example
            </span>
          ) : (
            <span className="text-xs text-slate">Write in English or Bahasa Indonesia</span>
          )}
          <Button type="submit" busy={start.isPending}>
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
          className="rail -mx-4 mt-1.5 flex gap-1.5 overflow-x-auto px-4 py-1.5 sm:-mx-1.5 sm:px-1.5"
        >
          {scenes.map((scene) => (
            <button
              key={scene.key}
              type="button"
              aria-pressed={scene.key === selected && prompt === scene.prompt}
              className="hit flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-paper pr-3 pl-2 text-sm font-medium shadow-card transition-[background-color,color,scale] hover:bg-well active:scale-[0.97] aria-pressed:bg-ink aria-pressed:text-white"
              onClick={() => pick(scene)}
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

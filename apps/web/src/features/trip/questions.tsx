import type { Questions } from '@snaptrip/shared';
import { CaretRightIcon, CheckIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { mediaUrl } from '../../lib/data/media.js';
import { Button } from '../../ui/button.js';
import { cx } from '../../ui/cx.js';
import { Input } from '../../ui/fields.js';
import { Obj, objectFor, ObjTile } from '../../ui/objects.js';
import { Tag } from '../../ui/tag.js';
import { usePlacePhoto } from '../explore/queries.js';
import { effectText } from './changes.js';
import { useTrip } from './context.js';
import { sendMessage } from './runs.js';
import type { Turn } from './turns.js';

type Question = Questions['questions'][number];
type Choice = Question['choices'][number];
/** The page itself offers this one, so Koper never has to. */
const DECIDE = 'You decide';

/** What Koper asks. One question is answered with one press, several are sent together. */
export function QuestionCard({ turn, onPage = false }: { turn: Turn; onPage?: boolean }) {
  const { id } = useTrip();
  const { questions } = turn.question!;
  const send = (text: string) => void sendMessage(id, text, turn.run.scope);
  const [only] = questions;
  if (questions.length === 1 && !only!.multiple) {
    return (
      <div className="flex flex-col gap-1.5">
        {only!.choices.map((c) => (
          <ChoiceButton
            key={c.id}
            question={only!}
            choice={c}
            onPress={() => send(`Use ${c.label}`)}
          />
        ))}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <Button size="sm" variant="soft" onClick={() => send(DECIDE)}>
            {DECIDE}
          </Button>
          {!onPage && <p className="text-sm text-slate">Or write something else below.</p>}
        </div>
      </div>
    );
  }
  return <Several questions={questions} onSend={send} />;
}

/** Answers to all of them in one message, each with its question. */
function Several({
  questions,
  onSend,
}: {
  questions: readonly Question[];
  onSend: (text: string) => void;
}) {
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [own, setOwn] = useState<Record<string, string>>({});
  const pick = (q: Question, choice: string) =>
    setPicked((all) => {
      const now = all[q.id] ?? [];
      const on = now.includes(choice);
      return {
        ...all,
        [q.id]: on ? now.filter((c) => c !== choice) : q.multiple ? [...now, choice] : [choice],
      };
    });
  const answerOf = (q: Question) =>
    [
      ...q.choices.filter((c) => picked[q.id]?.includes(c.id)).map((c) => c.label),
      own[q.id]?.trim() ?? '',
    ]
      .filter(Boolean)
      .join(', ');
  const answered = questions.filter((q) => answerOf(q)).length;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!answered) return onSend(DECIDE);
        onSend(
          questions.length === 1
            ? answerOf(questions[0]!)
            : questions.map((q) => `${q.question} ${answerOf(q) || DECIDE}`).join('\n'),
        );
      }}
    >
      {questions.map((q) => (
        <fieldset key={q.id} className="flex min-w-0 flex-col gap-1.5">
          <legend className={cx('mb-1.5 font-semibold', questions.length === 1 && 'sr-only')}>
            {q.question}
          </legend>
          {q.multiple && <p className="-mt-1 text-sm text-slate">Choose as many as you like.</p>}
          {q.choices.map((c) => (
            <ChoiceButton
              key={c.id}
              question={q}
              choice={c}
              pressed={picked[q.id]?.includes(c.id) ?? false}
              onPress={() => pick(q, c.id)}
            />
          ))}
          <Input
            aria-label={`Your own answer: ${q.question}`}
            placeholder="Something else"
            value={own[q.id] ?? ''}
            onChange={(e) => setOwn((all) => ({ ...all, [q.id]: e.target.value }))}
          />
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm">
          {answered ? 'Send answers' : DECIDE}
        </Button>
        {answered > 0 && answered < questions.length && (
          <p className="text-sm text-slate">Koper decides the rest.</p>
        )}
      </div>
    </form>
  );
}

function ChoiceButton({
  question,
  choice,
  pressed,
  onPress,
}: {
  question: Question;
  choice: Choice;
  /** Only where several answers are sent together. */
  pressed?: boolean;
  onPress: () => void;
}) {
  const { label, detail, effect } = choice;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onPress}
      className={cx(
        'group flex items-center gap-2.5 rounded-lg px-3 py-2 text-left shadow-card ring-1 transition-[background-color,box-shadow,scale] duration-150 ease-settle ring-inset hover:shadow-raised active:scale-[0.99]',
        pressed ? 'bg-mist ring-ink' : 'bg-paper ring-edge/45 hover:bg-mist hover:ring-ink',
      )}
    >
      <ChoiceArt label={label} place={/^(?:where|which area)\b/i.test(question.question)} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold">
          {label}
          {choice.id === question.suggestedId && <Tag>Koper’s pick</Tag>}
        </span>
        {detail && <span className="block text-sm text-slate">{detail}</span>}
        {effect && <span className="mt-0.5 block text-sm font-medium">{effectText(effect)}</span>}
      </span>
      {pressed === undefined ? (
        <CaretRightIcon
          weight="bold"
          className="size-3.5 shrink-0 text-slate transition-[transform,color] duration-150 ease-settle group-hover:translate-x-0.5 group-hover:text-ink"
          aria-hidden
        />
      ) : (
        <span
          aria-hidden
          className={cx(
            'grid size-5 shrink-0 place-items-center transition-colors duration-150',
            question.multiple ? 'rounded-xs' : 'rounded-full',
            pressed ? 'bg-ink text-white' : 'ring-1 ring-edge ring-inset',
          )}
        >
          {pressed && <CheckIcon weight="bold" className="size-3" />}
        </span>
      )}
    </button>
  );
}

/** The place itself, or a thing that stands for the choice. */
function ChoiceArt({ label, place }: { label: string; place: boolean }) {
  const photo = usePlacePhoto(label);
  const object = objectFor(label);
  if (photo) {
    return (
      <img
        src={mediaUrl(photo.url)}
        alt=""
        className="-my-0.5 -ml-1.5 size-11 shrink-0 animate-fade rounded-md object-cover"
      />
    );
  }
  if (place)
    return <ObjTile name="map" tone="bg-well" className="-my-0.5 -ml-1.5 size-11 rounded-md" />;
  return object === 'camera' ? null : <Obj name={object} className="size-7 shrink-0" />;
}

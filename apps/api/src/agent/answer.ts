import { bookingOf, computeLedger, isBooked, type Item, type TripDocument } from '@snaptrip/shared';
import { freeDays } from './changes.js';

const HEADLINE = 140;
const SUGGESTION = 60;

export interface Written {
  headline: string | null;
  text: string;
  suggestions: string[];
}

/** Takes the parts out of what the model wrote: a headline, the answer, and what could come next. */
export function readAnswer(written: string): Written {
  const lines = written
    .replace(/\r/g, '')
    .split('\n')
    .map((line) =>
      line
        // The page shows plain text.
        .replace(/^\s*#+\s*/, '')
        .replace(/\*\*|__|`/g, '')
        .trimEnd(),
    );
  const suggestions = lines
    .filter((line) => /^\s*> ?\S/.test(line))
    .map((line) => line.replace(/^\s*>\s*/, '').replace(/[.]$/, ''))
    .filter((line) => line.length <= SUGGESTION);
  const rest = lines.filter((line) => !/^\s*>/.test(line));
  while (rest.length && !rest[0]!.trim()) rest.shift();
  const first = rest[0]?.trim() ?? '';
  // Without a headline of its own the first sentence is one.
  const sentence = /^.*?[.!?](?=\s|$)/.exec(first)?.[0] ?? first;
  const isHeadline = first.length <= HEADLINE;
  const isShort = sentence.length <= HEADLINE;
  const headline = (isHeadline ? first : isShort ? sentence : shorten(sentence)).replace(/\.$/, '');
  // What had to be cut for the headline is still told in full.
  const left = isHeadline ? '' : isShort ? first.slice(sentence.length) : first;
  const text = [left, ...rest.slice(1)]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { headline: headline || null, text, suggestions };
}

const shorten = (sentence: string) =>
  `${sentence.slice(0, HEADLINE - 1).replace(/[\s,;:]+\S*$/, '')}…`;

/** At most two next steps. For a draft they follow from the plan; otherwise Koper's own come first. */
export function nextSteps(
  doc: TripDocument,
  written: string[],
  {
    draft,
    copy,
    edited,
    fares,
  }: { draft: boolean; copy: boolean; edited: boolean; fares: boolean },
): string[] {
  const { remainingIdr } = computeLedger(doc);
  const free = freeDays(doc).map((day) => `Day ${day}`);
  const over = remainingIdr !== null && remainingIdr < 0 ? ['Bring it under budget'] : [];
  // The page reads these words: they open the comparison or carry on with the empty days.
  const fill = free.length
    ? [`Fill ${new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(free)}`]
    : [];
  if (copy) return [...over, 'Review changes', 'Compare flights'].slice(0, 2);
  if (!edited && !draft) return written.slice(0, 2);
  const open = (type: Item['type']) =>
    Object.values(doc.items).some((i) => i.type === type && !isBooked(bookingOf(doc, i)));
  const compare = [
    ...(fares && open('flight') ? ['Compare flights'] : []),
    ...(open('stay') ? ['Compare stays'] : []),
  ];
  const all = draft
    ? [...over, ...fill, ...compare, ...written]
    : [...written, ...over, ...(doc.days.length > free.length ? fill : [])];
  return [...new Set(all)].slice(0, 2);
}

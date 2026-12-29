import {
  lacksFlight,
  bookingOf,
  computeLedger,
  formatIdr,
  isBooked,
  type Item,
  type TripDocument,
} from '@snaptrip/shared';
import { freeDays } from './changes.js';

const HEADLINE = 140;
const SUGGESTION = 60;
/** One star on each side of some words, where bold words have two. */
const ITALIC = /(?<![*\w])\*(?![\s*])([^*\n]+?)(?<!\s)\*(?![*\w])/g;

export interface Written {
  headline: string | null;
  text: string;
  suggestions: string[];
  /** The headline is only the start of a long sentence, which the text has in full. */
  cut: boolean;
}

/** Takes the parts out of what the model wrote: a headline, the answer, and what could come next. */
export function readAnswer(written: string): Written {
  const lines = written
    .replace(/\r/g, '')
    .split('\n')
    .map((line) =>
      line
        // The page knows bold words and bullets, and nothing else.
        .replace(/^\s*#+\s*(.*)$/, '**$1**')
        .replace(/^(\s*)[*•]\s+/, '$1- ')
        .replace(/^\s*(?:---+|\*\*\*+)\s*$/, '')
        .replace(/__|`/g, '')
        .replace(ITALIC, '$1')
        // One way of writing rupiah on the whole page: “Rp 2.965.915”, in English answers too.
        .replace(
          /\b(?:Rp|IDR)\.?\s?(\d{1,3}(?:,\d{3})+)(?![.,]?\d)/g,
          (_, digits: string) => `Rp ${digits.replaceAll(',', '.')}`,
        )
        .replace(/\bRp (?=\d)/g, 'Rp\u00a0')
        // What the model calls fares and stops among themselves means nothing to the traveler.
        .replace(/\s?\((?:fare |offer |stop )?[os]\d{1,2}\)/g, '')
        .trimEnd(),
    );
  const suggestions = lines
    .filter((line) => /^\s*> ?\S/.test(line))
    .map((line) =>
      line
        .replace(/^\s*>\s*/, '')
        .replace(/\*\*/g, '')
        .replace(/[.]$/, ''),
    )
    .filter((line) => line.length <= SUGGESTION);
  const rest = lines.filter((line) => !/^\s*>/.test(line));
  while (rest.length && !rest[0]!.trim()) rest.shift();
  const first =
    rest[0]
      ?.replace(/\*\*/g, '')
      .replace(/^\s*- /, '')
      .trim() ?? '';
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
  return {
    headline: headline ? short(headline) : null,
    text,
    suggestions,
    cut: !isHeadline && !isShort,
  };
}

/** Words that Koper says while it works. */
export const tidyWords = (written: string): string =>
  written
    .replace(/\r/g, '')
    .split('\n')
    .filter((line) => !/^\s*>/.test(line))
    .map((line) =>
      line
        .replace(/^\s*#+\s*/, '')
        .replace(/__|`/g, '')
        .replace(ITALIC, '$1'),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** A headline has two short lines on a phone. The exact amount is in the answer and on the page. */
const short = (headline: string) =>
  headline.replace(/\bRp\u00a0(\d{1,3}(?:\.\d{3}){2,})(?![.,]?\d)/g, (_, digits: string) => {
    const millions = Number(digits.replaceAll('.', '')) / 1e6;
    return `Rp\u00a0${ID_NUMBER.format(millions)}\u00a0jt`;
  });
const ID_NUMBER = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

const INDONESIAN =
  /\b(?:yang|dari|untuk|buat|hari|malam|tidak|nggak|enggak|gak|ga|aja|saja|saya|aku|kami|kita|dan|sama|dengan|berangkat|tanggal|tolong|bisa|mau|juta|liburan|orang|berdua|bertiga|ke|di|jadi|ganti|tambah\w*|hapus|pindah\w*|lebih|murah)\b/gi;
/** Buttons are in the language of the message, and one word can be a name. */
export const isIndonesian = (message: string): boolean =>
  new Set(message.toLowerCase().match(INDONESIAN)).size >= 2;

/** What a first plan is, when the model did not say so itself. */
export function draftHeadline(doc: TripDocument, indonesian: boolean): string {
  const { remainingIdr } = computeLedger(doc);
  const place = doc.brief.destinations.value[0];
  const n = doc.days.length;
  const amount = short(formatIdr(Math.abs(remainingIdr ?? 0)));
  const over = remainingIdr !== null && remainingIdr < 0;
  const flights = lacksFlight(doc);
  if (indonesian) {
    const money =
      remainingIdr === null
        ? ''
        : over
          ? `, lewat ${amount}`
          : `, sisa ${amount}${flights ? ' sebelum tiket' : ''}`;
    return `${n} hari${place ? ` di ${place}` : ''} tersusun${money}`;
  }
  const money =
    remainingIdr === null
      ? ''
      : `, ${amount} ${over ? 'over' : flights ? 'left before flights' : 'left'}`;
  return `${n} ${n === 1 ? 'day' : 'days'}${place ? ` in ${place}` : ''} drafted${money}`;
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
    indonesian,
  }: { draft: boolean; copy: boolean; edited: boolean; fares: boolean; indonesian: boolean },
): string[] {
  const say = (english: string, other: string) => (indonesian ? other : english);
  const { remainingIdr } = computeLedger(doc);
  const free = freeDays(doc).map((day) => `Day ${day}`);
  const over =
    remainingIdr !== null && remainingIdr < 0
      ? [say('Bring it under budget', 'Buat muat di budget')]
      : [];
  // The page reads these words: they open the comparison or carry on with the empty days.
  const fill = free.length
    ? [
        `${say('Fill', 'Isi')} ${new Intl.ListFormat(say('en-GB', 'id-ID'), { type: 'conjunction' }).format(free)}`,
      ]
    : [];
  const flights = say('Compare flights', 'Bandingkan penerbangan');
  if (copy) return [...over, say('Review changes', 'Lihat perubahan'), flights].slice(0, 2);
  if (!edited && !draft) return written.slice(0, 2);
  const open = (type: Item['type']) =>
    Object.values(doc.items).some((i) => i.type === type && !isBooked(bookingOf(doc, i)));
  const compare = [
    ...(fares && open('flight') ? [flights] : []),
    ...(open('stay') ? [say('Compare stays', 'Bandingkan penginapan')] : []),
  ];
  const all = draft
    ? [...over, ...fill, ...compare, ...written]
    : [...written, ...over, ...(doc.days.length > free.length ? fill : [])];
  return [...new Set(all)].slice(0, 2);
}

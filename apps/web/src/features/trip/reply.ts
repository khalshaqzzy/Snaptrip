/** What a short message says to a proposal that waits for an answer. */
export type Reply = 'approve' | 'reject' | 'adapt';

const NO_WORD = '(?:enggak|nggak|gak|ga|tidak)';
const SMALL = "please|thanks?|thank you|dong|aja|saja|deh|ya|yah|lah|sih|then|it'?s|that'?s";
/** Only what agrees with the first word may follow it. "No, remove it" is neither. */
const only = (first: string, ...then: string[]) =>
  new RegExp(`^(?:${first})(?:[\\s,.!]+(?:${[SMALL, ...then].join('|')}))*[\\s.!]*$`, 'i');

const REPLIES: [Reply, RegExp][] = [
  [
    'approve',
    only(
      'yes|yep|yeah|yup|ya|iya|ok(?:ay|e)?|sure|fine|approved?(?: it| anyway)?|go ahead|do it|setuju|boleh|lanjut(?:kan|in)?|gapapa',
      'setuju|boleh|silakan|approve(?: it)?|go ahead|do it|lanjut(?:kan|in)?|fine|ok(?:ay|e)?|good|sure',
      `gapapa|${NO_WORD} ?(?:apa-apa|papa)`,
      '(?:remove|delete|change|move|cancel) (?:it|them|that)|(?:di)?hapus(?:in)?|(?:di)?ganti(?:in)?|(?:di)?pindah(?:in|kan)?',
    ),
  ],
  [
    'reject',
    only(
      `no|nope|nah|not now|jangan|${NO_WORD}(?: ?(?:jadi|usah|perlu))?|batal(?:kan|in)?|cancel(?: (?:it|that))?|reject(?: it)?|decline|keep (?:it|my (?:plan|dates|flight|booking)|the (?:plan|dates))(?: as (?:it is|they are))?|leave it(?: as it is)?|don'?t(?: do (?:it|that))?`,
      `keep (?:it|my plan)|leave it|don'?t|jangan|not now|${NO_WORD} ?(?:jadi|usah|perlu)|dulu`,
    ),
  ],
  ['adapt', /^(?:please )?(?:work|find a way|cari jalan) around(?: it| that)?[\s.!]*$/i],
];
/** "Ok" after another answer may only mean that it was read. "Go ahead" can only mean the proposal. */
export const isClear = (message: string) =>
  !/^(?:ok(?:ay|e)?|sure|fine)[\s,.!]*$/i.test(message.trim());
export const replyIn = (message: string): Reply | null =>
  REPLIES.find(([, says]) => says.test(message.trim()))?.[0] ?? null;

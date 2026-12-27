/** What a short message says to a proposal that waits for an answer. */
export type Reply = 'approve' | 'reject' | 'adapt';

const TAIL =
  '(?:[\\s,.!]+(?:please|setuju|boleh|thanks?|thank you|approve(?: it)?|go ahead|do it|change (?:it|them)|keep (?:it|my plan)|leave it|dong|aja|saja|silakan))*[\\s.!]*$';
const REPLIES: [Reply, RegExp][] = [
  [
    'approve',
    new RegExp(
      `^(?:yes|yep|yeah|yup|ya|iya|ok(?:ay|e)?|sure|fine|approved?(?: it| anyway)?|go ahead|do it|setuju|boleh|lanjut(?:kan)?)${TAIL}`,
      'i',
    ),
  ],
  [
    'reject',
    new RegExp(
      `^(?:no|nope|nah|not now|tidak|jangan|enggak|nggak|gak|batal(?:kan)?|cancel(?: it)?|reject(?: it)?|decline|keep (?:it|my (?:plan|dates|flight|booking)|the (?:plan|dates))(?: as (?:it is|they are))?|leave it(?: as it is)?|don'?t(?: do it)?)${TAIL}`,
      'i',
    ),
  ],
  ['adapt', /^(?:please )?(?:work|find a way|cari jalan) around(?: it| that)?[\s.!]*$/i],
];
export const replyIn = (message: string): Reply | null =>
  REPLIES.find(([, says]) => says.test(message.trim()))?.[0] ?? null;

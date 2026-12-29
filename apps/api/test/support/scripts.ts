import {
  chooseOfferOps,
  itemsInDay,
  type Offer,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';
import type { Turn } from '../../src/runs/turn.js';
import type { ScriptedAgent } from './server.js';

/** Plays the scripts that the contract suite names in its messages, as the mock does. */
export const contractAgent: ScriptedAgent['script'] = async (turn) => {
  if (turn.kind === 'remix') return adaptCopy(turn);
  if (turn.prompt.includes('[slow]')) {
    await new Promise((resolve) => turn.signal.addEventListener('abort', resolve, { once: true }));
    return;
  }
  if (turn.prompt.includes('[ask]')) {
    await turn.emit({
      type: 'ask_user',
      data: {
        questionId: 'question-1',
        question: 'Where to?',
        choices: [
          { id: 'bali', label: 'Bali', detail: null },
          { id: 'lombok', label: 'Lombok', detail: null },
        ],
        suggestedId: 'bali',
      },
    });
    return { headline: 'One question first' };
  }
  if (turn.prompt.includes('[listen]')) {
    let said = await turn.takeJoined();
    while (!said.length) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      said = await turn.takeJoined();
    }
    return { headline: `Heard: ${said[0]!.prompt}` };
  }
  if (turn.prompt.includes('[long]')) return longWork(turn);
  if (turn.prompt.includes('[retry]')) {
    await turn.emit({ type: 'retrying', data: { state: 'waiting', attempt: 2, of: 3 } });
    await turn.emit({ type: 'retrying', data: { state: 'over', attempt: 2, of: 3 } });
    return { headline: 'Here I am' };
  }
  const { doc } = await turn.read();
  if (turn.prompt.includes('[approval]')) {
    const locked = Object.values(doc.items).find((item) => item.locked)!;
    await turn.edit([{ type: 'update_item', itemId: locked.id, patch: { startTime: '15:00' } }]);
    return { headline: 'This needs your yes' };
  }
  await turn.emit({
    type: 'plan',
    data: { steps: [{ id: 'day-1', label: 'Day 1', status: 'active' }] },
  });
  await turn.edit([visit(doc, `${turn.id}-a`, '09:00'), visit(doc, `${turn.id}-b`, '13:00')]);
  await turn.emit({ type: 'text.delta', data: { text: 'Two stops are in.' } });
  return { headline: 'Day 1 is drafted' };
};

/** Words in between, an answer with marks, and several questions at once. */
async function longWork(turn: Turn) {
  const { doc } = await turn.read();
  const [from, to] = itemsInDay(doc, doc.days[0]!.id);
  await turn.emit({ type: 'commentary', data: { text: 'First I look at the rides.' } });
  await turn.wishes((now) => [
    ...now,
    { id: `${turn.id}-wish`, text: 'Less time in the car', turnId: turn.turnId },
  ]);
  await turn.emit(
    {
      type: 'references',
      data: {
        stops: [{ id: 's1', itemId: from!.id }],
        times: [
          {
            id: 'r1',
            rides: { of: 'ride', fromItemId: from!.id, toItemId: to!.id },
            mode: null,
            beforeRunId: null,
          },
        ],
      },
    },
    { type: 'text.delta', data: { text: `From [[s1|${from!.label}]] it takes [[r1|]].` } },
  );
  const choice = (id: string, label: string) => ({ id, label, detail: null, effect: null });
  const choices = [choice('a', 'A lighter day'), choice('b', 'Another stay')];
  await turn.emit({
    type: 'questions',
    data: {
      questionId: 'question-2',
      intro: null,
      questions: [
        { id: 'q1', question: 'Which way?', multiple: false, choices, suggestedId: 'a' },
        { id: 'q2', question: 'What may go?', multiple: true, choices },
      ],
    },
  });
  return { headline: 'Over to you' };
}

/** A flight comes first, one stop is another one, and all of them were looked at. */
async function adaptCopy(turn: Turn) {
  const { doc, remix } = await turn.read();
  // Long enough for the page to see that work has begun.
  await new Promise((resolve) => setTimeout(resolve, 100));
  const { startDate, endDate } = doc.brief.dates.value!;
  const offer = fare(startDate, endDate);
  const kept = await turn.record([{ type: 'put_offers', offers: [offer] }], [], () => true);
  const { doc: priced } = await turn.read();
  const target = itemsInDay(priced, priced.days[0]!.id).find((item) => item.type === 'activity')!;
  let n = 0;
  await turn.edit([
    ...(kept ? chooseOfferOps(priced, offer, () => `${turn.id}-flight-${++n}`) : []),
    { type: 'update_item', itemId: target.id, patch: { label: 'Something else nearby' } },
  ]);
  await turn.noteRemix(Object.keys(remix!.originals), { [target.id]: 'Closed on your dates' });
  return { headline: 'Your copy is ready', suggestions: ['Review changes'] };
}

const visit = (doc: TripDocument, itemId: string, startTime: string): TripOp => ({
  type: 'add_item',
  itemId,
  dayId: doc.days[0]!.id,
  item: { type: 'activity', label: `Visit at ${startTime}`, startTime, durationMin: 60 },
});

function fare(startDate: string, endDate: string): Offer {
  const segment = (from: string, to: string, date: string, number: string) => ({
    from,
    to,
    departDate: date,
    departTime: '07:00',
    arriveDate: date,
    arriveTime: '09:00',
    carrier: 'Example Air',
    number,
  });
  return {
    offerRef: 'offer-1',
    amountIdr: 2_400_000,
    travelers: 2,
    outbound: [segment('SUB', 'DPS', startDate, 'XA1')],
    inbound: [segment('DPS', 'SUB', endDate, 'XA2')],
    checkedBags: 0,
    bookingUrl: 'https://www.kiwi.com/deep',
    capturedAt: new Date(Date.parse('2027-01-02T03:00:00Z')).toISOString(),
    outdated: false,
  };
}

import { parseTripPrompt } from '@snaptrip/shared';
import {
  fakeChatModel,
  textOf,
  toolAnswers,
  type Asked,
  type Round,
} from '../support/chat-model.js';
import type { FakeWeb } from '../support/web.js';

type Call = [name: string, input: unknown];
const edit = (...changes: object[]): Round => ({ calls: [['edit_trip', { changes }] as Call] });

/** What fills a day in any city. The hours leave room for rides and for a landing before noon. */
const DAY = [
  { type: 'activity', label: 'Old town walk', start_time: '14:00', cost_idr: 40_000 },
  { type: 'food', label: 'Dinner at the night market', start_time: '18:30', cost_idr: 90_000 },
];
const MORNING = [
  { type: 'food', label: 'Slow coffee', start_time: '08:30', cost_idr: 45_000 },
  { type: 'activity', label: 'Temple visit', start_time: '10:30', cost_idr: 60_000 },
];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Plays the model for the journeys in a browser. The agent, its tools and its rules are the real ones. */
export function playKoper(web: FakeWeb): void {
  fakeChatModel(web, async (asked) => {
    // Long enough for the page to show that work is going on.
    await wait(500);
    const { contents } = asked;
    const opening = contents.findLastIndex(
      (c) => c.role === 'user' && textOf(c).includes('Message of the traveler:'),
    );
    const said = textOf(contents[opening]);
    const message = said.split('Message of the traveler:\n').at(-1)!;
    const round = contents.slice(opening).filter((c) => c.role === 'model').length;
    if (/check my stops/i.test(message)) {
      await wait(1_500);
      return { text: 'Checked your stops' };
    }
    if (/coffee stop/i.test(message)) return coffee(round);
    if (/^Adapt this trip/.test(message)) return adapt(round, asked, said);
    return plan(round, asked, message);
  });
}

function coffee(round: number): Round {
  if (round) return { text: 'Added a coffee stop\n\nIt is on Day 2, after lunch.' };
  const stop = { type: 'food', label: 'Afternoon coffee', start_time: '16:15', duration_min: 45 };
  return edit({ do: 'add_stop', day: 2, cost_idr: 40_000, anyway: true, ...stop });
}

function plan(round: number, asked: Asked, message: string): Round {
  const trip = parseTripPrompt(message, Date.now());
  const days = trip.days ?? 3;
  if (round === 0) {
    return edit({
      do: 'set_trip',
      destination: trip.destination ?? 'Bali',
      ...(trip.origin && { origin: trip.origin }),
      ...(trip.dates && { start_date: trip.dates.startDate }),
      days,
      stated: ['destination', 'days'],
    });
  }
  if (round === 1) return { calls: [['search_flights', {}]] };
  if (round === 2) {
    const fares = toolAnswers(asked).join().includes('o1');
    return edit(
      ...(fares ? [{ do: 'use_fare', fare: 'o1' }] : []),
      ...(days > 1
        ? [
            {
              do: 'set_stay',
              label: 'Homestay in the centre',
              place: 'Homestay in the centre',
              nightly_min_idr: 400_000,
              nightly_max_idr: 600_000,
            },
          ]
        : []),
    );
  }
  if (round === 3) {
    const stops = Array.from({ length: days }, (_, i) =>
      // Flights land on the first day and leave on the last.
      [...(i ? MORNING : []), ...(i < days - 1 ? DAY : [])].map((stop) => ({
        do: 'add_stop',
        day: i + 1,
        ...stop,
        label: `${stop.label} ${i + 1}`,
        place: `${stop.label} ${i + 1}`,
      })),
    );
    return edit(...stops.flat());
  }
  return { text: `${days} days are planned\n\nI kept the mornings slow.` };
}

function adapt(round: number, asked: Asked, said: string): Round {
  if (round === 0) return { calls: [['search_flights', {}]] };
  if (round > 1) return { text: 'Your copy is ready\n\nI changed one stop.' };
  const first = /(s\d+) activity "/.exec(said)![1]!;
  const fares = toolAnswers(asked).join().includes('o1');
  return edit(...(fares ? [{ do: 'use_fare', fare: 'o1' }] : []), {
    do: 'change_stop',
    stop: first,
    label: 'Museum Puri Lukisan',
    place: 'Museum Puri Lukisan',
    cost_idr: 90_000,
    why: 'The first place is closed on your dates',
  });
}

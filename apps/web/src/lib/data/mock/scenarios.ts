import {
  addDays,
  itemsInDay,
  SnaptripError,
  type ApplyResult,
  type Offer,
  type RunEvent,
  type RunEventType,
  type TripDocument,
  type TripOp,
} from '@snaptrip/shared';

export interface ScenarioApi {
  prompt: string;
  emit<T extends RunEventType>(type: T, data: Extract<RunEvent, { type: T }>['data']): void;
  /** Waits while sending a heartbeat whenever 8 seconds pass without an event. */
  wait(ms: number): Promise<void>;
  /** Reads the trip, which also moves the agent's base version forward. */
  read(): TripDocument;
  edit(ops: TripOp[]): ApplyResult;
  offers(status?: 'live' | 'down'): {
    status: 'live' | 'cached' | 'unavailable' | 'not_needed';
    offers: Offer[];
  };
  markChecked(itemId: string): void;
  newId(): string;
}
type Outcome = { message: string; suggestions: string[] };
type Scenario = (api: ScenarioApi) => Promise<Outcome>;

const done = (message: string, suggestions: string[] = []): Outcome => ({ message, suggestions });

async function tool(
  api: ScenarioApi,
  name: string,
  label: string,
  ms: number,
  summary: string,
  outcome: 'ok' | 'degraded' = 'ok',
) {
  const callId = api.newId();
  api.emit('tool.started', { callId, tool: name, label });
  await api.wait(ms);
  api.emit('tool.finished', { callId, tool: name, outcome, summary });
}

function firstItem(api: ScenarioApi) {
  const doc = api.read();
  const item = doc.days.flatMap((d) => itemsInDay(doc, d.id))[0] ?? itemsInDay(doc, null)[0];
  if (!item) throw new SnaptripError('VALIDATION', 'Add a stop to the trip first');
  return item;
}

const coldStart: Scenario = async (api) => {
  api.emit('plan', {
    steps: ['Trip brief', 'Flights', 'Places', 'Days'].map((label, i) => ({
      id: `step-${i}`,
      label,
      status: i ? 'pending' : 'active',
    })),
  });
  await api.wait(300);
  const start = new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10);
  if (!api.read().brief.dates.value) {
    api.edit([
      {
        type: 'set_meta',
        patch: {
          title: { value: 'Bali trip' },
          destinations: { value: ['Bali'], provenance: 'stated' },
          origin: { value: 'Jakarta', provenance: 'assumed' },
          dates: { value: { startDate: start, endDate: addDays(start, 2) }, provenance: 'assumed' },
          timeZone: { value: 'Asia/Makassar' },
        },
      },
    ]);
  }
  await Promise.all([
    tool(api, 'search_flights', 'Checking Jakarta → Bali flights', 1200, 'Found 3 flights'),
    tool(api, 'search_places', 'Looking for temples and coffee', 900, 'Found places to visit'),
  ]);
  const found = api.offers();
  if (found.status !== 'not_needed') {
    api.emit('flight_offers', { offers: found.offers, source: found.status });
  }
  for (const [i, day] of api.read().days.entries()) {
    await api.wait(400);
    api.edit(
      ['Morning visit', 'Lunch stop'].map((label, n): TripOp => ({
        type: 'add_item',
        itemId: api.newId(),
        dayId: day.id,
        item: {
          type: n ? 'food' : 'activity',
          label: `${label} ${i + 1}`,
          startTime: n ? '13:00' : '09:30',
          durationMin: 90,
          placeId: `mock-place-${i}-${n}`,
        },
      })),
    );
  }
  api.emit('text.delta', { text: 'Your first draft is ready. ' });
  api.emit('text.delta', { text: 'Dates and origin are my assumptions.' });
  return done('Draft ready', ['Pick a flight', 'Add a place to stay']);
};

const slowTool: Scenario = async (api) => {
  await tool(api, 'compute_routes', 'Checking travel times', 25_000, 'Travel times checked');
  return done('Travel times are up to date');
};

/** Edits a stop after a pause; a traveler edit in between causes a conflict to adapt to. */
const concurrentEdit: Scenario = async (api) => {
  const item = firstItem(api);
  await tool(api, 'get_place_details', 'Checking opening hours', 3000, 'Opening hours checked');
  const patch = { label: 'Agent suggestion', notes: 'Suggested by the assistant' };
  const result = api.edit([{ type: 'update_item', itemId: item.id, patch }]);
  if (result.status === 'conflict') {
    const current = api.read().items[item.id];
    api.emit('text.delta', { text: `Kept your "${current?.label ?? 'edit'}".` });
  }
  return done('Checked your stops');
};

const approval: Scenario = async (api) => {
  const item = firstItem(api);
  await api.wait(200);
  api.edit([{ type: 'update_item', itemId: item.id, patch: { startTime: '15:00' } }]);
  return done('This change needs your approval');
};

const throttled: Scenario = async (api) => {
  await api.wait(500);
  throw new SnaptripError('RATE_LIMITED', 'The assistant is busy. Your trip is still editable.');
};

const kiwiDown: Scenario = async (api) => {
  const found = api.offers('down');
  await tool(
    api,
    'search_flights',
    'Checking flights',
    1000,
    'Live fares are unavailable right now',
    'degraded',
  );
  if (found.status !== 'not_needed') {
    api.emit('flight_offers', { offers: found.offers, source: found.status });
  }
  return done('Live fares are unavailable; the rest of the plan is ready');
};

const askUser: Scenario = async (api) => {
  await api.wait(200);
  api.emit('ask_user', {
    questionId: api.newId(),
    question: 'Which area would you like to stay in?',
    choices: [
      { id: 'ubud', label: 'Ubud', detail: 'Quiet, inland' },
      { id: 'sanur', label: 'Sanur', detail: 'Calm beach' },
    ],
  });
  return done('Waiting for your choice');
};

const research: Scenario = async (api) => {
  await tool(api, 'web_research', 'Reading local advice', 800, 'Found 1 source');
  api.emit('research_citations', {
    citations: [{ title: 'Example travel advice', url: 'https://example.com/advice' }],
    searchSuggestionsHtml: '<div>Example search suggestion</div>',
  });
  return done('Here is what I found');
};

/** Leaves the last stop unchecked when stopped early. */
const remix: Scenario = async (api) => {
  const ids = Object.keys(api.read().items);
  for (const [i, itemId] of ids.entries()) {
    await api.wait(500);
    if (i === 1) {
      const { label } = api.read().items[itemId]!;
      api.edit([{ type: 'update_item', itemId, patch: { label: `${label} (adapted)` } }]);
    }
    api.markChecked(itemId);
  }
  return done('Your version is ready');
};

/** Selected by a tag anywhere in the prompt; anything else plans a trip. */
const SCENARIOS: Record<string, Scenario> = {
  '[slow]': slowTool,
  '[concurrent]': concurrentEdit,
  '[approval]': approval,
  '[throttled]': throttled,
  '[kiwi-down]': kiwiDown,
  '[ask]': askUser,
  '[research]': research,
  '[remix]': remix,
  '[adapt]': async (api) => {
    await api.wait(300);
    return done('Kept your protected items');
  },
};

export function selectScenario(prompt: string): Scenario {
  const tag = Object.keys(SCENARIOS).find((t) => prompt.includes(t));
  return tag ? SCENARIOS[tag]! : coldStart;
}

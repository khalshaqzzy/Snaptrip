import { z } from 'zod';
import type { ToolSpec } from '../ai/chat-model.js';
import { ChangeSchema } from './changes.js';

/** What the traveler sees while a call runs. The first idea is from Oh My Pi (ADR 0009). */
const doing = z
  .string()
  .max(80)
  .optional()
  .describe(
    'label of the status line while the call runs, not your words to the traveler: 3 to 7 plain English words, like "Finding coffee near Ubud"',
  );
const say = z
  .string()
  .max(600)
  .optional()
  .describe(
    'your words to the traveler, in their language, shown at once while you go on. On the first call for a message, one or two sentences: how you understood it, what you look at first and why. Until your answer they read nothing else from you. Later only when something you found changes the plan, otherwise "". Also "" for a small request that this one call settles. It says what comes, never that the work is done: that is your answer',
  );
const Stops = z.string().describe('short name such as s3');
const DayNumber = z.int().min(1).max(60);
const Mode = z.enum(['DRIVE', 'TRANSIT', 'TWO_WHEELER', 'WALK', 'BICYCLE']);

export const TOOLS = {
  read_trip: {
    description:
      'Shows the plan as it is now, with its findings. Use it when a tool says that the traveler changed something.',
    input: z.object({}),
  },
  edit_trip: {
    description:
      'Changes the plan. It is the only way, and nothing is changed until it says "Done". Send everything that belongs together in one call: all stops of a day, or a whole rebuild. Changes are tried in order. Places are looked up, rides and opening hours are checked, and stops that would not work are left out with the reason, so nothing has to be searched or checked before. Booked, paid or locked stops, prices the traveler typed, and dates or a destination they stated need their yes, and so does replacing more than 40% of the stops in one message: such a call becomes a proposal and ends your turn, so send a large rebuild in one call and what needs no yes before it. With "try" nothing is saved: you get what it would cost, what it would solve or break and whether it needs a yes, and a name such as t1 for use_trial or for a choice of ask_user.',
    input: z.object({
      say,
      doing,
      changes: z.array(ChangeSchema).min(1).max(60),
      try: z.boolean().optional().describe('true: only try it, save nothing'),
    }),
  },
  use_trial: {
    description:
      'Saves changes that were tried before, by their name. It says so instead when they would do something else by now.',
    input: z.object({ say, trial: z.string().describe('short name such as t1') }),
  },
  diagnose_trip: {
    description: 'Checks the whole plan for times, opening hours, rides, nights and budget.',
    input: z.object({ say, doing }),
  },
  update_plan: {
    description:
      'Shows the traveler the steps of longer work, three or more, in the language they write in. Send the whole list each time, when you begin and whenever a step is done. Not for a first draft: its steps are shown already.',
    input: z.object({
      say,
      steps: z
        .array(
          z.object({
            label: z.string().min(1).max(60),
            status: z.enum(['pending', 'active', 'done', 'skipped']),
          }),
        )
        .min(1)
        .max(20),
    }),
  },
  search_flights: {
    description:
      'Looks for live fares for the origin, destination, dates and travelers of the plan. Set those first.',
    input: z.object({ say, doing }),
  },
  search_places: {
    description:
      'Checks that places you know by name exist near the trip, and gives each a short name for edit_trip. Give a day and a time to learn whether each is open then. Not for ideas: it cannot tell you what is around.',
    input: z.object({
      say,
      doing,
      names: z
        .array(z.string().min(2).max(200))
        .min(1)
        .max(8)
        .describe('name and area, like "Tirta Empul, Tampaksiring"'),
      day: DayNumber.optional(),
      start_time: z.string().optional().describe('HH:MM'),
    }),
  },
  get_place_details: {
    description:
      'Tells whether a stop, or a place from search_places, is open at certain times. It answers open or closed, never the hours themselves.',
    input: z.object({
      say,
      doing,
      stop: z.string().describe('short name such as s3 or p1'),
      day: DayNumber,
      start_times: z
        .array(z.string())
        .min(1)
        .max(4)
        .describe('HH:MM, checked for the nearest half hour'),
    }),
  },
  check_rides: {
    description:
      'Checks the rides of the whole trip, of some days or of some stops, all in one call. For each ride: fits, tight or too late, with every way to travel you name. It never tells you minutes. It hands out marks such as [[r1]] instead: copied into your answer, the traveler reads the minutes there.',
    input: z.object({
      say,
      doing,
      days: z.array(DayNumber).max(14).optional().describe('leave out for the whole trip'),
      rides: z
        .array(z.object({ from: Stops, to: Stops.describe('the stop right after it') }))
        .max(12)
        .optional()
        .describe('only these rides'),
      ways: z
        .array(Mode)
        .max(5)
        .optional()
        .describe('other ways to travel to compare with the planned one'),
      back_by: z
        .string()
        .optional()
        .describe(
          'HH:MM, a full or half hour: tells for each day whether the group is back at its stay by then',
        ),
      compare_with: z
        .int()
        .min(0)
        .optional()
        .describe(
          'tells whether rides got shorter or longer since an earlier plan: its number under "Earlier plans", or 0 for the plan before this message',
        ),
    }),
  },
  look_back: {
    description:
      'Shows the plan as it was before an earlier message, or how the plan differs from it now. Take the difference when some of what came later has to stay: it names what is new since then. Take it from the first plan too when they ask what all the changes did: it has both sums, and memory does not. To bring something back, use edit_trip.',
    input: z.object({
      say,
      plan: z
        .int()
        .min(0)
        .describe('number under "Earlier plans", or 0 for the plan before this message'),
      show: z.enum(['plan', 'difference']),
    }),
  },
  keep_in_mind: {
    description:
      'Remembers a lasting wish of the traveler for all later messages, or drops one that no longer holds: "back at the hotel by 19:00", "Mum walks slowly and tires fast". Write down the fact itself, not only the things you would rule out because of it: a list leaves out what is not on it. For what holds beyond this message and has no field in the plan. Not for facts such as dates, people or budget, and not for your own ideas. The traveler sees the list.',
    input: z.object({
      say,
      add: z
        .array(z.string().trim().min(3).max(200))
        .max(5)
        .optional()
        .describe('short, in the language of the traveler'),
      drop: z.array(z.string()).max(10).optional().describe('short names such as w1'),
    }),
  },
  web_research: {
    description:
      'Looks something up on the web: festivals, closures, rules, seasons, prices, what a place is like, whether food is halal. One clear question for each call; several calls can run at once. The sources are shown to the traveler.',
    input: z.object({ say, doing, question: z.string().min(5).max(400) }),
  },
  ask_user: {
    description:
      'Asks the traveler 1 to 3 questions in one card and ends your turn. Only for what the plan, a tool or the conversation cannot answer and where the answers lead to really different trips. Each question has 2 to 4 answers; the card always offers "You decide" and free words as well, so do not add those.',
    input: z.object({
      intro: z
        .string()
        .max(1_500)
        .optional()
        .describe(
          'what you found out and how you see it, before the questions; may be a few short paragraphs',
        ),
      questions: z
        .array(
          z.object({
            question: z.string().min(3).max(300).describe('in the language the traveler writes in'),
            choices: z
              .array(
                z.object({
                  label: z
                    .string()
                    .min(1)
                    .max(100)
                    .describe('works as an answer on its own, in the same language'),
                  detail: z
                    .string()
                    .max(200)
                    .optional()
                    .describe('what it brings, and what it costs or gives up: always both'),
                  trial: z
                    .string()
                    .optional()
                    .describe('name of a trial such as t1; the card then shows its cost and size'),
                }),
              )
              .min(2)
              .max(4),
            several: z.boolean().optional().describe('true when more than one can be chosen'),
            suggested: z
              .int()
              .optional()
              .describe(
                'number of the choice you would take, counted from 1; say why in the intro or its detail. Leave it out only when nothing speaks for one of them',
              ),
          }),
        )
        .min(1)
        .max(3),
    }),
  },
} as const satisfies Record<string, { description: string; input: z.ZodType }>;

export type ToolName = keyof typeof TOOLS;
export type ToolInput<T extends ToolName> = z.infer<(typeof TOOLS)[T]['input']>;
export const isTool = (name: string): name is ToolName => Object.hasOwn(TOOLS, name);

/** Can run next to each other. Everything else runs alone and in order. */
export const READS: ReadonlySet<ToolName> = new Set([
  'search_flights',
  'search_places',
  'get_place_details',
  'check_rides',
  'look_back',
  'web_research',
]);

/** Always the same list in the same order: it is part of the beginning that Vertex AI caches. */
export const TOOL_SPECS: ToolSpec[] = Object.entries(TOOLS).map(([name, tool]) => {
  const { $schema: _, ...parameters } = z.toJSONSchema(tool.input, { io: 'input' });
  // Asked for in every call, because a field that may be left out is left out. A call without it runs too.
  const required = [...('say' in tool.input.shape ? ['say'] : []), ...(parameters.required ?? [])];
  return {
    name,
    description: tool.description,
    parameters: { ...parameters, ...(required.length && { required }) },
  };
});

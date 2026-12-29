import { z } from 'zod';
import type { ToolSpec } from '../ai/chat-model.js';
import { ChangeSchema } from './changes.js';

/** What the traveler sees while a call runs. The first idea is from Oh My Pi (ADR 0009). */
const doing = z
  .string()
  .max(80)
  .optional()
  .describe(
    'what this call does, for the traveler: 3 to 7 plain English words, like "Finding coffee near Ubud"',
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
      'Changes the plan. Send everything that belongs together in one call, for example all stops of a day. Changes are tried in order. Places are looked up, rides and opening hours are checked, and stops that would not work are left out with the reason, so nothing has to be searched or checked before. The answer tells what was done.',
    input: z.object({ doing, changes: z.array(ChangeSchema).min(1).max(20) }),
  },
  diagnose_trip: {
    description: 'Checks the whole plan for times, opening hours, rides, nights and budget.',
    input: z.object({ doing }),
  },
  update_plan: {
    description:
      'Shows the traveler the steps of longer work, three or more. Send the whole list each time. Not for a first draft: its steps are shown already.',
    input: z.object({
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
    input: z.object({ doing }),
  },
  search_places: {
    description:
      'Checks that places you know by name exist near the trip, and gives each a short name for edit_trip. Give a day and a time to learn whether each is open then. Not for ideas: it cannot tell you what is around.',
    input: z.object({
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
  compute_routes: {
    description:
      'Checks the rides of a day, or one ride with other ways to travel. It says fits, tight or late, never minutes.',
    input: z.object({
      doing,
      day: DayNumber,
      from: Stops.optional(),
      to: Stops.optional(),
      modes: z.array(Mode).max(5).optional(),
    }),
  },
  web_research: {
    description:
      'Looks something up on the web: festivals, closures, rules, seasons, what a ticket costs. One clear question. The sources are shown to the traveler.',
    input: z.object({ doing, question: z.string().min(5).max(400) }),
  },
  ask_user: {
    description:
      'Asks the traveler one question with 2 to 4 answers to choose from, and ends your turn. Only when the work cannot go on without the answer.',
    input: z.object({
      question: z.string().min(3).max(300).describe('in the language the traveler writes in'),
      choices: z
        .array(
          z.object({
            label: z
              .string()
              .min(1)
              .max(100)
              .describe('works as an answer on its own, in the same language'),
            detail: z.string().max(120).optional(),
          }),
        )
        .min(2)
        .max(4),
      suggested: z
        .int()
        .optional()
        .describe(
          'number of the choice you would take, counted from 1, when their message or plan gives a reason. Put the reason in its detail',
        ),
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
  'compute_routes',
  'web_research',
]);

/** Always the same list in the same order: it is part of the beginning that Vertex AI caches. */
export const TOOL_SPECS: ToolSpec[] = Object.entries(TOOLS).map(([name, tool]) => {
  const { $schema: _, ...parameters } = z.toJSONSchema(tool.input, { io: 'input' });
  return { name, description: tool.description, parameters };
});

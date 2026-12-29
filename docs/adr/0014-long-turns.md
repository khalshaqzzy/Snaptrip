# ADR 0014: Long turns, memory and grounded questions

- **Status:** Accepted and built; measured against the version before it with [evals](../evals/README.md)
- **Date:** 29 December 2026
- **Changed by:** [ADR 0015](0015-what-the-server-tells-koper.md): what tool results say, `say` required, answers shown while they are written
- **Changes:** [ADR 0009](0009-agent-loop.md). The one loop, edits tried on a copy and rules enforced by the engine stay as they are

## Context

Requests such as “make it feel like one trip” need many steps, and an answer that explains itself. The loop of ADR 0009 was made for
short ones:

- It ended after 12 rounds, 3 repeated calls or 3.5 minutes, always with “your time is up”, also when time was not the reason.
- One call compared the ways to travel for one ride only, so a question about the whole trip used up the rounds.
- An answer had 60 words at most. What the model wrote beside its calls was dropped.
- The next message saw the last six messages as short lines. What had been looked up or decided was gone, `s3` could be another stop, and a
  lasting wish had no place.
- Questions came without anything looked up first, and the model could not say what a choice would cost.
- A message during a run could only stop it.

Codex, Oh My Pi and the Claude Agent SDK were read again for this. They let the model work until it is done, keep limits as a safety
net, say what they do on the way, look before they ask, and take in messages while they work.

## Decision

1. **Koper ends a turn when it is done.** 60 rounds and 12 minutes of work are a net, with a hard stop after 15 minutes. The model hears about them shortly before,
   and a forced answer gets the real reason. In the last two rounds or the last minute only calls that save something run.
2. **Koper speaks while it works.** Tools have a field `say`, and text beside calls counts as well. It goes to the page at once as `commentary`.
3. **A message during a run joins it** at the next step (`POST /api/runs/:id/steer`). If the run has ended or waits for a yes, the same request starts a new one.
4. **Options are tried before anybody is asked.** `edit_trip` with `try` works out cost, size, findings and the need for a yes on a copy, and saves nothing.
   `use_trial` carries it out. `ask_user` holds one to three questions, and a choice can name a trial: its figures come from the server.
5. **The conversation is kept.** Each run stores what was said, which calls were made and what they did, and later runs get it back as real messages.
   Stops keep their short names for the life of the trip. The plans before and after the last 30 runs are kept for `look_back`.
6. **Lasting wishes have a list** that the traveler sees and can shorten (`keep_in_mind`, “Koper keeps in mind” in the trip details).
7. **Travel times are filled in by the page.** The model gets a mark, `[[r1]]`, and the page asks Google for the minutes when the answer is read.
8. **Instructions describe judgment, tools describe themselves.** What only a first draft needs comes with an empty plan. A rule of the server that
   concerns one tool stands in the description of that tool, so a call is not sent in vain.

Nothing sorts messages, prescribes an order of steps or rewrites answers. What the model may not do is decided by the engine as before.

## Rationale

- Limits that are reached in normal work cut off the hard requests, which are the ones that show what a planner is worth.
- A field is filled in more reliably than free text beside calls. In live tries `gemini-3.8-flash` wrote such text in 3 of 6 long tasks, and in the first
  round of evals in none of 17 long turns.
- Real calls and plain lines as earlier turns did equally well live (6 of 6 each). Real calls were chosen, because they keep the exact input that a later
  message may refer to.
- A trial kept as a request can be run again on the plan of then. A stored result would be wrong after the next edit.
- Minutes of Google may neither be stored nor reach the model. A mark that the page fills in is the only way to answer “how much time did that save?”.

## Alternatives considered

- **A planning mode, or a first step that sorts requests:** rejected. It takes the decision from the model and fails on messages with two intentions.
- **A second model that improves the answer:** rejected. It costs time and can say what did not happen.
- **A summary of old turns by a model:** not needed. A long conversation about a trip fits; the oldest turns shrink to words and headlines when it does not.
- **Waiting inside the run for an answer:** rejected. The traveler may answer tomorrow, and a run holds the only slot of a trip.
- **`thinkingLevel: high`:** 129 s instead of 30 s for the same turn, without a better result.

## Implementation details

| Where | What |
| --- | --- |
| `apps/api/migrations/0004_long_turns.sql` | `agent_runs`: `transcript`, `trials`, `turn_end`; `trips`: `short_names`, `wishes` |
| `agent/koper.ts` | The loop, its limits and reminders; `Talk`, the messages of a turn and what is stored of them |
| `agent/toolbox.ts`, `tools.ts` | 14 tools. New: `use_trial`, `check_rides` (was `compute_routes`), `look_back`, `keep_in_mind` |
| `agent/history.ts` | Earlier runs as messages, each with what became of it: undone, approved, declined, stopped |
| `runs/transcript.ts`, `runs/ride-times.ts` | What may be stored of a run; the minutes behind a mark |
| `packages/shared/src/sse.ts` | Events `commentary`, `questions`, `steering`, `references`. `ask_user` stays for runs from before |

- **What is stored is an allowlist.** Each tool returns a text for the model and a second one, `did`, for later. Outcomes that follow from opening hours or
  travel times are only in the first. Thought signatures are in neither.
- **Earlier turns only grow**, so the provider can read them from its cache. The state of the trip comes after them, once for each message.
- **Amounts are checked against this turn**: the plan, trials and look-backs in it. An old answer is no source.
- **A batch of changes is tried as a whole.** What does not fit is left out, and changes that failed only because another one stayed where it was are tried
  once more.
- **An answer names stops with `[[s4|words]]`.** The page turns it into a link. A stop that is gone keeps its name as plain words.
- **`back_by` takes half hours and has a limited number of tries**, as opening hours do, so that no ride time can be found out by asking often.
- Undo of a message takes back the wishes it added. Wishes are not part of a story or a copy.
- Transcripts and plans of older runs are emptied after the last 30 of a trip, and with the trip.

## Consequences

- A turn can take minutes and costs more: about 0.60 US dollars for a conversation of six to ten long messages. `AI_DAILY_LIMIT_USD=3` ends the day after a few of
  them, so a public deployment needs about 25.
- More is stored about a trip. It is what the traveler and Koper wrote and what a trip holds anyway, and it is deleted with it.
- Answers cost Google requests when they hold travel times. Only the newest answer asks by itself.

## Validation plan

- Integration tests with a replaced model: joining, trials, questions, wishes, look-backs, names, a crash halfway, and marker values of Google that must not be
  in a transcript.
- The contract suite on the mock and the API; browser tests at two widths with axe.
- Eight long conversations with the real model against the version before, three times each. Result: [2026-12-29-old-and-new.md](../evals/2026-12-29-old-and-new.md).

## Risks

- A model can work for long without getting anywhere. Repeated calls are noticed once and then end the turn; the limits of time and money stand behind that.
- Longer answers can become noise. The quick check of the evals watches small requests.

## Follow-up work

- Raise `AI_DAILY_LIMIT_USD` with the release.
- Compare the judge with a person on ten pairs.
- Faults the evals still showed are taken up in [ADR 0015](0015-what-the-server-tells-koper.md).

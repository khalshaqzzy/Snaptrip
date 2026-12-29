# ADR 0009: The loop of the agent, its tools and what it is told

- **Status:** Accepted and built. Limits, memory, steering, the length of answers and some tools were changed by [ADR 0014](0014-long-turns.md); what results say, how people are counted and
  how an answer is shown by [ADR 0015](0015-what-the-server-tells-koper.md)
- **Date:** 28 December 2026

## Context

Koper answers questions about a trip and changes it, while the traveler watches the plan on the same page.
[ADR 0005](0005-run-lifecycle-and-persistence.md) says what a run guarantees and [ADR 0007](0007-deepseek-for-the-agent-loop.md) which
model works in it. This record settles the loop itself. Three agents that people use every day were read for it:
[Codex](https://learn.chatgpt.com/docs/app-server.md) ([its harness](https://openai.com/index/unlocking-the-codex-harness)),
[Oh My Pi](https://github.com/can1357/oh-my-pi) and the
[Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/agent-loop.md).

## Decision

1. **One loop.** The model asks for tools, reads their answers and goes on until it writes to the traveler. Nothing sorts messages
   beforehand and no second model rewrites the answer.
2. **What must hold is enforced where it happens.** Approvals, locks and prices are decided by the engine on every edit. The
   instructions only say how to behave well.
3. **An edit is tried on a copy first.** What cannot work is refused with a reason, before the traveler sees it. The rest is saved as one
   operation.
4. **The server says what it knows itself:** the steps of a first draft, prices, sums, and whether something fits.
5. **Every tool call gets an answer, also a failed one,** in words the model can act on.
6. **The model is told outcomes, never content of Google Maps.**

## Rationale

- A person who waits judges the first seconds. A step written by the server appears before the model has said anything.
- A model repairs what it is told precisely. “NOT done: The flight lands at 10:45” works better than an error code.
- Rules in instructions are followed most of the time. Rules in the engine are followed always.

## What was taken from the three agents

| Idea | From | Here |
| --- | --- | --- |
| Run until there are no more tool calls | all | The end of the loop. At most 12 rounds and 3.5 minutes, or 5 for a first plan; the last round has no tools |
| Each call says what it is for | Oh My Pi | The field `doing` becomes the line on the page: “Checking Jakarta to Bali flights for 2” |
| Reading in parallel, changing in order | Claude Agent SDK | Up to four lookups at once. Edits wait for each other |
| A refusal is a result, not an exception | Claude Agent SDK, Oh My Pi | `NOT done`, with the reason. A proposal that waits ends the turn |
| A call that was cut off is never run | Oh My Pi | The round is dropped and asked for again in smaller parts |
| Notice a loop | Oh My Pi | The same call again without a change in between is not run. After three the model has to answer |
| Refuse an edit of something that changed meanwhile | Oh My Pi | The edit of the traveler stays, and the model gets the new plan with the refusal |
| A check before the end | hooks of the Claude Agent SDK | New errors in the plan go back to the model, at most twice |
| A plan with steps that change state | Codex | The `plan` event. For a draft the server derives the steps from the trip |
| Items with a beginning and an authoritative end | Codex | `tool.started`, `tool.finished`, `ops.applied` after the commit |
| History kept by the server, streams that can be read again | Codex | Numbered events (ADR 0005) |
| A beginning that never changes, for the cache of the provider | Claude Agent SDK | Instructions and tools first, everything about this trip after them |
| A limit on money | Claude Agent SDK | Per day for everyone and per person |

## What was left out

| Idea | From | Why |
| --- | --- | --- |
| Steering: a message joins the turn that is running | Codex, Oh My Pi | The page has “Stop and send”. The new turn sees everything that was saved and goes on with an unfinished draft |
| “Allow for this session” | Codex | Every yes is about one change to one plan |
| Showing the answer while it is written | Codex | The page has one place for text, after the steps. Text between tool calls would end the route too early, so only the final answer is sent |
| Showing that a request is tried again | Codex | The contract has no event for it. Accepted for the connection of the web app |
| A suggested choice in a question | Oh My Pi | `ask_user` has no field for it. Accepted for the connection of the web app |
| Results of a tool while it runs | Oh My Pi | No lookup takes long enough |
| Another model when the first one fails | Oh My Pi | One provider was chosen on purpose. Editing by hand goes on |
| Summarising a long conversation | Codex, Claude Agent SDK | A turn starts from the plan and the last six messages, so it never gets long |
| Helpers with a task of their own | all | One trip is small enough for one loop |

The first five need a change of the page as well.

## Alternatives considered

- **Sorting messages by intent first:** rejected. It fails on messages with two requests and adds a call before the first sign of life.
- **Raw operations of the engine as tool input:** rejected. They have long ids and many fields. The model writes `add_stop` on
  “day 2”, and the server translates.
- **The whole trip as JSON for the model:** rejected. The plan as lines costs about a fifth and is easier to refer to: `s3`, `o1`, `f2`.
- **Keeping the messages of earlier turns:** rejected. Reasoning would have to be stored to send them back. Plain lines with what became of
  each answer are enough.

## Implementation details

`apps/api/src/agent`:

| File | Does |
| --- | --- |
| `koper.ts` | The loop, the opening message, the end of a turn |
| `prompt.ts` | The instructions |
| `tools.ts`, `toolbox.ts` | Ten tools: their input, and what they do |
| `changes.ts` | `Draft`: changes in the words of the model, tried on a copy |
| `plan-view.ts`, `findings.ts`, `names.ts` | The plan and its problems as short lines |
| `progress.ts` | The steps of a first draft |
| `history.ts`, `answer.ts` | Earlier messages; headline, text and next steps of an answer |
| `stays.ts` | The comparison of stays, one question outside the loop |

- An edit runs in this order: translate each change, repair with the fixes of `diagnoseTrip` what the new stops made impossible, leave
  out what still cannot work, save. A stop is blamed only when a problem names it or it lies between the two that are named.
- Nothing is planned before the landing or after the flight home, also when no ride is known.
- Prices of fares come from the stored offer. A cost the model gives is multiplied by the server and stays an estimate.
- A fare search that ends after dates, people or cities changed records nothing.
- More people or nights recount the estimates of stays, meals and entries. Those of transport stay, and the model is told which changed. ADR 0015
  replaced this with prices that know what they are for.
- A first draft that was stopped is finished in the next turn, after what the new message asks.
- An answer is a headline, a text and up to two next steps, read out of plain lines.

### What the model learns about places

The model may choose a stop, and the server finds its place. It hears “found”, “closed at that time”, “fits”, “tight”, “too late” or “far from the other
stops”. Asked times are rounded to half an hour and at most four are answered at once, so the hours of a place cannot be read out by
asking often. When a stop does not fit, the earliest start that works is named in steps of a quarter of an hour; the start time of a stop in
the plan is an outcome of the same kind.

### Text of others

Labels, notes, stories and web pages are quoted, cut in length and named as data in the instructions. The real protection is that the tools
can do nothing outside this trip and nothing that needs a yes. Web research is a question of its own that has no other tools; its
answer comes back as information, and the pages it names go to the page as sources ([ADR 0011](0011-one-model-provider.md)).

### Money in an answer

The page works out every total itself. Before an answer is sent, each amount in rupiah has to follow from the plan now, the plan before the
turn, or something the model has read; totals that are out of date do not count. An amount that does not is sent back once with the right
figures. If it is still there, its clause or sentence is left out (`agent/amounts.ts`).

## Consequences

- The behaviour can be tested without a model: tests play its part over HTTP.
- An answer appears at once at the end of a turn. The page types it out by itself.
- Every edit computes the findings of the plan several times. Places and routes come from memory, so this costs no calls.

## Validation plan

- Integration tests with a replaced model: a first draft, a stopped one, refusals, repairs, conflicts, loops, cut answers, a lost
  connection, an empty account, and marker values that must not reach the model, the database or the logs.
- With a key: the messages of `docs/api-and-agent-notes.md` in English and Indonesian, read by a person.

## Risks

- The check of names against Google's answer is by words. A place with a common name can be missed; then its hours are unknown.

## Follow-up work

- Run the scenarios live and compare the reasoning efforts.
- Together with connecting the web app, add an optional suggested choice to `ask_user` and an event that says that the model is asked
  again. Both change the contract, the API, the mock and the page at the same time.
- Steering a running turn stays an option for later. Showing the answer while it is written and an approval for a whole session are
  not planned.

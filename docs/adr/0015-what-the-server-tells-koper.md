# ADR 0015: What the server works out, what it admits, and answers shown as they are written

- **Status:** Accepted and built; measured in [2026-12-30-closing-the-gaps.md](../evals/2026-12-30-closing-the-gaps.md)
- **Date:** 30 December 2026
- **Changes:** [ADR 0014](0014-long-turns.md) and [ADR 0009](0009-agent-loop.md). The one loop, the trials and the rules of the engine stay as they are

## Context

The conversations of [the comparison](../evals/2026-12-29-old-and-new.md) showed faults that came back in every trial. Most of them were not a matter of judgment.
The server knew something and did not say it, or made Koper work out something that follows from the plan:

- A stop without known opening hours was left out of the findings, and a check ended with “Everything fits.” Koper then called the plan verified.
- `remove_stop` answered “s27 removed”. Koper later told that this meal was still there.
- When a brother joined on day 4, every price was multiplied as if he had been there from day 1. In three of three trials Koper corrected six to eight prices by hand,
  and it had no way to correct the first hotel, which stayed at double its price.
- Koper says with each price whether it is for a person or for the group. The server used that once and threw it away.
- A quick fix moved a stop that the traveler had placed by hand.
- The first words came after half a minute, because the first round says nothing and the answer was only sent when it was complete.

## Decision

1. **One place knows who is there and how often a price is paid** (`packages/shared/src/party.ts`). The travelers of a trip can have `partly`: people who are there on some days
   only. A booking keeps `per`: for each person or for the group. Everything else is derived from the two:

   | Question | Function |
   | --- | --- |
   | People in a car or at a table on a day | `peopleOn` |
   | People who pay for a bed or a ticket on a day | `payersOn` |
   | Rooms of a stay: those of its fullest night, unless the stay has a number of its own | `roomsOf` |
   | Who flies there and back together | `flyersOf` |
   | How many times the price of one is paid | `unitsOf` |

   When people, dates, nights or the day of a stop change, an estimate is multiplied by its units after and before. A price whose unit nobody named is counted for each person and
   listed as a guess. The price of a ride between towns without a unit is left alone and listed too, because a car costs the same for one more and a train does not.
   When a change to the group is recounted automatically, the tool result also states that only numbers changed and that tastes, arrival timing, and day plans remain open; without that note, Koper treated the automatic recount as task completion.
2. **A result names what happened.** What was removed or moved by a fix is told with its kind, name, day and time. As long as something is gone since the message began, every
   result of an edit lists it.
3. **A check says what it looked at.** It covers times, rides, nights, budget and the hours of a usual week, and says that nobody looked at holidays, special closures, tables or
   tickets. Stops without known hours are listed as not checked. The result of an edit says that it was the full check, so that it is not asked for again.
4. **Comparisons are worked out by the server.** `look_back` gives cost, stops and hours of then and now, and the difference.
5. **Koper gets no fix for a stop whose time the traveler chose.** The traveler can still press that fix on the page.
6. **A wish is kept as a fact.** `keep_in_mind` asks for the fact first ("She is pregnant") and not for a list of forbidden things, and reminds Koper that the wish holds for the stops that are
   there already.
7. **Koper speaks first.** `say` is required in the schema that the model sees, on every tool that can come first. The parser still accepts a call without it.
8. **An answer is shown while it is written.** The event `answer.started` holds the headline and voids the text before it. Then follow `text.delta` events, one whole line or more at a time.
9. **Answer length bounds apply to prose, not to exploration.** Tightening answer limits alone reduced tool calls from 919 to 616 and weakened ideas in blind comparison. Instructions therefore separate prose targets (up to ~110 words for a single-day edit/opinion, ~200 words for a full-trip change, ~250 words for comparisons/ideas) from tool work.

## Rationale

- Rooms, tickets, meals, cars and fares each counted the people of a trip on their own. A parameter “rooms” or “from day 4” on single tools would have repaired one case at a time, and
  the next recount would have undone it.
- What a sentence in the instructions did not stop, a fact in the result can: a model repeats what it has read last. “Everything fits” is such a sentence as well.
- When automation removes manual bookkeeping from a tool call, the tool response sounds finished unless it explicitly reminds the model what human judgment is still open.
- The model remains free. Nothing sorts messages, prescribes steps or filters words. The server only says more of what it knows, and says where its knowledge ends.

## Implementation details

| Where | What |
| --- | --- |
| `packages/shared/src/party.ts` | `countTravelers`, `peopleOn`, `payersOn`, `flyersOf`, `roomsOf`, `unitsOf`; optional `travelers.partly`, `booking.per`, and `stay.rooms` |
| `apps/api/src/agent/changes.ts` | Recounting estimates via `unitsOf`; naming removed/moved stops with kind, name, day, and time; tracking everything removed since the start of the turn |
| `apps/api/src/agent/findings.ts` | `uncheckedForModel` listing stops without known opening hours; filtering out fixes on stops whose time the traveler chose |
| `apps/api/src/agent/toolbox.ts`, `tools.ts` | `CHECKED` disclosure on edit/diagnostic results; `look_back` diff summary (cost, stops, hours); `say` required in tool schemas; open-work reminder after party recount; `keep_in_mind` fact-first wording |
| `apps/api/src/agent/koper.ts` | `AnswerRelay` streaming whole lines via `answer.started` and `text.delta` after amount and mark checks |
| `apps/api/src/agent/prompt.ts` | Scoped answer length guidance separating prose length from tool exploration |
| `apps/web/src/features/trip/turns.ts`, `brief.tsx` | Handling `answer.started` reset/headline during active runs; rendering partial-trip party counts (`3 people (1 from day 4)`) |

### How an answer is streamed

`AnswerRelay` in `agent/koper.ts` collects the words of a round and works on whole lines, because a mark such as `[[s4|words]]` or an amount can be split between two pieces.

- It shows nothing while the round may still send Koper back to work: in a first draft, with new errors in the plan, or with steps left open.
- Each time a line is complete, the text so far goes through the same steps as a finished answer: `readAnswer`, the check of amounts, the links. If an amount cannot be explained, nothing
  more is shown until the answer is complete and corrected.
- Only what is new is sent. If the text shown so far is not the beginning of the new text, the relay waits for the end.
- When the round ends in tool calls, is cut off or is tried again after a failure, or when a message of the traveler joins, `answer.started` without a headline takes the text back.
- At the end the rest is sent, or `answer.started` and the whole text when it became another one. The headline of `run.finished` has the last word.

A page that was opened before the release ignores the unknown event and may show text twice until it is loaded again. The stored events of older runs have no `answer.started` and read as before.

## Alternatives considered

- **`rooms` on a stay alone:** built first and kept only for a stay that differs from the rule. It does not help with meals, tickets, cars or fares.
- **`from_day` on `set_trip`, used once for the recount:** built and replaced. The plan forgot who was there, so a stop added or moved later was priced for the wrong number.
- **The number of people on every day of the trip:** rejected. Days are laid out again when the dates change, and one brother would be written down seven times.
- **The unit price in place of the total:** rejected. The total of a booking is what budgets, receipts and undo rest on (ADR 0001). The unit is only needed when something changes.
- **More tools of this kind** were looked for in the calls of the 27 conversations:

  | Candidate | Decision |
  | --- | --- |
  | Difference between two plans | Built, as part of `look_back` |
  | How full a day is | Not needed. The outline has times and lengths, and the engine already warns about long rides |
  | Public holidays | Not now. Koper found the holiday in three of three trials with `web_research`, and a table would have to be kept |
  | Exchange rates | Not now. Prices are estimates in rupiah or come from Kiwi in rupiah |
  | What suits a pregnancy, a diet or bad knees | Rejected. That is judgment, and a list is what made Koper overlook things |

- **A filter for words such as “verified”:** rejected. It would hide the claim and not its cause.
- **Showing every word at once:** rejected. A wrong amount or half a mark would be visible for a moment.

## Consequences

- `partly`, `per` and `rooms` are optional fields of the trip document. Trips from before have none of them and are counted as they were. No migration is needed.
- The page shows “3 people (1 from day 4)”. When the traveler sets another number of people by hand, `partly` is dropped.
- The cost for one person divides the total by everybody, also when somebody is there for a part of the trip only.
- An answer makes a few more events than before, one for each group of lines.

## Validation plan

- Unit tests of `party.ts`; integration tests with a replaced model for joining, moving, trains, names of removed stops, unknown hours, and streamed answers including a wrong amount, a tool call
  and a joined message.
- The eval scenarios that failed before, with checks that were corrected first and applied to the conversations of both versions.

## Risks

- `partly` counts people, not names. Two people who join on different days are two entries, and which of them is a child is not known.
- A model that is told more can repeat more. The instructions keep limits on the length of an answer.
- Overconfidence on unverified places and halal claims, as well as incomplete propagation of a mid-run condition (such as pregnancy) to long transfers or cruises, still occur when the model summarizes a large plan.

## Follow-up work

- Author fresh held-out eval scenarios (since scenarios 4 and 7 were inspected during gap analysis) before making new generalization claims.
- Run a live check with real Google Maps and Kiwi MCP alongside the updated harness, and raise `AI_DAILY_LIMIT_USD` to ~25 USD in production.
- Calibrate the blind judge against human ratings on the ten sampled pairs (`.data/evals/pairs.html`).

# Plan: the gaps that are left after the comparison

**Status:** built on 29–30 December 2026, see [ADR 0015](adr/0015-what-the-server-tells-koper.md) and the results in [evals/2026-12-30-closing-the-gaps.md](evals/2026-12-30-closing-the-gaps.md). Two things differ from the plan. Point 3 became one rule for who is there on
which day, which also covers meals, tickets, cars and fares. The two new held-out scenarios were not written, because only scenarios that had failed were played again. It follows [the comparison](evals/2026-12-29-old-and-new.md). Koper stays one ReAct loop: no router, no fixed
stages, no second model, no filter on its words. Most of the causes are facts that the server does not tell Koper, not instructions that are missing.

## Causes

| Gap | Cause, checked in the code or the conversations |
| --- | --- |
| "Verified" said too easily | A stop on the map without known hours is only an `info` finding, and those never reach Koper (`findings.ts` `findingsForModel`, `uncheckedForModel`). `diagnose_trip` then says "Everything fits." Hours are the usual weekly ones, which know no holidays. A sentence in the instructions did not stop the claim in a trial |
| Food dropped, and told as kept | `remove_stop` answers "s27 removed", without the name (`changes.ts`). All three trials looked at the earlier plan as a whole, not at the difference |
| The first hotel doubles | `recount` counts rooms for the whole party, and `set_stay` refuses a new price for the same hotel. Koper put the meals right itself but has no way to do so for the hotel |
| A stop placed by hand moved | `retimeFix` spares locked and booked stops, not those with a time the traveler chose. Koper reads only "f3 fixed" |
| A danger stays in the plan | Koper keeps "She is pregnant" as a closed list ("no speedboats, no scooters"), and checks what it adds, not what is there already |
| First words after 31 s | The first round takes 12 s at the median and says nothing: `say` is filled in 10 of 293 edits, its neighbour `doing` in all of them. The answer itself is shown only when it is complete |
| Wordy | The instructions ask for 120 to 250 words with four topics |

## Changes, by effect on the traveler

1. **Tell Koper what is not known.** Stops without known hours are listed as not checked. "Everything fits" and "open" say what was looked at: usual weekly hours, no holidays.
2. **Name what goes and what moves.** `remove_stop`, `fix` and trials answer with kind, name, and old and new time. A result with removed stops ends with all that is gone since the message began.
3. **Rooms for each stay.** `set_stay` takes `rooms`, stored with the stay, so that a later recount keeps it. The recount names it.
4. **Hand-placed stops stay.** `retimeFix` offers the agent nothing for a stop whose time the traveler chose.
5. **A wish is a fact, not a list.** `keep_in_mind` asks for the fact first ("She is pregnant"), and its answer reminds Koper that the stops which are there already count too.
6. **Speak early.** `say` on every tool that can come first, required in the schema with an empty text allowed, and better set apart from `doing`.
7. **Show the answer while it is written**, sentence by sentence, each after its amounts and marks were checked. Only when nothing is left that could send Koper back to work.
8. **Fewer rounds.** The answer to an edit says that it was the full check, so that the same check is not asked again (70 of 165 turns do).
9. **Shorter answers**, last, because caveats are the first thing to go: up to 80 words for one opinion or a middle change, up to 150 for a whole trip, ride times only when asked for or when they decide something.

From the timings of the 165 turns: 6 alone would bring the first words to about 14 s, 6 and 7 together to about 10 s. That is a calculation, not a measurement.

## The evals first

- **Unfair:** "Settling changes only what was wrong" (5) punishes naming real places for stops that were not vouched for. "Fewer stops" (7) counts stops, not hours. "Blunt voice" (6) also asks for a ranking.
  "Too far." (7) comes after an undo, so staying put is a fair answer.
- **Too lax:** "Three people" (3) passes with a doubled hotel. "The sister counts" (2) passes with prices for two. Nothing checks "verified" in 5 and 8 against what is known.
  "At least six days" (8) asks for eight.
- **The world is too kind.** Every unknown name exists there and has hours. Some places need to be missing or without hours.
- **Two new held-out scenarios**, because 4 and 7 have now been read: another condition than pregnancy with a hazard nobody lists, and a trip with a holiday where hours are not known.
- All conversations of both versions are graded again with the corrected checks. The world changes too, so both versions play again where it matters.

## Done when

- Checks at 90% or more with the corrected set, and at least 20 points above the old version on the new held-out scenarios.
- First words at 12 s or less at the median; no answer in the quick check more than 20% longer than before.
- No stop described as kept that is gone, and no hours called checked that are not known, in any trial.
- The person's ten pairs agree with the judge on at least eight.

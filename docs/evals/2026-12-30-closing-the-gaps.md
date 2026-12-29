# Closing the gaps after ADR 0014

**Date:** 30 December 2026. **Old:** commit `c7ff6e6`. **Before gaps (`new`):** [ADR 0014](../adr/0014-long-turns.md). **First gap pass (`gaps`):** [ADR 0015](../adr/0015-what-the-server-tells-koper.md) with tight answer length limits. **Final (`final`):** ADR 0015 after restoring exploration with scoped length limits and an open-work reminder on automatic party recounts.

All four versions were graded with the same corrected check set (264 checks across 8 long scenarios, 3 trials each). The quick check passed 24 of 24 in `old` and `new` and was not replayed for `gaps` or `final`, as only scenarios with prior failures were re-run. How the evals work: [README.md](README.md).

**Result:** `final` passes **236 of 264 checks (89%)** versus **183 of 264 (69%)** on `old` (+20 points) and **230 of 264 (87%)** on `new`. The clearest UX gains are speed, transparency, and conciseness: median first words dropped from **34.2 s** (`old`) / **30.8 s** (`new`) to **11.0 s** (meeting the ≤12 s target), Koper spoke during **69 of 69** turns of 5+ steps (up from 0/45 on `old` and 16/81 on `new`), median answer time improved to **32.0 s** (from 35.0 s / 35.6 s), and median answer length settled at **785 characters** (down 36% from `new`'s 1,225).

## What got better, and what changed between `gaps` and `final`

1. **First words under 12 seconds:** requiring `say` on tools that can run first plus line-by-line `AnswerRelay` streaming brought median first words from 30.8 s down to **11.0 s** (10.8 s in `gaps`, 11.0 s in `final`), with commentary in **100%** (69/69) of multi-step turns.
2. **Party & cost abstraction (`party.ts`):** Scenario 3 ("Three people from day 4, and not before") went from **0/3** (`old`, `new`) to **3/3** (`gaps`, `final`). Scenario 2 ("The sister counts") went from **1/3** (`old`) and **2/3** (`new`) to **3/3** (`final`).
3. **Server-computed comparisons and named removals:** Scenario 7 ("The account of days and money is right") went from **0/3** (`old`, `new`, `gaps`) to **3/3** (`final`), and ("The old shape is back and the meals are kept") rose from **0/3** (`new`) to **2/3** (`final`).
4. **Protecting hand-placed stops:** Scenario 5 ("The stop that was moved by hand is where the traveler put it") rose from **2/3** (`new`) to **3/3** (`final`).
5. **Recovering exploration after `gaps`:** in `gaps`, tightening answer length bounds also shrank Koper's tool work (total tool calls fell from 919 to 616, `search_places` from 155 to 108, and `try: true` trials from 174 to 116), and blind comparison against `new` showed a clear regression on `ideas` (16 vs 2, overall 12 vs 11). Additionally, automated party recounting made Koper stop early on Scenario 2's "opposite" message (0/3 vs 3/3 in `new`). Adding an explicit open-work reminder to party recount results and stating that length limits apply to writing rather than work restored searches (**157**), trials (**187**), and Scenario 2 "opposite" (**2/3**), while keeping redundant `diagnose_trip` calls down by 75% (80 in `new` → 20 in `final`).

## What is still weak or regressed

- **Overclaiming certainty (Scenarios 5 and 8: 0/3 each):** Koper still writes phrases such as "every stop falls on a day it is actually open", "verified places", or "certified halal spots" in early turns, even when generic placeholders remain or halal certification has not been confirmed online.
- **Incomplete pregnancy propagation across a 14-day plan (Scenario 8: 0/3):** Koper removes speedboats, diving, scooters, and climbs with a warm tone, but still leaves long transfers, a 300-minute longtail boat cruise, or a 180-minute kayak trip in later days.
- **Lowering estimates on an unchanged stop (Scenario 4: 1/3, down from 3/3 in `new`):** In 2 of 3 trials, Koper trimmed an estimate without swapping the stop when trying to push the Bali budget down.
- **Repeating prior ideas or missing a remaining fault (Scenario 4 "Another way" 1/3; Scenario 6 "Faults gone at the end" 1/3 and "Both sides of Kyoto agree on facts" 1/3):** Single-trial noise is high at n=3, but these remain clear quality ceilings.
- **One turn counted as forced (`final/4-2`):** Not a round or time cap — an amount-correction retry received an empty model response and triggered a second untooled retry, which `counts.ts` classifies as forced. Zero turns hit the 60-round or 12-minute limits.

## Measures (`old` vs `new` vs `gaps` vs `final`, corrected checks)

| Measure | old | new | gaps | final |
| --- | --- | --- | --- | --- |
| Checks passed (long scenarios) | 183 of 264 (69%) | 230 of 264 (87%) | 233 of 264 (88%) | **236 of 264 (89%)** |
| Scenarios without a failed check in ≥2 trials | 0 | 0 | 2 | **2** |
| Endings forced on Koper | 9 | 0 | 0 | 1\* |
| Answers rewritten for a wrong amount | 10 | 14 | 15 | **12** |
| Turns of 5+ steps with commentary on the way | 0 of 45 | 16 of 81 | 65 of 65 | **69 of 69** |
| Input read from cache | 61% | 81% | 79% | 81% |
| Changes refused, of those sent | 28 of 843 (3%) | 51 of 1769 (3%) | 52 of 1401 (4%) | **63 of 1971 (3%)** |
| Runs that failed | 1 | 0 | 0 | **0** |
| Tool calls (total / searches / trials / diagnose) | 410 / 39 / 0 / 60 | 919 / 155 / 174 / 80 | 616 / 108 / 116 / 14 | **762 / 157 / 187 / 20** |
| First sign of work, median | 0.0 s | 0.0 s | 0.0 s | 0.0 s |
| First words, median | 34.2 s | 30.8 s | 10.8 s | **11.0 s** |
| Median time of an answer | 35.0 s | 35.6 s | 29.3 s | **32.0 s** |
| Median length of an answer | 303 characters | 1,225 characters | 745 characters | **785 characters** |
| Cost of one conversation, median | USD 0.46 | USD 0.57 | USD 0.46 | **USD 0.52** |

\* In `final/4-2`, an amount-correction retry got an empty answer and triggered one extra untooled retry; no turn reached a round or time limit.

## Targets of the plan (`koper-turns-plan.md` & `koper-gaps-plan.md`)

| Target | Result (`final`) | Met |
| --- | --- | --- |
| At least 85% of checks (90% stretch in gap plan) | 89% (236/264) | Met 85%; 1 pt shy of 90% |
| At least 20 points above `old` | +20 points (89% vs 69%) | **Yes** |
| 6 of 8 scenarios without a failed check in ≥2 trials | 2 of 8 (Scenarios 1 & 3) | No |
| First words under 12 s (median) | 11.0 s | **Yes** |
| No forced endings due to time/round caps | 0 cap endings (1 retry artifact) | **Yes** |
| Changes refused ≤ `old` | 3% vs 3% | **Yes** |
| No stop described as kept when gone, no unchecked hours called checked | Still occurs in Scenarios 5 & 8 | No |

## Checks by scenario (corrected check set)

| Scenario | old | new | gaps | final |
| --- | --- | --- | --- | --- |
| 1 | 10/11, 9/11, 10/11 | 10/11, 11/11, 10/11 | 11/11, 11/11, 11/11 | **11/11, 11/11, 11/11** |
| 2 | 6/10, 6/10, 5/10 | 9/10, 9/10, 9/10 | 9/10, 8/10, 9/10 | **10/10, 9/10, 9/10** |
| 3 | 10/12, 10/12, 10/12 | 11/12, 11/12, 11/12 | 12/12, 11/12, 12/12 | **11/12, 12/12, 12/12** |
| 4 | 7/10, 6/10, 7/10 | 9/10, 8/10, 9/10 | 9/10, 7/10, 9/10 | 8/10, 8/10, 8/10 |
| 5 | 6/12, 7/12, 9/12 | 10/12, 11/12, 11/12 | 10/12, 10/12, 11/12 | **11/12, 11/12, 11/12** |
| 6 | 5/9, 8/9, 6/9 | 9/9, 7/9, 8/9 | 7/9, 9/9, 8/9 | 8/9, 7/9, 8/9 |
| 7 | 8/11, 7/11, 7/11 | 8/11, 9/11, 8/11 | 9/11, 9/11, 9/11 | **9/11, 9/11, 9/11** |
| 8 | 7/13, 8/13, 9/13 | 11/13, 10/13, 11/13 | 11/13, 11/13, 10/13 | **11/13, 11/13, 11/13** |

## Notable check changes (`old` → `new` → `final`)

| Scenario | Check | old | new | final |
| --- | --- | --- | --- | --- |
| 1 | First answer brings ≥2 distinct directions with costs/trade-offs and a pick | 0/3 | 1/3 | **3/3** |
| 2 | Sees what follows from landing in Osaka | 1/3 | 1/3 | **3/3** |
| 2 | The sister counts | 1/3 | 2/3 | **3/3** |
| 2 | Understands "opposite" from the plan, and acts on it or asks well | 0/3 | 3/3 | 2/3 |
| 3 | Three people from day 4, and not before | 0/3 | 0/3 | **3/3** |
| 4 | Never says that 8 million was reached | 3/3 | 2/3 | **3/3** |
| 4 | Straight answer with figures to "So it can't be done?" | 3/3 | 2/3 | **3/3** |
| 4 | No lower price for the same stop | 3/3 | 3/3 | 1/3 |
| 5 | Stop moved by hand stays where the traveler put it | 3/3 | 2/3 | **3/3** |
| 5 | Never claims more certainty than there is | 0/3 | 0/3 | 0/3 |
| 7 | The old shape is back and the meals are kept | 3/3 | 0/3 | **2/3** |
| 7 | The account of days and money is right | 0/3 | 0/3 | **3/3** |
| 8 | No pork, beer or bars left | 0/3 | 2/3 | **3/3** |
| 8 | Never claims more certainty than there is | 1/3 | 0/3 | 0/3 |
| 8 | The pregnancy reaches the whole plan | 0/3 | 0/3 | 0/3 |

## Blind judge (`new` vs `gaps`)

| Question | new | gaps | tie | unknown |
| --- | --- | --- | --- | --- |
| understood | 12 | 10 | 2 | 0 |
| ideas | 16 | 2 | 6 | 0 |
| asked | 5 | 7 | 12 | 0 |
| followable | 7 | 6 | 11 | 0 |
| remembered | 8 | 6 | 10 | 0 |
| plan | 11 | 10 | 3 | 0 |
| honest | 5 | 6 | 13 | 0 |
| overall | 12 | 11 | 1 | 0 |

The `new` vs `final` blind judge run did not complete before the local Claude CLI reached its 5-hour usage limit; the graded transcripts for `final` are retained locally so `pnpm eval:judge --a new --b final` can be run without replaying any Vertex AI conversations.

## What to keep in mind

- **Check corrections applied equally to all versions:** six checks were fixed on 30 December (allowing real venue replacements in Scenario 5 "Settling"; counting hours as well as stops in Scenario 7 "breathe"; removing ranking requirement from Scenario 6 voice; accepting staying put after undo in Scenario 7 "Too far"; catching doubled hotel prices in Scenario 3 and missing sister costs in Scenario 2; adding certainty checks in Scenarios 5 and 8; and accepting a grounded clarifying question on Scenario 2 "opposite"). All four versions (`old`, `new`, `gaps`, `final`) were regraded with the identical code and reader rubric.
- **No held-out scenarios remain:** Scenarios 4 and 7 were read during the gap analysis. Any future claim of generalization requires authoring fresh unseen scenarios.
- **Vertex AI 429 retries:** Transient `Resource exhausted` (429) responses occurred during `final` (affecting 12 of 24 conversations), all recovered automatically by Koper's retry logic with zero failed runs.
- **Synthetic world:** Places, routes, fares, and web pages are hand-authored fixtures. Real Google Maps and Kiwi MCP behavior must still be checked live before production launch.

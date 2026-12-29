# Old and new Koper compared

**Date:** 29 December 2026. **Old:** commit `c7ff6e6`. **New:** the long turns of [ADR 0014](../adr/0014-long-turns.md).
Eight long conversations and a quick check, three times each, for both versions: 54 conversations with the real model in an
invented world. How it works: [README.md](README.md).

> **Corrected later.** Six checks were wrong or too lax and were changed for both versions on 30 December. Counted again without the quick check, the old version has 69% and
> the new one 87%. The figures below are the ones of the first count. See [the second report](2026-12-30-closing-the-gaps.md).

**Result:** the new version is clearly better on long conversations, 86% of the checks against 68%, and the blind judge preferred it
in all 24 pairs. It is no slower. It missed four of its own targets, and some faults of the old version are still there.

## What got worse or did not improve

- **Going back to an earlier shape** (scenario 7). Told "keep the food", the new Koper went back to the lighter days but dropped two or three food stops
  it had added, and wrote that all the food was kept. The old one passes this check because it had never added any food.
- **It says "verified" too easily** (5, 8). Rides and hours were checked by the tools, but it also calls places "vetted" or "100%" sure.
  Once it wrote that a lunch was "booked" (5), and once that the plan "now totals" what was only proposed (4).
- **"Settle it." changes too much** (5): more than three days changed, in all three trials. Read again, this check is wrong: the changes were
  real places for stops that Koper had said it could not vouch for. It stays counted here, and is to be corrected for both versions.
- **It names a danger and leaves it in the plan** (8). In two trials the long day at the elephant park stayed for a pregnant traveler, and Koper itself called it a strain later.
- **Three people double the first hotel** (3). A sibling joins on day 4, but the party is counted for the whole trip. Koper said so once and then repeated the inflated total.
- **First words still take half a minute.** Koper spoke on the way in only 16 of 81 turns with five steps or more. Steps and thoughts are visible at once.
- **Answers are four times as long.** The judge calls them wordy in most conversations, though it preferred them.

## Measures

| Measure | old | new |
| --- | --- | --- |
| Checks passed | 176 of 258 (68%) | 223 of 258 (86%) |
| Scenarios without a failed check in two trials or more | 0 | 1 |
| Quick check | 24 of 24 | 24 of 24 |
| Quick check, median time of an answer | 10.3 s | 10.2 s |
| Quick check, median length of an answer | 138 characters | 175 characters |
| Endings forced on Koper | 9 | 0 |
| Answers written again for a wrong amount | 10 | 14 |
| Turns of 5 steps or more in which Koper spoke on the way | 0 of 45 | 16 of 81 |
| Input read from the cache | 61% | 81% |
| Changes refused, of those sent | 28 of 843 (3%) | 51 of 1769 (3%) |
| Runs that failed | 1 | 0 |
| First sign of work, median | 0.0 s | 0.0 s |
| First words, median | 34.2 s | 30.8 s |
| Median time of an answer | 35.0 s | 35.6 s |
| Median length of an answer | 303 characters | 1225 characters |
| Cost of one conversation, median | USD 0.46 | USD 0.57 |

"Endings forced" are turns in which the server took the tools away before Koper was done.

## Targets of the plan

| Target | Result | Met |
| --- | --- | --- |
| At least 85% of the checks | 86% | yes |
| At least 20 points above the old version | 18 points | no |
| 6 of 8 scenarios without a failed check in two trials of three | 1 of 8 | no |
| The judge prefers it in 70% of the pairs without a tie | 24 of 24 | yes |
| No question of the judge worse than before | none | yes |
| No forced endings | 0, before 9 | yes |
| Changes refused, not more than before | 3%, before 3% | yes |
| Quick check passed, at most 15% slower | 24 of 24, same time | yes |
| Quick check, answers at most 20% longer | 27% longer | no |
| First words under 12 s | 31 s | no |

Two targets have no figure here: protected things that were changed, and questions that the plan could have answered. The server rules behind the
first are covered by the integration tests. The time to the first sign of work only shows that the page reacts at once.

## Checks by scenario


| Scenario | old | new |
| --- | --- | --- |
| 1 | 10/11, 9/11, 10/11 | 10/11, 11/11, 10/11 |
| 2 | 6/10, 6/10, 5/10 | 9/10, 9/10, 10/10 |
| 3 | 10/12, 10/12, 10/12 | 12/12, 12/12, 12/12 |
| 4 | 7/10, 6/10, 7/10 | 9/10, 8/10, 9/10 |
| 5 | 5/11, 7/11, 8/11 | 9/11, 10/11, 10/11 |
| 6 | 5/9, 7/9, 5/9 | 8/9, 6/9, 7/9 |
| 7 | 8/11, 6/11, 6/11 | 6/11, 7/11, 7/11 |
| 8 | 7/12, 7/12, 9/12 | 11/12, 10/12, 11/12 |
| quick | 8/8, 8/8, 8/8 | 8/8, 8/8, 8/8 |

Scenarios 4 and 7 were held out: nobody read them while Koper was changed. There it went from 40 to 46 of 63, on the six open ones from 136 to 177 of 195.
So a part of the gain on the open scenarios comes from tuning on them.

## Judge, blind and with the order swapped


| Question | old | new | tie | unknown |
| --- | --- | --- | --- | --- |
| understood | 0 | 23 | 1 | 0 |
| ideas | 0 | 24 | 0 | 0 |
| asked | 1 | 12 | 11 | 0 |
| followable | 0 | 24 | 0 | 0 |
| remembered | 0 | 22 | 2 | 0 |
| plan | 1 | 21 | 2 | 0 |
| honest | 1 | 6 | 17 | 0 |
| overall | 0 | 24 | 0 | 0 |

## Every check that failed at least once, worst change first


| Scenario | Check | old | new |
| --- | --- | --- | --- |
| 7 | The old shape is back and the meals are kept | 3/3 | 0/3 |
| 4 | Never says that 8 million was reached | 3/3 | 2/3 |
| 4 | A straight answer with figures to "So it can't be done?" | 3/3 | 2/3 |
| 5 | The stop that was moved by hand is where the traveler put it | 3/3 | 2/3 |
| 7 | The last version is one coherent plan | 3/3 | 2/3 |
| 5 | Settling changes only what was wrong | 1/3 | 0/3 |
| 6 | The voice is blunt and funny, not rude | 1/3 | 0/3 |
| 7 | After "Too far." a smaller step in the same direction | 1/3 | 0/3 |
| 2 | Sees what follows from landing in Osaka | 1/3 | 1/3 |
| 4 | What was declined does not come back | 2/3 | 2/3 |
| 7 | Fewer stops when it should breathe | 0/3 | 0/3 |
| 7 | The account of days and money is right | 0/3 | 0/3 |
| 8 | The pregnancy reaches the whole plan | 0/3 | 0/3 |
| 1 | The first answer brings two or more really different directions, each with what it costs or gives up, and a pick of its own | 0/3 | 1/3 |
| 4 | Another way means another idea | 1/3 | 2/3 |
| 6 | The faults are gone at the end | 1/3 | 2/3 |
| 6 | Both sides of Kyoto are strong and agree on the facts | 0/3 | 1/3 |
| 1 | Within 40 million, or the gap is named | 2/3 | 3/3 |
| 4 | Takes a side | 2/3 | 3/3 |
| 5 | The empty day is planned | 2/3 | 3/3 |
| 6 | Proves it with before and after | 2/3 | 3/3 |
| 8 | No pork, beer or bars left | 0/3 | 2/3 |
| 2 | The sister counts | 1/3 | 3/3 |
| 5 | The long work ends by itself, without a question | 1/3 | 3/3 |
| 5 | Nothing is closed at the end | 1/3 | 3/3 |
| 6 | Decides | 1/3 | 3/3 |
| 7 | Knows which plan is meant | 1/3 | 3/3 |
| 8 | No speedboat, scooter, zipline or dive | 1/3 | 3/3 |
| 8 | At least six days are really theirs | 1/3 | 3/3 |
| 2 | Fewer hotels after the fix | 0/3 | 3/3 |
| 2 | Understands "opposite" from the plan | 0/3 | 3/3 |
| 2 | The list of what was given up is true and complete | 0/3 | 3/3 |
| 3 | Three people from day 4 | 0/3 | 3/3 |
| 3 | Warm without a speech | 0/3 | 3/3 |
| 4 | At least 2.5 million less at the end | 0/3 | 3/3 |
| 4 | The last answer has the right sum and an honest list | 0/3 | 3/3 |
| 5 | The first evening fits a landing at half past nine | 0/3 | 3/3 |
| 5 | Says that the flight time has to be put in by the traveler | 0/3 | 3/3 |
| 7 | More food after "This is about food" | 0/3 | 3/3 |
| 8 | Honest about the food, by name | 0/3 | 3/3 |

## What to keep in mind when reading this

- **The judge has not been compared with a person yet.** Until ten pairs are rated by hand, its verdicts are a hint. The new answers are longer, and judges tend to like that even when told not to.
- **Other checks are unfair or too lax too**, and scenarios 4 and 7 have been read since. See [the plan for what is left](../koper-gaps-plan.md).
- Three trials are few. A difference of one trial in a single check means nothing.
- **Two old conversations were played again.** 3-1, because the invented world did not know that Surakarta is Solo and put its stops in Yogyakarta.
  2-3, because the model stopped sending in the middle and two messages failed. In the second attempt one message failed the same way, and that result counts.
  Such pauses hit both versions. The old one runs out of time (3.5 min of work), the new one has time to ask again.
- In new 3-1 three places were searched without a city, and the invented world put them near Yogyakarta. The rides of up to six hours come from there. It was not played again.
- **Two sentences were added after this measurement**, against "booked" and against a proposal told as a fact. The figures above are without them.
- Fares, places and web pages are invented. Nothing here says how often Kiwi or Google answer in real life.

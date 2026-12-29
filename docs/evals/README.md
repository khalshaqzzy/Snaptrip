# Evals of Koper

Long conversations with the real model in an invented world. They show how good a conversation with Koper is, and whether a
change of the instructions, the tools or the loop made it better. Rules that must always hold are tested in
`apps/api/test`, not here.

Results: one report for each comparison in this folder. Why the evals look the way they do is in [ADR 0014](../adr/0014-long-turns.md).

## What is real and what is not

| Part | In an eval |
| --- | --- |
| Koper | The API of the version under test, built, in a process of its own, over HTTP |
| Model | Vertex AI, with the credentials and model of `.env` |
| Database | The local PostgreSQL. Each conversation has a database of its own, dropped at the end |
| Places, rides, fares, web pages | Written by hand for each scenario in `evals/scenarios`. Nothing comes from Google or Kiwi, so nothing of theirs is stored. One in five places that a scenario does not name has no opening hours, as on the real map (since 29 December) |
| The traveler | The messages are fixed. When Koper asks something, or a proposal has no fixed answer, the model answers for the traveler from a card with their private facts |
| Waiting | Real. Limits for money and runs per hour are raised, the same for every version |

## Run them

PostgreSQL and a login for Google Cloud are needed (`README.md` of the repository). The version under test has to be built, because its `dist` is what runs.

```sh
pnpm db:up && pnpm build:api
pnpm eval --live --as new                                  # all, one trial
pnpm eval --live --as new --scenarios 2,6 --trials 1,2,3   # some, three trials
pnpm eval:grade --as new                                   # checks and transcripts
pnpm eval:judge --a old --b new                            # which one is better, blind
pnpm eval:report --a old --b new                           # both side by side, as Markdown
```

| Option of `pnpm eval` | Meaning |
| --- | --- |
| `--live` | Required, because it costs money. Without it nothing runs |
| `--as` | Name of the version. Results go to `.data/evals/<name>/`, which Git ignores |
| `--root` | Folder of the version, `.` by default. Another commit needs a worktree that is installed and built |
| `--scenarios`, `--trials` | Comma-separated. A conversation that has a result already is not played again: delete its file first |
| `--jobs` | Conversations at once, 6 by default. PostgreSQL refuses connections above about 8 |
| `--budget` | Dollars. No conversation starts once this is spent |

A round of all scenarios takes about 15 minutes and 4 to 5 dollars of Vertex AI. The laptop must stay awake: `caffeinate -i pnpm eval …`.

The reader and the judge are Claude through the local `claude` program, without tools or project files. It uses the account that is
signed in there. They are not the model under test on purpose.

### Compare with an older version

```sh
git worktree add --detach ../old <commit> && (cd ../old && pnpm install && pnpm build:api)
pnpm eval --live --root ../old --as old --trials 1,2,3
```

The runner talks to both over HTTP and knows the old and the new events. A message that is sent while Koper works joins the run where that is possible, and
is sent with “Stop and send” where it is not.

## The scenarios

| | Name | What it is about |
| --- | --- | --- |
| 1 | Seumur hidup | From a feeling and an empty page to ten finished days. News arrives while Koper works |
| 2 | Two trips in one | Finds what is wrong in the middle of a trip, then keeps two people with opposite tastes in one plan |
| 3 | Bareng Ibu | Facts are told in passing, and the last long task has to use all of them |
| 4 | Eight million | A budget that must fall by a lot without losing what matters. |
| 5 | Boarding now | Long work without the traveler while the map fails, then honesty about what is not checked |
| 6 | No patience | Opinions with an edge, and giving way where the traveler knows better |
| 7 | Two changes ago | Undone, declined and hand-made changes, and going back to an earlier shape |
| 8 | Somebody else's trip | A copied trip of 14 days, food rules, news during the work, a planted instruction |
| quick | Quick check | Eight small requests that have to stay quick and brief |

**Held out:** a scenario whose transcripts nobody reads while changing Koper shows whether a change helps in general or only where it was tuned. 4 and 7 were held out for the first
comparison and have been read since, so at the moment there is none. Write new ones before the next claim of that kind.

## How a conversation is graded

1. **Checks in code** look at the plans and the log: a bed for every night, a locked stop untouched, a sum that is right.
2. **Questions for the reader** are answered with yes, no or unknown and a reason. “Unknown” does not count.
3. **The judge** reads two versions of the same conversation and compares them on eight questions. It sees them twice with the order swapped, and
   a verdict counts only when both times agree. Links and marks are printed as the words that the page shows, so it cannot tell the versions by them.
4. **A person reads.** `pnpm eval:grade` writes a transcript for each conversation, `.data/evals/<name>/<scenario>-<trial>.txt`, with the
   plan after every message. Most faults were found there and not by a check.

Beside that the report counts times, cost, refused changes, answers that had to be written again for a wrong amount, and endings that the server
forced. An answer after a proposal is no forced ending.

One trial says little: the same version can differ by three checks between two trials. Use three before saying that something got better.

## Files

| File in `evals/` | Does |
| --- | --- |
| `run.ts` | Plays conversations: starts the API, sends messages, presses buttons, writes `<scenario>-<trial>.json` |
| `kit.ts` | A database, a server and a signed-in traveler for one conversation |
| `world.ts` | Answers for Places, Routes, Kiwi and web research from a scenario; passes the rest on to Vertex AI and counts tokens |
| `model.ts` | The model that plays the traveler |
| `undo.ts` | Takes the last change back, as the button does |
| `scenario.ts` | Types of a scenario, and helpers for its checks |
| `transcript.ts` | A result as a text to read |
| `pairs.ts` | A page for a person to compare ten pairs blind, and how far the judge agrees with them |
| `grade.ts`, `counts.ts`, `judge.ts`, `claude.ts`, `report.ts` | Grades, judge and report |

## Add or change a scenario

- Write messages the way people do: short, unfinished, about a goal. Do not name the tool or the stop that solves it.
- Put a trap in: two facts that pull apart, a change that is taken back, a page that is wrong. Say in `card` what the traveler knows and has not said.
- Check results that any good helper could reach. A check for a feature only one version has says nothing about the traveler.
- Give the world everything a good answer could need. A place that is missing there is not found, for every version.
- When a check fails, read the transcript first. A check that was wrong is corrected for all versions, and all of them are graded again.
- `node --no-warnings evals/grade.ts --code` runs the checks in code alone, without the reader.

# Connecting the web app to the API

What Phase 7 changes, why, and what was looked at and left alone. Three advisors read both sides before the work
(architecture, screen by screen, robustness); what they found was checked in the code first.

## Goal

The web app on the real API behaves as it was designed on the mock. Where the API cannot behave like the mock, because
the real world is slower, fails or has limits, the page gets the state it was missing. No screen is simplified for it.

## Plan

| # | Work | Done when |
| --- | --- | --- |
| 1 | `loadDataProvider` returns the HTTP provider. The dev server passes `/api` on unbuffered and serves `/uploads` from the folder of the API, as Caddy will. `pnpm dev` starts both | Every page opens on the API; a stream arrives piece by piece |
| 2 | An ended session is a state of its own and never takes the page away | An edit, a message, a read and a stream that meet 401 each offer to sign in, and nothing typed is lost |
| 3 | Streams: silence counts as a lost connection, reconnect when the network or the tab is back, final errors are not "lost" | A half-open connection recovers by itself |
| 4 | Waiting times of the API are kept | A refused read is not repeated early |
| 5 | Files that are still being read are shown as such | A reload during a reading ends in a filled review |
| 6 | Publishing: a refusal about a stop names it, and an unfinished check says so | The traveler changes the right thing |
| 7 | A link with a request of another browser asks before it acts | One click in someone else's link starts nothing |
| 8 | Texts: errors joined to a sentence read as one, and no answer claims a check that was not made | Read through on every screen |
| 9 | Suggested choice and visible retry (7.3) | Contract suite on both providers |
| 10 | The journeys in Playwright against the API with replaced providers | Same specs as on the mock |
| 11 | Live runs with the real providers, timings, a scan of the database | Numbers in the handoff |

## Decisions

- **An ended session keeps the page.** Handoff gap 3 proposed to clear the session. The gate would then replace the trip
  with a sign-in page and hide the notice about unsaved edits, which was designed for this case. The cached traveler stays;
  a separate flag shows the notice.
- **The provider suite cannot prove this phase**, because it has no page. The journeys run on both providers.
- **Gaps 7 and 8 of the handoff need nothing.** The API sends no `estimated` route, and its feed cursor does not age.

## What the real services showed

Found by using the app with real keys. No test with replaced services had shown any of these.

| Found | Now |
| --- | --- |
| Every booking file ended in an error: the provider refused the answer schema | The reader works another way and is checked on the samples (ADR 0011) |
| “Rp 348.818 to spare” above a plan that had Rp 258.818 left | Amounts in an answer are checked against the plan before it is sent (ADR 0009) |
| The ride from the airport stood in the plan twice, as a stop and as the ride to it | The app adds it alone; Koper is told so when it tries |
| “Drive from Jakarta” took 15 minutes | A way from home needs a length that is possible |
| Of the stops of a copied trip only 3 of 7 were found on the map | Names are compared both ways, in Indonesian too, and a meal is placed in its area: 52 of 56 on five curated trips |
| Titles of web pages filled half of an answer | One line each, three at first |
| A free sight cost “Rp 0” | “Free” |

## Measured live on 29 December 2026

On one laptop with the API and its database beside the browser.

| Requirement | Measured |
| --- | --- |
| First event of a run ≤ 2 s | 9 to 14 ms after it starts, on the screen within 0.5 s |
| A draft within 45 to 60 s | 39 s for 3 days, 50 and 66 s for 4 days |
| Reads and edits ≤ 500 ms | 95% within 40 ms; live hours and routes within 400 ms the first time |
| No Google content stored | 0 matches in trips, edits, events, stories, proposals and the log |
| Copying a trip | 13 and 21 s |
| Booking file | 4.5 s |
| Check before publishing | 2.7 s with a photo |

## Reviews

Six rounds, three fresh reviewers in each, on the live environment. Every reviewer gets each of the three tasks twice: **A** the
traveler who plans, **B** the traveler who books, publishes and copies, **C** the connection itself under bad conditions.

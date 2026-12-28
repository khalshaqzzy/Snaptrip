# Session Handoff — Snaptrip

**Updated:** 29 December 2026 · **Branch:** `feat/connect-web-and-api`, from `main` (pull requests 1 to 3 are merged) ·
**Scope of session:** Phase 7, the web app on the real API with the real providers, and seven reviews of it

## State

| Area | In source | Tests pass | Live check |
| --- | --- | --- | --- |
| Phase 0 | yes | yes | Kiwi and Maps checked; OTA links not |
| 1.1 Design system, shell, home | yes | unit and type checks | — |
| 1.2 Sign-in, My trips, Saved | yes | unit and type checks | — |
| 1.3 Explore, story, publish, Remix | yes | unit, type and browser tests | — |
| 2 Trip page: schedule, budget, map, rides | yes | unit, type and browser tests | — |
| 3 Koper, flights, stays, booking files | yes | unit, type and browser tests | — |
| New trip page, Koper's route and “Left for you”, motion | yes | unit, contract, type and browser tests | — |
| Contract changes for the backend, shared geography, feed and views | yes | unit and contract tests | — |
| 4.1 Database, API core, health | yes | integration tests on PostgreSQL 17 | — |
| 4.2 Sign-in, sessions, unfinished requests | yes | integration tests with a replaced Google | up to the page of Google; the last step needs a person |
| 4.3 Trips, edits, undo, proposals, lifecycle of runs | yes | integration tests with a scripted agent | — |
| 5.1 Fares and booking sites | yes | integration tests with a replaced Kiwi | fares yes, Kiwi often does not answer; booking sites not |
| 5.2 Google places and routes | yes | integration tests with a replaced Google | yes, with the real map |
| 5.3 Koper on DeepSeek (ADR 0007, 0009, 0011) | yes | integration tests with a replaced model | yes |
| 5.4 Booking files and draft photos | yes | integration and unit tests with a replaced reader | yes, with the samples |
| 6 Explore, copies, publishing, contract suite over HTTP | yes | integration tests with replaced providers | yes |
| 7 Web app on the API, suggested choice, visible retry | yes | contract suite on both providers, journeys in a browser on both | yes, see `docs/integration.md` |

Nothing is deployed and there is no CI workflow.

## Verification (29 December 2026)

- `pnpm verify`: all 10 checks pass, 721 unit tests.
- `pnpm test:integration`: 182 tests pass on PostgreSQL 17.
- `pnpm test:e2e`: 100 passed, 2 skipped (keyboard only is checked at the laptop size), on the mock and on the API, at 1440 and 390 px.
- Live, with the keys of `.env`: planning, changing, research, a booking file, publishing, refusing a photo of a ticket, copying.
  Numbers in `docs/integration.md`.
- Reviews of the connected app: seven rounds are done and applied. The seventh ran without the real DeepSeek, as the owner asked.

## Where things are written down

- How the two halves were connected, what was measured live, and what the reviews changed or declined: `docs/integration.md`.
- What a change of the API must keep for the web app, screen by screen: `docs/web-and-api.md`. Shared functions and the behaviour of the
  agent: `docs/api-and-agent-notes.md`.
- Decisions: `docs/adr`. The reviews of the backend: `docs/backend-reviews.md`.
- The design and its rules: `docs/design/DESIGN.md`. What its reviews changed and declined: `docs/design/reviews.md`.

## Needs the account owner

1. **Sign in once with a real Google account** on `pnpm dev`. The client exists for `http://localhost:5173`. Before judges use it, the
   consent screen must be in Production and the client needs the address of the deployed app as origin and redirect.
2. **Booking sites.** Open the URLs in `scripts/spikes/ota.mjs` on a laptop and a phone. Until then the links open the sites without a
   filled search.
3. **Domain.** None is recorded. Needed before 9.1.
4. **Google account.** The Cloud project belongs to the account active in `gcloud`, which differs from the repository owner's. Confirm
   that this account should own and pay for it. The service account for Vertex AI is not needed any more and can be deleted.
5. **Cost of Google Maps.** The daily limits were raised on 29 December (Text Search from 300 to 2,000, ADR 0002) and the monthly counters
   allow more than the free part, as the owner asked. The Cloud budget alert is still at IDR 400,000 a month.
6. **Balance of DeepSeek: used up on 29 December.** Everything a model does runs on it, so planning, files and publishing stand still until it is
   topped up. Afterwards check live: a plan of ten days in Tokyo, Kyoto and Osaka, a plan for Karimunjawa with its ferry, a booking file with a hotel (it should get a pin).

## Read before continuing

- Lasting context, settled decisions and pitfalls: `.agents/MEMORY.md`.
- Provider results: `docs/spikes/provider-findings.md`. One of them matters every day:
  - Kiwi reports failures inside a successful response and failed most calls. The live demo cannot rely
    on a fresh fare.
- Engine rules: `docs/adr/0001-shared-trip-engine-and-undo.md`. Send one mutation at a time per trip.
- What the API must support for saving and for Koper's stream:
  `docs/adr/0003-edit-queue-and-replayable-runs.md`.
- Choices made where the documents disagreed:
  - Endpoint contracts and the provider type live in `packages/shared`; `apps/web` re-exports the type.
  - `locked` is its own field, not a `flexibility` value.
  - `NEEDS_APPROVAL` is a result, not an error. `UNAUTHORIZED` was added to the error codes.
  - The composer supports Stop and send (PRD FR-06).
  - Commute load is critical above 3.5 h, or above 2.5 h when it exceeds 30% of the active day.
- TypeScript stays on 6.0 because `typescript-eslint` does not support 7 yet.
- `pnpm secrets:scan` needs `gitleaks` on the machine.

## Next step

1. Phase 8: containers and the production stack on one machine (`implementationPhases.md`).
2. Fourteen of the 26 curated trips are still to be written (content ledger in `implementationPhases.md`).

A development database of before 29 December needs `pnpm db:migrate`.

# Session Handoff — Snaptrip

**Updated:** 30 December 2026 · **Branch:** `feat/koper-stop-links` ·
**Scope of session:** Long turns for Koper (ADR 0014) and server-side honesty, party/cost abstraction (`party.ts`), and streamed answers (ADR 0015). Measured against baseline `c7ff6e6` across 8 long conversations (3 trials each) with the real Vertex AI model in a synthetic world, plus two gap-closing passes.

## Latest: stops in answers (30 December 2026, `feat/koper-stop-links`)

- Report: an answer on production showed `[[s35|Citilink outbound flight]]` as text. The marks are intended (ADR 0014). The tab had been opened before the
  deploy of `807dd96`, so an old page read answers of the new API. The parser of `c7ff6e6` gives exactly that text; the deployed one gives links.
- Changed: stops are links with their object and day colour (`StopLink`), they wrap across lines, a bold name inside a mark no longer breaks it, times stay
  on the line of their “at”, and an open tab offers to reload once there is a new version (`apps/web/src/app/version.ts`). Mock script `[stops]`.
- The prompt is unchanged. `pnpm verify` passes (10 checks), integration 205 of 205, `pnpm test:e2e` 112 passed and 2 skipped. In source;
  not checked with the live model or on iOS Safari.

## Result of the comparison

- First comparison (`docs/evals/2026-12-29-old-and-new.md`): 86% vs 68% on the initial check set (87% vs 69% after correcting 6 checks on both versions), blind judge 24/24 for `new` over `old`, quick check 24/24 on both.
- After ADR 0015 (`docs/evals/2026-12-30-closing-the-gaps.md`, `final`): **236 of 264 checks (89%)** vs **183 of 264 (69%, +20 points)** on `old` and **230 of 264 (87%)** on `new`.
  - Median first words dropped from **34.2 s** (`old`) / **30.8 s** (`new`) to **11.0 s** (meeting the ≤12 s target), with commentary on **69 of 69** multi-step turns.
  - Median answer time improved to **32.0 s** (from 35.0 s / 35.6 s) and median length settled at **785 characters** (down 36% from `new`).
  - `party.ts` (`travelers.partly`, `booking.per`, `stay.rooms`), named removals, `look_back` diffs, and hand-placed stop protection fixed the structural failures in Scenarios 2, 3, 5, and 7.
  - Separating prose length bounds from tool exploration restored searches (108 → 157) and trials (116 → 187) while cutting redundant `diagnose_trip` calls by 75% (80 → 20).
  - Remaining weaknesses: overclaiming certainty/halal in Scenarios 5 & 8 (0/3), incomplete pregnancy propagation across 14 days in Scenario 8 (0/3), and occasional estimate lowering in Scenario 4 (1/3).
  - Blind judge `new` vs `final` did not run because the local Claude CLI hit its 5-hour quota; `.data/evals/final/` is preserved locally so `pnpm eval:judge --a new --b final` can be run later.

## Next

1. Optional human calibration: rate ten pairs in `.data/evals/pairs.html`, then run `pnpm eval:pairs --answers …` and (once quota resets) `pnpm eval:judge --a new --b final`.
2. Before production launch: raise `AI_DAILY_LIMIT_USD` to ~25 USD, verify against live Google Maps and Kiwi MCP, and confirm migration `0004_long_turns.sql` applies cleanly on deployment.
3. Author fresh held-out eval scenarios (Scenarios 4 and 7 were inspected during gap analysis) before any future harness-tuning claims.

## Verification (30 December 2026, this branch)

- `pnpm verify`: all 10 checks pass (whitespace, compose config, secret scan, lint, format, build, web bundle, api import, typecheck, unit tests).
- `NODE_ENV=test pnpm test:integration`: 205 of 205 tests pass across 10 files on PostgreSQL 17 (including `0004_long_turns.sql` and `long-turns.spec.ts`).
- `pnpm test:e2e`: 108 passed, 2 skipped (keyboard-only tests at mobile viewport).
- Live with Vertex AI: 54 conversations (`old` + `new`), 24 (`gaps`), and 24 (`final`) in the synthetic world (`docs/evals/2026-12-30-closing-the-gaps.md`). Not checked live against real Maps/Kiwi in this pass.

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
| 5.3 Koper on Vertex AI `gemini-3.8-flash` (`medium`, ADR 0009, 0012) | yes | unit + integration tests with replaced Vertex REST & `CloudAuth` | yes (live spike + compiled `ChatModel`/`Research`/`readBookings`/`judge`) |
| 5.4 Booking files and draft photos | yes | integration and unit tests with a replaced reader | yes, with the samples |
| 6 Explore, copies, publishing, contract suite over HTTP | yes | integration tests with replaced providers | yes |
| 7 Web app on the API, suggested choice, visible retry | yes | contract suite on both providers, journeys in a browser on both | yes, see `docs/integration.md` |
| 8 Containers, Caddy 2 edge, local production parity | yes | `verify-local-stack.sh` 13/13 checks pass | — |
| 9.1–9.2 GCP VM, prod API keys, GitHub Actions CI/CD | yes | CI/CD configured, VM bootstrapped, GH secrets/vars set | pending DNS (`snaptrip.site`) + OAuth Production + merge to `main` |

Deployment pipeline is ready; awaiting DNS A records (`snaptrip.site` & `www`) and Google OAuth Console update before live HTTPS smoke check.

## Earlier verification (`feat/migrate-gemini-3-8-flash`)

- Completed 2 full independent review & browser/live verification rounds (Round 1: backend/live Vertex AI + UI/UX/Playwright; Round 2: backend/live Vertex AI re-check + UI/UX/axe/Playwright re-check) and applied all P1 & P2 fixes across both rounds.
- `pnpm verify`: all 10 checks pass (whitespace, compose config, secret scan, lint, format, build, web bundle, api import, typecheck, and all unit tests including `chat-model.spec.ts`, `ThoughtRelay`, `isPermanentAuthError`, `reader.spec.ts`, `config.spec.ts`, and `thought.delta`/`parseThoughts` tests).
- `NODE_ENV=test pnpm test:integration`: 182/182 tests pass across 9 files on PostgreSQL 17.
- `pnpm test:e2e`: 100 passed, 2 skipped (keyboard-only tests at desktop viewport), on the mock and on the API, at 1440 and 390 px.
- Live against real Vertex AI `gemini-3.8-flash` (`global`, `thinkingLevel: MEDIUM`):
  - `scripts/spikes/vertex.mjs`: parallel tool calls + `thoughtSignature` + `includeThoughts` (first thought 2.9 s), Google Search grounding + widget (6.7 s), native multi-booking PDF JSON (9.4 s).
  - Compiled app classes (Round 2 live audit): `Research.lookUp` 6/6 pass (including 2 widget-only queries with `groundingChunks: []`), `ChatModel` multi-turn with all 10 `TOOL_SPECS` + `SYSTEM_PROMPT` + `FINAL_ROUND` (`thoughtSignature` round-trip, exact `thoughtsTokenCount` billing, 0 leaked internal tool names), `readBookings` on `sample-two-bookings.pdf` (2 bookings extracted cleanly at 30.6 s proving `SILENCE_MS` deferral), `judge` on curated photo (`ok: true`), `Stays.compare` (5 options).
  - Real API + live Vertex AI in Chromium (`1440×900`, `390×844`, `360×740`): full Yogyakarta planning turn (15 streamed thought steps, 6 grounded citations + 5 KB Search Suggestions widget, focus preserved on `live → collapsed`, reload replay) and grounded Prambanan `web_research` turn (`in 24 s` live duration, 0 `vertexaisearch.cloud.google.com` host leaks, borderless iframe, 0 horizontal overflow, 0 WCAG 2.2 AA `target-size` violations; Round 2 also resolved `scrollable-region-focusable`, `color-contrast`, `ResizeObserver`, and live heading deduplication).
- DeepSeek (`openai` SDK, `web-search.ts`, OCR pipeline, `DEEPSEEK_*` env vars) is removed completely.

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
   that this account should own and pay for it. The Vertex AI service account (`roles/aiplatform.user`) is back in active use (ADR 0012).
5. **Cost of Google Maps & Vertex AI.** The Maps daily limits were raised on 29 December (Text Search from 300 to 2,000, ADR 0002) and the monthly counters
   allow more than the free part, as the owner asked. The Cloud budget alert is still at IDR 400,000 a month; Vertex AI spending is capped locally by `AI_DAILY_LIMIT_USD`.
6. **Live UI rehearsal on Vertex AI:** Run full interactive plans in `pnpm dev` to inspect the live Reasoning UI and check: a 10-day trip in Tokyo, Kyoto and Osaka, a Karimunjawa plan with ferry, web research with Search Suggestions, and a hotel booking PDF.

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

# Session Handoff — Snaptrip

**Updated:** 29 December 2026 · **Branch:** `feat/koper-ux-polish` ·
**Scope of session:** Completed comprehensive DESIGN.md-aligned UI/UX polish across all Koper surfaces (P0–P2): elevated non-date `ApprovalCard` diff rows with white cards, `<Obj>`, `<DayDot>`, protection cues, and `→` arrows; fixed `Composer` multi-line auto-grow fallback for Safari/Firefox, dynamic scoped placeholder, elevated focus shadow, 360 px `"Stop and send"` room, and >3500-char counter; fixed `ChangeRow` 360 px wrapping, removed-stop strikethrough/dimming, and clickable card elevation; fixed `KoperFace` unread ring on dark buttons (`onInk`) and persistent `asking` mood for open approvals; hardened live `ThoughtPanel` toggle guard, border/shadow collapse smoothness, and adaptive dual-box height; synchronized desktop workspace `padding-right` transition and tablet blurred backdrop; tightened turn hierarchy (aligned `Work` status icon, turn hairlines, paragraph & bold-safe `Stream`); upgraded mobile `KoperNews` live follow-up line, approval tint, and compact 360 px button room; made completed `Route` days clickable with `+N` overflow count; polished `Research` sources card (safe URL parsing, count, `Show fewer`, touch targets, 72 px widget iframe); preserved scroll position on `Earlier messages`, added clickable status header & `Latest` live dot; and refined `LeftBar` surface separation, day-coloured fill tiles, keyboard scrollability, and `All set` dismiss.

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

## Verification (29 December 2026, `feat/migrate-gemini-3-8-flash`)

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

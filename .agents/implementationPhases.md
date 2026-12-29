# Implementation Phases — Snaptrip

| Attribute | Value |
| --- | --- |
| **Status** | Active (Master Execution Roadmap) |
| **Date** | 26 December 2026 |
| **Locked Execution Order** | **Phase 0 (Scaffold, Shared Engine & Spikes) → Phases 1–3 (Complete Frontend on Typed Mock Provider) → Phases 4–6 (Complete Backend & Live Provider Adapters) → Phase 7 (Full-Stack Integration & Live Verification) → Phase 8 (Containerization & Caddy Edge Parity) → Phase 9 (CI/CD, GCP Provisioning, Live Production Deployment & 10× Rehearsal) → Phase 10 (Selective P1 Polish)** |
| **Source of Truth** | `.agents/PRD.md` (v1.2) & `.agents/rules.md` |
| **Target Window** | 27 December 2026 → 6 January 2027 (23:59 WIB) |

**Status Legend:** `not_started` | `in_progress` | `done` | `blocked` | `deferred`
*(Rule `.agents/rules.md` §7.1: at most **1** subphase may be `in_progress` at any time. Blueprint curation is tracked in the separate **Content Ledger** below so it never violates the single-active-subphase rule.)*

---

## 1. Phase Map & Verification Gates

| Phase | Phase Name | Target Dates | Gate | Status | Dependencies |
| --- | --- | --- | --- | --- | --- |
| **Phase 0** | Monorepo Scaffold, Shared Domain Engine (`packages/shared`), Contract Harness & Day-1 Spikes | Dec 27 – Dec 28 AM | `G-SCAFFOLD` | `done` except 0.5 owner actions | — |
| **Phase 1** | Frontend Foundation, Design System, Auth/Guest Shell, Explore Feed, Stories & Remix UI | Dec 28 PM – Dec 29 AM | — | `done` | Phase 0 |
| **Phase 2** | Frontend Living Trip Workspace — Schedule, Direct Manipulation, Two-Axis Ledger, Map & Transport | Dec 29 PM – Dec 30 AM | — | `done` | Phase 1 |
| **Phase 3** | Frontend ReAct Stream UI, Approvals, Undo, Flights/OTA Handoff & Multimodal Proof Reconciliation | Dec 30 PM *(hard stop 22:00)* | `G-FE` | `done` on the mock | Phase 2 |
| **Phase 4** | Backend Core — PostgreSQL 17 Migrations, Google OAuth, Guest Intents, Trips, `applyOps`, Approvals & Undo | Dec 31 | — | `done` | Phase 0 |
| **Phase 5** | Backend External Adapters & ReAct Harness — Kiwi MCP, Google Maps Platform, Vertex AI Gemini SSE Loop & Native PDF Proof Extraction | Jan 1 – Jan 2 AM | — | `done` (migrated to Vertex AI `gemini-3.8-flash` `medium` in ADR 0012) | Phase 4 |
| **Phase 6** | Backend Social, 26 Blueprints Importer, Live Remix Orchestration, Publishing/Moderation & TOS/Quota Audit | Jan 2 PM | `G-BE` | `done`, live checks open | Phase 5 |
| **Phase 7** | Full-Stack Frontend ↔ Backend Integration, Real SSE/OAuth/Maps Wiring & Live Provider Verification | Jan 3 *(P0 Feature Freeze)* | `G-INT` | `done` | Phase 3, Phase 6 |
| **Phase 8** | Containerization (`api`/`edge` Non-Root Dockerfiles), Two-Volume Caddy 2 Edge & Local Production Parity | Jan 4 AM | `G-CONTAINER` | `done` | Phase 7 |
| **Phase 9** | GitHub Actions CI/CD, GCP Provisioning, Live Production Deployment, Smoke Checks & 10× Demo Rehearsal | Jan 4 PM – Jan 5 | `G-DEPLOY` | `in_progress` (9.1–9.2 provisioned; awaiting DNS/OAuth & merge to `main`; 9.3 rehearsal out of scope) | Phase 8 |
| **Phase 10** | Selective P1 Polish (`optimize_day`, Full Mode Comparison, Steering, `along_route`, AI Cover, PNR HMAC) & Submission | Jan 5 PM – Jan 6 *(submit ≤18:00 WIB)* | `G-P1` | `not_started` | Phase 9 (10/10 green) |

---

## 2. Frontend-First Structural Safeguards (Non-Negotiable)

Because the entire frontend is built before the backend, these six safeguards prevent mock drift and ensure Phase 7 Integration is a clean drop-in swap rather than a rewrite:

1. **Zero Business Logic in Mocks (`packages/shared` Owns All Rules):** `applyOps`, field-group revision stamps (`{ rev, actor, turnId }`), inverse ops / Selective Undo, `Booking` ledger arithmetic, IDR shorthand parser (`850rb`, `1,2jt`), ephemeral `diagnoseTrip(document, liveContext)`, `Auto` transport mode heuristic, airport buffers, and local ride-fare estimate tables all live in `packages/shared` from Phase 0. Both `MockDataProvider` and NestJS execute the exact same code.
2. **Single Typed `SnaptripDataProvider` Contract & Shared Contract Suite:** React components **never** call `fetch()` directly; every TanStack Query hook calls `SnaptripDataProvider` (`session`, `intents`, `trips`, `runs`, `approvals`, `travel`, `handoff`, `proofs`, `feed`, `stories`, `remix`). A single `providerContract.spec.ts` runs against `MockDataProvider` at `G-SCAFFOLD` and against `HttpDataProvider` + live NestJS at `G-BE`. Any contract change must update schema, mock, and contract suite in one commit.
3. **Strict Ephemeral Google Data Channel (`getLiveContext`):** `TripDocument` uses Zod `.strict()` so neither the mock nor the API can stash Google `displayName`, `openingHours`, `rating`, or `durationMin` onto persisted items. All live Google data flows through a separate ephemeral `getLiveContext(tripId)` channel (never persisted in Postgres or TanStack persisters). Hand-author synthetic Places/Routes fixtures — **never** commit captured live Google responses (`.agents/rules.md` §4.2).
4. **Realistic SSE Decoder & 15-Scenario Simulator:** `MockSseStream` emits raw SSE wire text (`id`, `event`, `data`, 8s `heartbeat`) in uneven chunks through the **exact same SSE decoder** used by `HttpDataProvider`, applying scripted `ops.applied` through real `applyOps` as `actor = 'agent'`. Mock Sign-In performs a **real full-page redirect** so in-memory client state wipes exactly like Google OAuth, proving `pending_intents` preservation in Phase 1.
5. **Real `@vis.gl/react-google-maps` from Phase 2 (Zero Fake Maps):** Provision a localhost-restricted browser Maps JS key in Phase 0 and render the real Google Map from Phase 2 (with synthetic coordinates/polylines in mock mode). Never build a custom SVG or non-Google map canvas.
6. **Production Mock-Elimination Guard:** Load `MockDataProvider` strictly via dynamic import gated by `VITE_DATA_PROVIDER=mock`. Production builds fail unless `VITE_DATA_PROVIDER=http`, and a build verification check greps the `dist/` bundle to verify zero mock sentinel strings exist.

---

## 3. Detailed Phase & Subphase Breakdown

### Phase 0 — Monorepo Scaffold, Shared Domain Engine & Day-1 Spikes
**Status:** `G-SCAFFOLD` acceptance checks passed 27 Dec 2026; 0.5 has open owner actions | **Gate:** `G-SCAFFOLD` | **Target:** Dec 27 – Dec 28 AM

#### 0.1 Monorepo Directory Tree, `.gitkeep` Baseline & Quality Tooling
**Status:** `done`
- **Deliverables:**
  - Initialize `pnpm` workspace (`apps/web`, `apps/api`, `packages/shared`, `deploy/`, `scripts/spikes/`, `content/blueprints/`, `docs/adr/`, `.github/workflows/`) with `.gitkeep` in empty directories.
  - Pin Node.js `22.x` (`.nvmrc`) and `pnpm` (`packageManager`), strict TypeScript configs, ESLint (`--max-warnings=0`), Prettier, `.gitleaks.toml`, `.env.example` (placeholders only), local `compose.yaml` (`postgres:17-alpine`), and root scripts (`format:check`, `lint`, `typecheck`, `test:unit`, `test:integration`, `build`, `secrets:scan`, `db:up/wait/down/migrate/test:reset/test:migrate`, `verify`).
  - Prove ESM/CJS compatibility: verify compiled `node apps/api/dist/main.js` cleanly imports built `@snaptrip/shared`.
- **Acceptance Checks:** Clean clone runs `pnpm install --frozen-lockfile && pnpm verify` (format, lint, typecheck, unit, build, `docker compose config --quiet`, Gitleaks, `git diff --check`) with 0 errors (`NFR-04`).

#### 0.2 Canonical Shared Contracts, State Machines & SSE Codec (`packages/shared`)
**Status:** `done`
- **Deliverables:**
  - Strict Zod v4 schemas (`.strict()` on persisted models): `TripDocument`, `Item`, `Booking` (sole owner of `amountIdr`, `originalAmount`, `originalCurrency`, `priceSource`, `paymentStatus`), `TransitLeg`, `Offer`, `Approval`, `Diagnostic`, `EphemeralLiveContext`, `PendingIntent`, `ExtractedBookingsPayload` (`bookings[]` with `segments[]`), `PublicStorySnapshot` (explicit allowlist), `FeedEntry`, and `EndpointRegistry`.
  - Unified typed error union: `CONFLICT | STALE | NOT_FOUND | GONE | RATE_LIMITED | UPSTREAM_DEGRADED | VALIDATION`.
  - SSE wire codec (`{ runId, seq, type, data }`) supporting `plan`, `tool.started`, `tool.finished`, `ops.applied`, `approval.requested`, `ask_user`, `flight_offers`, `research_citations`, `text.delta`, `heartbeat`, `run.finished`, `run.error`, plus arbitrary chunk-boundary splitting and `Last-Event-ID` resume.
- **Acceptance Checks:** Unit tests verify round-trip validation of all schemas, `.strict()` rejection of forbidden Google fields on `TripDocument`, and random chunk-split SSE decoding (`FR-03`, `FR-06`, `FR-15`, `FR-16`).

#### 0.3 Shared Pure Engines: `applyOps`, `previewOps`, Undo, Unit-Safe Ledger & `diagnoseTrip`
**Status:** `done`
- **Deliverables:**
  - Pure `applyOps(doc, ops, ctx)` taking injected IDs/timestamps, enforcing field-group revisions (`money`, `time`, `position`, `text`) with **user-over-agent precedence** (user ops always commit over newer agent writes; conflicts only on user-vs-user edits), non-destructive date-shortening parking (`Unscheduled`), server-side approval boundary detector (`actor = 'agent'` lock/paid/`user_edited` price/40%-cumulative-per-turn/stated-dates-or-dest checks + empty/`assumed`/initial-Remix exemptions), and `clientMutationId` idempotency.
  - Pure `previewOps(doc, ops, ephemeralContext)` producing the unified **Change Receipt** (persisted part = ops/IDs/authored labels/protected IDs/booking cost delta; live-only part = ephemeral travel-time & diagnostic deltas).
  - Inverse-op engines for both **Selective Turn Undo** (reverts only field groups last written by target `turnId`, preserving user-edited turn-created items) and **Session Undo** (covers user's own edits including deletes & proof confirmations, restoring prior lock states).
  - Integer IDR Ledger calculator (`Projected`, `Paid`, `Remaining` + unpriced item count, `Per-Person`, excluding `amountIdr: null` foreign bookings with explicit flags) + unit-safe IDR shorthand parser (`850rb`, `1,25jt/org`, `x2`, `/malam`, returning human-readable interpretation and flagging ambiguous low bare values like `850`).
  - Pure `diagnoseTrip(document, ephemeralContext)` covering all error/warning/info rules (`STALE_PRICE` restricted strictly to `kiwi_quote` + `unbooked` >30m; `HIGH_COMMUTE_LOAD` including lodging start/end legs; `GEOGRAPHIC_OUTLIER` >15 km; `UNVERIFIED_HOURS`), IX-6 One Ripple Rule (`slack → flexible → preferred with disclosure → stop at locked`), IANA time-zone instant math (WIB/WITA/WIT & overnight dates), airport buffers, `Auto` mode heuristic, and versioned city ride-fare estimate table.
- **Acceptance Checks:** Unit suite proves round-trip flight counted once, `1,25jt/org` for 2 → `2500000`, `850` flags confirmation, user edit beats newer agent write, date shortening parks items with zero data loss, Session Undo restores deleted item & proof lock state, `previewOps` matches committed results identically, and `diagnoseTrip` executes ≤300 ms on a 7-day trip (`FR-03`, `FR-05`, `FR-07`, `FR-08`, `FR-09`, `FR-12`, `FR-13`, `FR-14`, `FR-23`, `FR-25`, `NFR-02`).

#### 0.4 `SnaptripDataProvider` Interface, Mock Provider + 15-Scenario SSE Simulator & Contract Suite
**Status:** `done`
- **Deliverables:**
  - `SnaptripDataProvider` type and `EndpointRegistry` in `packages/shared`, re-exported by `apps/web/src/lib/data/provider.ts`.
  - `MockDataProvider` backed by real `applyOps` / `diagnoseTrip` / Zod output validation, full-page redirect auth mock, synthetic hand-authored Places/Routes fixtures (no live captures), and `MockSseStream` supporting all 15 scenarios:
    1. Cold start with parallel read tools & early brief/day scaffold
    2. Slow 25s tool with 8s heartbeats (no silent gap >10s)
    3. Concurrent user edit mid-stream → `CONFLICT` + agent adaptation
    4. Approval lifecycle (`approved`, `rejected`, `expired`, `stale`)
    5. User `Stop` mid-run (committed ops survive)
    6. Disconnect + `Last-Event-ID` replay deduplicating repeated events
    7. Server restart `interrupted` → `Resume`
    8. Model throttled → direct edit still works + `Retry`
    9. Kiwi down → cached quote with capture age / OTA fallback
    10. `ask_user` selectable choices
    11. `web_research` with citations & Google Search Suggestions
    12. Partial Selective Undo (*"Undid 4 changes; kept 1 item you edited"*)
    13. Round-trip flight PDF → 2 segments, 1 Booking total, new Day 1 lunch conflict
    14. Password-protected PDF, unknown payment status, ambiguous item match
    15. Option A Remix pass with `Kept / Adapted / Needs Attention` diff + per-item restore
  - Shared `providerContract.spec.ts` passing against `MockDataProvider`.
  - ESLint rule banning fixture imports outside `apps/web/src/lib/data/mock/**`.
- **Acceptance Checks:** `providerContract.spec.ts` green on `MockDataProvider`; all 15 SSE/error scenarios verified by automated tests (`FR-03`, `FR-06`).

#### 0.5 Day-1 Throwaway Provider Spikes & Account Prerequisites
**Status:** `blocked` — Vertex AI, Kiwi and Maps spikes and the Google Cloud setup are done. Open: OAuth web client, manual OTA link check, domain (see `.agents/sessionHandoff.md`).
- **Deliverables:**
  - Throwaway CLI scripts in `scripts/spikes/` (never imported by app; outputs summarized without storing Google payloads):
    1. **Vertex AI spike** (before ADR 0007 moved the main model to DeepSeek): verify exact active `VERTEX_MODEL_MAIN`, `VERTEX_MODEL_FAST`, `VERTEX_MODEL_IMAGE` IDs, streaming parallel function calls + thought signatures, separate Google Search Grounding call, and multi-page PDF → strict JSON extraction.
    2. **Kiwi MCP spike:** verify `search-flight` in IDR (`allow_self_transfer: false`) for CGK–DPS & CGK–YIA, compact payload shape, and latency.
    3. **Google Maps spike:** probe Routes v2 (`DRIVE`, `TRANSIT`, `TWO_WHEELER`) across key Indonesian & global cities (Jakarta, Bali, Jogja, Singapore, Tokyo, Seoul) to confirm regional capability table + minimal Places FieldMasks.
    4. **OTA Deep-Link spike:** manually test pre-filled Traveloka, tiket.com, and Booking.com URLs on desktop & mobile, recording exact working templates or search-page fallbacks.
  - **GCP & Account Prerequisites (via `gcloud` CLI):** confirm billing, enable Vertex AI + Maps JS + Places New + Routes v2, create localhost-restricted browser Maps JS key + `mapId` (for Phase 2), configure Google OAuth 2.0 client (staging Production consent screen readiness), and verify domain/DNS readiness.
- **Acceptance Checks (`G-SCAFFOLD`):** Written go/fallback notes recorded for every spike; `pnpm verify` green; contracts frozen (`FR-10`–`FR-13`, `FR-16`).

---

### Phase 1 — Frontend Foundation, Design System, Auth/Guest Shell & Social Discovery UI
**Status:** `done` (on the mock) | **Target:** Dec 28 PM – Dec 29 AM | **Dependencies:** Phase 0

#### 1.1 Dedicated Snaptrip Visual Design Spec & App Shell
**Status:** `done`
- **Deliverables:**
  - Author a concise bespoke visual design spec (`docs/design/DESIGN.md`) tailored to Snaptrip (travel-native editorial aesthetic, tokens, responsive desktop & `360px`–`390px` mobile breakpoints, accessible contrast, and motion restraint) and align with user before building screens.
  - Scaffold `apps/web` with Vite, React 19, TypeScript, Tailwind v4, Radix UI, TanStack Query, Zustand, React Router, `@dnd-kit`, and dynamic-import `SnaptripDataProvider` selector.
  - Implement routes (`/`, `/explore`, `/trips`, `/saved`, `/trip/:id`, `/t/:slug`) with complete `loading`, `empty`, `stale`, `degraded`, and `error` states.
- **Acceptance Checks:** Desktop (`1440px`) and mobile (`390px`) shell renders cleanly with zero console errors or horizontal overflow (`NFR-03`).

#### 1.2 Guest Capability Boundary, Auth Flows, My Trips & Saved Trips
**Status:** `done`
- **Deliverables:**
  - Guest-first entry allowing full Explore and `/t/:slug` browsing without login.
  - Auth gate on cold-start prompt submission, Plan Similar Trip, Save, Upload, and Publish using full-page redirect mock OAuth preserving `pending_intents` (`plan_prompt`, `remix`, `save`) across reload/callback and handling sign-in cancellation without losing user inputs.
  - Embedded webview detection displaying clear "open in system browser" guidance with preserved `intentId` URL.
  - Authenticated `/trips` (My Trips list + trip deletion confirmation), `/saved` (Saved Trips), and Sign-Out.
- **Acceptance Checks:** Guest prompt/Remix/Save → redirect sign-in → exact resumed state with zero duplicate trips; cancel sign-in restores filled inputs (`FR-01`, `FR-02`).

#### 1.3 Infinite-Scroll Explore Feed, Public Story View, Publish Preview & Option A Remix UI
**Status:** `done` (on the mock)
- **Deliverables:**
  - Infinite-scroll `/explore` using TanStack `useInfiniteQuery` with keyset cursors, URL-persisted filters (Destination, Duration, IDR Budget tier, Vibe/Tags, Sort), derived Trip/Day Spotlight/Route Guide entries, Save toggle, restored scroll position on return, and honest end-of-feed prompt.
  - Public `/t/:slug` story view rendering zero Google Maps/AI calls, explicit `Curated by Snaptrip` vs `Community Story` provenance, `410 Gone` unpublished state, Report action, and owner Unpublish / operator Hide flows.
  - Publish Story flow: private draft photo upload & stop mapping, allowlist-sanitized preview (verifying zero PNRs/receipts/notes), safety-check status, and immediate share link.
  - Option A **Plan Similar Trip** Quick Setup pre-filled with inspiration trip destinations/attractions + editable origin, dates, travelers, IDR budget, and "Getting around" mode → launches Remix run → displays `Kept / Adapted / Needs Attention` diff with per-item restore.
- **Acceptance Checks:** Zero duplicate feed entries through end of results; Back restores scroll & filters; Scenario 15 Remix diff + restore passes (`FR-02`, `FR-17`, `FR-18`, `FR-19`, `FR-20`).

---

### Phase 2 — Frontend Living Trip Workspace, Two-Axis Ledger, Schedule-Aware Transport & Interactive Map
**Status:** `done` | **Target:** Dec 29 PM – Dec 30 AM | **Dependencies:** Phase 1

#### 2.1 Editable Trip Brief, Day-by-Day Schedule & Direct Manipulation
**Status:** `done` (on the mock; checked in Chromium at 1440, 820, 390 and 360 px)
- **Deliverables:**
  - Directly editable Trip Brief (origin, destination, dates, adults/children/infants, IDR budget, interests, "Getting around" including `Bicycle`) with stale-offer flagging on date/origin/traveler changes.
  - Chronological Day-by-Day schedule supporting add, edit, duplicate, delete, `locked` toggle, `@dnd-kit` drag-to-reorder AND accessible non-drag move actions (pointer, touch, keyboard), plus scoped item/day selection for AI follow-up.
  - Live `diagnoseTrip` indicators on affected items/days with single-action pre-validated quick fixes and honest `Hours unverified` / `Open` / `Closes soon` / `Closed` states.
- **Acceptance Checks:** Keyboard-only move across days works; optimistic edits reflect <100 ms; local diagnostics settle ≤300 ms (`FR-03`, `FR-04`, `FR-07`, `NFR-02`, `NFR-03`).

#### 2.2 Living Two-Axis Budget Ledger & Inline IDR Editing
**Status:** `done`
- **Deliverables:**
  - Unified Budget Ledger backed strictly by unique `Booking`s inside `TripDocument`, clearly separating `priceSource` (`AI Estimate`, `Live Kiwi Quote` + age, `User Edited`, `Proof Extracted`) and `paymentStatus` (`Unbooked`, `Booked / Pay Later`, `Paid`).
  - Inline price editing parsing natural IDR shorthand (`850rb`, `1,2jt`, `1.250.000`), immediate recalculation of `Projected`, `Paid`, `Remaining`, and `Per-Person` totals, unpriced foreign-currency flagging (`amountIdr: null` excluded from sums), and `Unbooked / Pay Later` action filter.
- **Acceptance Checks:** Round-trip flight shares 1 Booking total; editing price updates totals immediately and locks against silent AI overwrites; unpriced foreign currency is flagged and excluded from sums (`FR-05`).

#### 2.3 Real Google Maps Sync & Free-Choice Schedule-Aware Transport UI
**Status:** `done`
- **Deliverables:**
  - Persistent `@vis.gl/react-google-maps` view (using localhost-restricted browser key + `mapId`) synced bidirectionally with the schedule: day-scoped framing, hover/focus emphasis without changing map viewport, leg path focus, manual pan pausing auto-recenter with `Recenter` action, and >15 km outlier flags.
  - First-class `TransitLeg` flow between consecutive stops supporting all 6 modes (`Car`, `Public Transit`, `Motorbike`, `Walk`, `Bicycle`, `Custom`), `Leg > Day > Trip > Auto` preference cascade, optional "apply to rest of day" non-blocking action, schedule-impact preview when switching modes, airport arrival/departure buffers, IANA time-zone display (WIB/WITA/WIT & global), day commute load warnings (>2.5h / >3.5h), `TRANSIT` ordered step breakdown (line/stops/headsign/fare), required Google attribution + beta notices on `WALK`/`BICYCLE`/`TWO_WHEELER`, 1-tap `Open in Google Maps` URL, and regional fallbacks (Japan transit, Seoul drive/walk, rural/ferry `Custom` leg).
- **Acceptance Checks:** Hover never shifts map viewport; Tokyo, Seoul, Jakarta transit, and Bali motorbike/custom legs all render exact specified states (`FR-12`, `FR-13`, `FR-14`).

---

### Phase 3 — Frontend ReAct Stream UI, Approvals, Undo, Flights/OTA & Booking Proof UI
**Status:** `done` on the mock | **Gate:** `G-FE` | **Target:** Dec 30 PM *(Hard Stop: 22:00 WIB)* | **Dependencies:** Phase 2

#### 3.1 Streaming ReAct Conversation, Plan Progress, Stop, Reconnect & Selective Undo
**Status:** `done` (on the mock)
- **Deliverables:**
  - Streaming assistant surface consuming `SnaptripDataProvider.runs.events` through the shared SSE decoder: live execution steps (`update_plan`), readable tool activity rows, `ask_user` selectable choices, `web_research` citations + unmodified Google Search Suggestions, `Stop` and `Stop and send` (one active run per trip; the composer stays typable), reconnect replay handling, `interrupted` Resume, and throttled Retry.
  - Per-turn change summary with **Selective Undo** reporting exact reverted vs. kept counts (*"Undid 4 changes; kept 1 item you edited"*), plus non-blocking **Agent Approval** confirmation flow (`Approve` / `Reject` / `Stale` handling) for gated agent mutations.
- **Acceptance Checks:** Mock SSE Scenarios 1–8 and 10–12 pass end-to-end; ARIA live announcements fire for streaming status and diagnostics (`FR-06`, `FR-08`, `FR-09`, `NFR-01`, `NFR-03`, `NFR-06`).

#### 3.2 Flight & Stay Comparison, Pre-Filled OTA Handoff & Return-from-Booking Flow
**Status:** `done` (on the mock)
- **Deliverables:**
  - Live flight comparison view (up to 5 Kiwi offers with `offerRef`, whole-party IDR total, capture age, stale >30 min refresh prompt) and stay comparison (`ai_estimate` clearly labeled).
  - Pre-filled outbound links to Traveloka, tiket.com, and Booking.com with price-difference disclosure, persisting `pendingCheck` on click and prompting once on tab return (`visibilitychange` / reload) to record price, attach proof, mark status, or dismiss without auto-marking booked.
- **Acceptance Checks:** Scenario 9 passes; expired `offerRef` triggers re-check; Return-from-Booking prompts exactly once and never auto-marks paid (`FR-10`, `FR-11`).

#### 3.3 Multimodal Booking Proof Upload & Reconciliation Confirmation UI
**Status:** `done` (on the mock)
- **Deliverables:**
  - Drop/paste/file-picker upload accepting PNG, JPEG, WebP, and multi-page PDFs (≤10 MB, ≤20 pages, ≤5 files) with pre-upload AI-processing disclosure, client-side PDF page preview (`pdfjs-dist` for reliable mobile rendering), and clear error states for encrypted/oversized/unsupported files.
  - Reconciliation Confirmation flow comparing every extracted field across `bookings[]` / `segments[]` against its source page and matched trip item(s), identifying mismatches and downstream `diagnoseTrip` impact, allowing inline edits + status choice (`Confirm as Paid`, `Confirm as Booked / Pay Later`, `Add as New Item`, `Discard`), and never mutating trip state before confirmation.
- **Acceptance Checks (`G-FE`):** Scenarios 13–14 pass; Playwright E2E completes Journeys 1–4 on `MockDataProvider` at `1440px` and `390px` + keyboard-only pass; zero direct `fetch()` calls in UI components; `pnpm verify` green (`FR-16`, `NFR-03`).

---

### Phase 4 — Backend Core: PostgreSQL 17, Google OAuth, Guest Intents, Trips & Ops Engine
**Status:** `done` | **Target:** Dec 31 | **Dependencies:** Phase 0

#### 4.1 NestJS Modular Core, PostgreSQL 17 Migrations & Observability
**Status:** `done` 28 Dec 2026
- **Deliverables:**
  - NestJS modular skeleton (`auth`, `intents`, `trips`, `runs`, `approvals`, `kiwi`, `maps`, `proofs`, `feed`, `stories`, `remix`, `media`, `health`) using Kysely + `pg`.
  - Forward-only SQL migrations (`0001_init.sql`…): `users`, `pending_intents`, `trips` (`json` document + `version`), `trip_ops`, derived `bookings` index, `agent_runs`, `run_events`, `approvals`, `booking_documents`, `place_coords_cache` (with `coords_fetched_at`), `kiwi_cache`, `stories`, `feed_entries`, `story_reports`, `saves`, `sku_usage_counters`. The finished web app also needs `draft_photos`, `handoff_checks`, the publication state of a trip and the origin of a copied trip (see `sessionHandoff.md`, Building the backend).
  - `GET /api/health` and `GET /api/ready` verifying Postgres connectivity, applied migration checksums, and reporting `RELEASE_SHA`.
- **Acceptance Checks:** Fresh Docker `postgres:17-alpine` migration runs cleanly; `/api/ready` returns HTTP 200 with `RELEASE_SHA` (`NFR-07`).

#### 4.2 Google OAuth 2.0, Sessions, Guest Intent Handoff & Ownership Guards
**Status:** `done` 28 Dec 2026, with a replaced Google in tests; a real sign-in waits for the OAuth client
- **Deliverables:**
  - Google OAuth 2.0 login/callback + signed HttpOnly session cookies + `/api/auth/me` + sign-out + same-origin `returnTo` validation.
  - Rate-limited `POST /api/intents` binding `intentId` to OAuth `state` (24h TTL); transactional single-use claim committing `resultTripId` atomically on callback.
  - Global ownership guard enforcing `trip.userId === req.user.id` across all private trips, runs, approvals, draft photos, and documents (unauthorized cross-user requests return `404`), plus operator role guard for Hide moderation.
- **Acceptance Checks:** Integration tests prove two concurrent OAuth callbacks create exactly 1 trip, cancelled login preserves intent, and cross-user access returns `404` (`FR-01`, `FR-02`, `NFR-04`).

#### 4.3 Trips CRUD, Field-Group `applyOps`, Server-Enforced Approvals & Selective Undo
**Status:** `done` 28 Dec 2026, reviewed twice (`docs/backend-reviews.md`)
- **Deliverables:**
  - `GET/POST/DELETE /api/trips`, `POST /api/trips/:id/ops` (executing shared `applyOps` in a single Postgres transaction with `clientMutationId` idempotency, writing `trip_ops`, updating derived `bookings` index), `POST /api/trips/:id/undo/turn/:turnId` and `undo/mutation/:mutationId`.
  - Approval endpoints (`POST /api/approvals/:id/approve|reject`) verifying exact op hash + targeted field-group revisions + dates/destination staleness; direct user endpoints execute immediately while `actor = 'agent'` gated ops return `NEEDS_APPROVAL`.
- **Acceptance Checks:** Integration tests prove user edits beat stale agent ops, agent cannot set `paid`/unlock or bypass cumulative 40% limit, stale approvals fail cleanly, and persistence completes ≤500 ms p95 (`FR-03`, `FR-04`, `FR-05`, `FR-08`, `FR-09`, `NFR-02`).

---

### Phase 5 — Backend External Adapters, Streaming ReAct Harness & Multimodal Proof Engine
**Status:** `done` 28 Dec 2026, live checks open | **Target:** Jan 1 – Jan 2 AM | **Dependencies:** Phase 4

#### 5.1 Kiwi MCP Wrapper & Deterministic OTA Deep-Link Builder
**Status:** `done` 28 Dec 2026, reviewed twice (`docs/backend-reviews.md`); live checks open
- **Deliverables:**
  - Server-side Kiwi MCP client (`https://mcp.kiwi.com`) enforcing `currency: "IDR"`, ISO→`dd/mm/yyyy` conversion, `allow_self_transfer: false`, whole-party integer IDR rounding, top 5 deduplicated offers with server-issued `offerRef` + `capturedAt` (stale >30 min), 15–30 min `kiwi_cache`, global concurrency/rate limiter, and complete suppression of Kiwi's raw tool instructions and `feedback-to-devs`.
  - Deterministic Traveloka, tiket.com, and Booking.com deep-link builders + `pendingCheck` state endpoints.
- **Acceptance Checks:** Unit/integration tests verify expired `offerRef` rejection, cached stale fallback on 429/timeout, and zero raw Kiwi instructions leaking; opt-in live smoke passes (`FR-10`, `FR-11`).

#### 5.2 Google Maps Platform Adapter (Places New, Routes v2) & TOS/Quota Guardrails
**Status:** `done` 28 Dec 2026, reviewed twice; live checks open. `TRAFFIC_AWARE` is not used (ADR 0006)
- **Deliverables:**
  - Server-side `GoogleMapsService` using explicit minimal `X-Goog-FieldMask` headers (never `*`), day-batched multi-waypoint `computeRoutes` (≤10 stops), on-demand `TWO_WHEELER`/`TRAFFIC_AWARE`/`TRANSIT` (per-leg for `TRANSIT`), future weekday projection for >100d transit / traffic previews, regional capability handling (Japan transit, Seoul drive/walk), and `GET /api/trips/:id/live-context` returning ephemeral Google details/routes strictly for session display.
  - `place_coords_cache` 30-day TTL sweeper + per-SKU monthly counters (`sku_usage_counters`) with automatic graceful degradation before hitting budget caps.
- **Acceptance Checks:** Integration tests prove wildcard masks are rejected, cap exhaustion degrades smoothly without crashing, and zero forbidden Google fields enter Postgres; opt-in live smoke passes (`FR-12`, `FR-13`, `FR-14`, `FR-15`, `NFR-05`).

#### 5.3 Fluid Streaming Vertex AI ReAct Loop, Run Persistence & Restart Recovery
**Status:** `done` 28 Dec 2026 (migrated to Vertex AI `gemini-3.8-flash` `medium` + streamed thoughts in ADR 0012; reviewed twice)
- **Deliverables:**
  - Single-loop streaming Vertex AI harness (`ChatModel` over `Web.fetch` + `google-auth-library`, `VERTEX_MODEL=gemini-3.8-flash`, `VERTEX_THINKING_LEVEL=medium`, preserving in-memory `thoughtSignature` across multi-step tool calls and streaming `thought.delta` summaries; ADR 0012) wired to the 10 P0 tools (`read_trip`, `edit_trip`, `diagnose_trip`, `update_plan`, `search_flights`, `search_places`, `get_place_details`, `compute_routes`, `web_research` via separate grounded Gemini call with unmodified Search Suggestions, `ask_user`).
  - Parallel read fan-out (`Promise.all`, max 4), bounded rounds (≤12), max 2 auto-repair passes after `diagnoseTrip`, one active run per trip, `POST /api/trips/:id/runs` + `GET /api/runs/:id/events` SSE with **8-second heartbeats**, `Last-Event-ID` replay, `POST /api/runs/:id/stop` (≤2s), and startup sweeper marking orphaned in-flight runs `interrupted` with `POST /api/runs/:id/resume`.
  - Strict redaction pipeline stripping all raw Google Places/Routes payloads from `run_events` and persisted model transcripts before DB write.
- **Acceptance Checks:** Integration tests with a replaced model verify parallel reads, auto-repair cap, Stop, reconnect replay without duplicates, restart → `interrupted`, and zero Google fields in `run_events`; opt-in live Vertex AI smoke passes (`FR-06`, `FR-07`, `FR-15`, `NFR-01`, `NFR-06`).

#### 5.4 Private Media Storage & Zero-Tool Multimodal Booking Proof Engine
**Status:** `done` 28 Dec 2026 (migrated to native Vertex AI PDF/image extraction in ADR 0012; reviewed twice)
- **Deliverables:**
  - `uploads_private` storage adapter with magic-byte validation (PNG/JPEG/WebP/PDF, ≤10 MB, ≤20 pages, ≤5 files/batch), encrypted-PDF rejection, SHA-256 deduplication, owner-checked `GET /api/proofs/:id/file`, ref-counted deletion (0 linked bookings/items + 24h Undo window closed, or immediate user/trip delete), and 24h unconfirmed upload sweeper.
  - Dedicated **zero-tool** multimodal extraction (Vertex AI native PDF/image `inlineData` since ADR 0012) returning strict-schema `bookings[]` with `segments[]`, excluding passport/NIK/card numbers, candidate item scorer, reconciliation preview (including downstream `diagnoseTrip` impact), and authenticated user confirm endpoint committing via `edit_trip` with masked PNR (`K7••••`).
- **Acceptance Checks:** Integration tests verify fake/encrypted PDF rejection, round-trip 2-segment PDF → 1 Booking total, zero passport/ID/unmasked PNR in DB/logs, cross-user download `404`, and ref-counted deletion (`FR-16`, `FR-17`, `NFR-04`).

---

### Phase 6 — Backend Social Feed, Blueprint Seeder, Live Remix & Publishing/Moderation
**Status:** `done` 28 Dec 2026 | **Gate:** `G-BE` | **Target:** Jan 2 PM | **Dependencies:** Phase 5

#### 6.1 Seed Importer, Infinite-Scroll Explore Feed & Saves
**Status:** `done` 28 Dec 2026, reviewed twice (`docs/backend-reviews.md`). 12 of 26 trips are written
- **Deliverables:**
  - Idempotent seed importer (`pnpm seed:import`) loading curated blueprints from `content/blueprints/` into `stories` + derived `feed_entries` (Trip Blueprint, Day Spotlight, Route Guide) referencing static WebP assets in `uploads_public/seed/<slug>/`.
  - `GET /api/feed` with keyset cursor pagination `(frozenSortKey, publishedAt, id)`, filters (destination, duration, IDR budget tier, vibe, sort), and `POST/DELETE /api/saves/:slug` + `GET /api/saves`.
- **Acceptance Checks:** Cursor remains duplicate-free under concurrent publishes; `/api/feed` triggers zero Maps/Vertex AI calls and responds ≤500 ms p95 (`FR-18`, `NFR-02`, `NFR-05`).

#### 6.2 Option A Live AI Remix Orchestration
**Status:** `done` 28 Dec 2026, reviewed twice; live checks open
- **Deliverables:**
  - `POST /api/remix` taking Quick Setup inputs + source story slug, cloning structure into a clean private `TripDocument` (stripping private proofs, paid flags, personal photos, and live quotes; keeping old totals strictly as historical reference), triggering an initial ReAct Remix run (exempt from >40% gate on unlocked forked items), and exposing `GET /api/trips/:id/remix-diff` (`Kept / Adapted / Needs Attention`) + `POST /api/trips/:id/remix-restore/:itemId`.
- **Acceptance Checks:** Forked trip contains zero source proofs/payments/photos; Remix diff and restore work cleanly (`FR-19`).

#### 6.3 Community Story Publishing, Safety Check, `410 Gone` Unpublish & Moderation
**Status:** `done` 28 Dec 2026, reviewed twice (ADR 0010); live checks open
- **Deliverables:**
  - Private draft story photo upload (`uploads_private/story-drafts/`), allowlist-sanitized `POST /api/trips/:id/publish-preview` and `POST /api/trips/:id/publish` running automated content-safety check + `sharp` EXIF/GPS-stripped WebP copy to `uploads_public/stories/<storyId>/`, minting `/t/:slug`, and inserting into `feed_entries`.
  - Owner `POST /api/stories/:slug/unpublish`, user `POST /api/stories/:slug/report`, and operator `POST /api/stories/:slug/hide`: immediately removes Explore entry, deletes public WebP directory, makes `GET /api/stories/:slug` return **HTTP `410 Gone`**, blocks republish while `hidden_by_operator`, and mints a new slug on valid republish.
- **Acceptance Checks:** Allowlist test proves zero PNRs/receipts/notes/emails in public snapshot; EXIF/GPS verified absent from published WebP; Unpublish returns `410` and deletes public files (`FR-17`, `FR-20`).

#### 6.4 Backend Rate Limiting, Spend Caps, Telemetry & Contract Gate
**Status:** `done` 28 Dec 2026: the whole contract suite passes over HTTP with replaced providers
- **Deliverables:**
  - Per-user & IP rate limiters on AI runs, uploads, intents, and remix; global daily spend cap; structured PII-free telemetry per turn (tools, latency, tokens, Maps SKUs).
  - Run the **entire `providerContract.spec.ts` suite through `HttpDataProvider` against the running NestJS API** (with external providers faked) + sentinel-value TOS scan across `trips`, `trip_ops`, `run_events`, transcripts, and story snapshots.
- **Acceptance Checks (`G-BE`):** 100% of `providerContract.spec.ts` passes on `HttpDataProvider`; all DB integration tests pass; sentinel Google values appear in zero DB tables or logs (`FR-15`, `NFR-04`, `NFR-05`, `NFR-07`).

---

### Phase 7 — Full-Stack Integration & Live End-to-End Verification
**Status:** `done` 29 Dec 2026 (migrated to Vertex AI `gemini-3.8-flash` `medium` + streamed reasoning summaries in ADR 0012). Open: a sign-in with a real Google account, and full interactive browser rehearsal on live Vertex AI | **Gate:** `G-INT` | **Target:** Jan 3 *(P0 Feature Freeze)* | **Dependencies:** Phase 3, Phase 6

#### 7.1 `HttpDataProvider` Switch, Vite Dev Proxy & Real Google OAuth Flow
**Status:** `done` 29 Dec 2026. A sign-in with a real Google account still needs a person in front of the browser
- **Deliverables:**
  - Switch `apps/web` to `VITE_DATA_PROVIDER=http` with same-origin Vite `/api` and `/uploads` proxy to NestJS (`127.0.0.1:3000`).
  - Verify real Google OAuth sign-in, guest intent handoff (`plan_prompt`, `remix`, `save`), `/trips`, `/saved`, and trip deletion end-to-end.
- **Acceptance Checks:** Auth, CRUD, and Playwright core flows pass against live NestJS without mock code in the production bundle (`FR-01`–`FR-05`).

#### 7.2 Live ReAct SSE, Kiwi MCP, Google Maps Platform & Proof/Social E2E
**Status:** `done` 29 Dec 2026: the journeys ran live, numbers in `docs/integration.md`. The last fixes were checked live only where no model is needed
- **Deliverables:**
  - Execute **Journeys 1, 2, 3, and 4 live** against real Vertex AI (`gemini-3.8-flash`), Kiwi MCP, Google Places New, and Google Routes v2 (with real browser Maps JS key).
  - Measure and record actual p95 timings against `NFR-01` (first SSE event ≤2s, 8s heartbeats, Stop ≤2s) and `NFR-02` (edit persist ≤500ms, feed/trip reads ≤500ms).
  - Run post-live-session DB & log inspection verifying zero persisted Google Places/Routes fields and zero Maps/AI calls from `/explore` and `/t/:slug`.
- **Acceptance Checks (`G-INT`):** All 4 Golden Journeys pass live on desktop (`1440px`) and mobile (`390px`) + keyboard-only; production bundle grep confirms zero mock sentinel; DB TOS scan clean (`FR-01`–`FR-20`, `NFR-01`–`NFR-06`). **P0 Feature Freeze.**

#### 7.3 Two Additions to Koper's Conversation: Suggested Choice & Visible Retry
**Status:** `done` 29 Dec 2026. Both ideas come from the agents compared in `docs/adr/0009-agent-loop.md`; the owner chose them for this phase on 28 Dec 2026.
- **Suggested choice (when Koper asks something, it marks the answer it would pick):**
  - *Contract:* `AskUserSchema` in `packages/shared/src/sse.ts` gets an optional `suggestedId`, the `id` of one of the choices. Optional, because questions stored before have none.
  - *API:* the `ask_user` tool takes an optional number of the suggested choice; `toolbox.ts` turns it into the id and drops a number that fits no choice. The instructions in `prompt.ts` say to suggest one only when the plan or the message gives a reason, and to put that reason into `detail`.
  - *Mock:* at least one question suggests a choice and one does not.
  - *Page:* `Choices` in `koper.tsx` marks the suggested one in words, not by colour alone. Nothing is chosen in advance and the order stays as sent.
- **Visible retry (the page says so when Koper has to ask its model again):**
  - *Contract:* a new run event `retrying` with `attempt` and `of`. It holds no cause and no provider name, and the next event of any other kind except `heartbeat` ends it, also on replay.
  - *API:* `ChatModel.ask` reports each new try before its pause, and `koper.ts` sends the event. When all tries fail, the run ends with `run.error` as it does now.
  - *Mock:* a scenario in which the model fails once and then answers.
  - *Page:* `turns.ts` keeps the state and `activity()` words it, such as "Koper is busy, trying again". It takes the place of the usual line and never stands next to "Still working".
- **Acceptance Checks:** the provider contract suite covers both on the mock and over HTTP; old stored events without `suggestedId` still replay; a reload during a retry shows the right state; a stop during a retry works within 2 s; keyboard, screen reader and 390 px checks pass for the marked choice (`FR-06`, `NFR-06`).

---

### Phase 8 — Containerization & Local Production Stack Parity
**Status:** `done` 29 Dec 2026 (`verify-local-stack.sh` 13/13 checks passed) | **Gate:** `G-CONTAINER` | **Target:** Jan 4 AM | **Dependencies:** Phase 7

#### 8.1 Non-Root Dockerfiles (`api` & `edge`) and Parameterized Caddy 2 Edge
**Status:** `done` 29 Dec 2026
- **Deliverables:**
  - Multi-stage non-root `deploy/docker/api/Dockerfile` (including `sharp` native compatibility and non-root write access to `uploads_public` and `uploads_private`) and `deploy/docker/edge/Dockerfile` (static Vite SPA build + Caddy 2).
  - Parameterized `deploy/caddy/Caddyfile`: auto Let's Encrypt TLS (`80`/`443`), `www → apex` 301, `/assets/*` & `/uploads/seed/*` `Cache-Control: immutable`, `/uploads/stories/*` `Cache-Control: no-store`, explicit **`404` on missing `/uploads/*`** (never falling through SPA `try_files`), `/api/*` reverse proxy with `flush_interval -1` and compression disabled for SSE, loopback health listener, and hardened security/CSP headers permitting Google Maps JS & Google OAuth.
- **Acceptance Checks:** `id -u` ≠ 0 in both `api` and `edge`; zero secrets baked into layers; `caddy validate` passes (`NFR-04`).

#### 8.2 Production Compose Stack & Local Parity Verification Script
**Status:** `done` 29 Dec 2026
- **Deliverables:**
  - `deploy/compose/docker-compose.remote.yml` with isolated `edge` and internal `data` networks, `postgres:17-alpine` (no host port), one-shot `migrate` (`--profile operations`), `api` mounting `uploads_public` (rw) + `uploads_private` (rw) + attached VM service account ADC, and `edge` mounting `uploads_public` (ro) ONLY (**never** `uploads_private`).
  - `deploy/tests/verify-local-stack.sh` verifying clean `compose up`, migration run, `/api/ready` + `RELEASE_SHA`, SPA routing, SSE unbuffered delivery (no silent gap >10s), missing `/uploads/*` returning `404`, private files unreachable through Caddy, non-root UIDs, `sharp` writeability, and volume persistence across restarts.
- **Acceptance Checks (`G-CONTAINER`):** `verify-local-stack.sh` 100% PASS locally (`FR-17`, `NFR-04`, `NFR-06`, `NFR-07`).

---

### Phase 9 — CI/CD GitHub Actions, GCP Provisioning, Live Deployment & 10× Rehearsal
**Status:** `in_progress` | **Gate:** `G-DEPLOY` | **Target:** Jan 4 PM – Jan 5 | **Dependencies:** Phase 8

#### 9.1 GCP Infrastructure & Production Keys Provisioning (`gcloud` CLI)
**Status:** `done` (GCP VM, 8 GB RAM / 80 GB SSD, static IP, firewall, attached Vertex SA, restricted prod Maps keys, and bootstrap complete; DNS & OAuth Production publish handled by owner)
- **Deliverables:**
  - Provision single GCP Compute Engine VM (`e2-standard-2`, 8 GB RAM, 80 GB `pd-balanced` SSD, Ubuntu 22.04, `asia-southeast2-a`, static IP, firewall 80/443, `bootstrap-vm.sh` installing Docker Engine, Compose, swap, fail2ban, key-only SSH `deploy` user, `/opt/snaptrip/production/{releases,shared,backups,incoming}`).
  - Configure DNS (`@` and `www` for `snaptrip.site`), publish Google OAuth 2.0 Consent Screen to **Production** (so judges are never blocked), issue separate restricted production browser Maps JS key + server Maps API key, and set hard daily API quotas + billing alerts in Cloud Console.
- **Acceptance Checks:** Only required ports open; production keys restricted; OAuth login succeeds from a non-developer Google account (`NFR-04`, `NFR-05`).

#### 9.2 GitHub Actions CI/CD (Auto-Deploy Active), Backup & Rollback Rehearsal
**Status:** `in_progress` (workflows, scripts, and GitHub Environment `production` secrets/vars configured; awaiting merge to `main` & external HTTPS smoke check after DNS)
- **Deliverables:**
  - `.github/workflows/ci.yml` (`quality`, `database-integration`, `secret-scan` Gitleaks full history, `deployment-quality` & `containers` on `main`/`deploy/**`, advisory `dependency-security`, `release-gate`).
  - `.github/workflows/deploy.yml` (automatic on green `CI` for `main` + `workflow_dispatch`; anti-stale SHA check, concurrency lock, `umask 077` env render/validate, `git archive` + `sha256sum`, SSH pinned host key, `flock` `remote-deploy.sh` with pre-migration `pg_dump` + one-shot `migrate` + automatic rollback on health fail, external `smoke-check.sh`, `shred -u` cleanup) + `remote-rollback.sh`.
  - Populate GitHub Environment `production` secrets/vars; execute first green CI → auto-deploy to `https://<domain>`; rehearse `remote-rollback.sh` once and verify `/api/ready` `RELEASE_SHA`.
- **Acceptance Checks:** Green CI + automatic Deploy + `smoke-check.sh` (`/api/ready`, `/api/feed`, `/api/stories/:slug`, HTTPS redirect, security headers); rollback dry-run verified (`NFR-07`).

#### 9.3 Production Hardening & 10× Consecutive Live Demo Rehearsal
**Status:** `not_started`
- **Deliverables:**
  - Verify all 26 curated blueprints seeded in production Explore feed with zero Maps/AI calls.
  - Execute **10 consecutive clean runs** of the live competition demo (Journey 1 + Journey 2 Remix + Journey 3 Publish/Unpublish) on the live HTTPS production URL across desktop and mobile without manual intervention — any failure resets the count.
  - Avoid pushing to `main` during live demo windows.
- **Acceptance Checks (`G-DEPLOY`):** 10/10 consecutive clean live demo runs on production; mobile `390px` and keyboard checks re-verified (`NFR-03`, `NFR-08`).

---

### Phase 10 — Selective P1 Polish & Final Submission
**Status:** `not_started` | **Gate:** `G-P1` | **Target:** Jan 5 PM – Jan 6 *(Submit ≤ 18:00 WIB)* | **Dependencies:** Phase 9 (10/10 green)

#### 10.1 High-Impact P1 Features (One Merge per Feature, Re-Run Journey 1 After Each)
**Status:** `not_started`
- **Deliverables (strict priority order; stop immediately if Jan 6 buffer is threatened):**
  1. `optimize_day` (lock- and opening-hours-aware local day reordering with before/after diff) (`FR-21`).
  2. Optional AI cover generation (needs a provider for images; ADR 0011 leaves none) for photo-less Community Stories + user/trip-scoped duplicate PNR HMAC guard (`FR-22`).
  3. Full multi-mode schedule-impact comparison and `search_places(along_route)` detour discovery (`FR-21`).
- **Acceptance Checks:** Each merged P1 feature passes full CI + production smoke check + clean Journey 1 rerun without regressions.

#### 10.2 Final Verification, AI Declaration & Competition Submission
**Status:** `not_started`
- **Deliverables:**
  - Final production smoke check, quota/billing headroom check (sustaining live availability through Jan 19), finalized AI-usage declaration (in the submission, not a repository file) and seed asset provenance log, and final submission well before **6 January 2027 23:59 WIB**.
- **Acceptance Checks (`G-P1`):** Submission confirmed; live URL and public `/t/:slug` pages verified accessible without login.

---

## 4. Parallel Content Ledger — 26 Curated Explore Blueprints

*(Tracked independently of the single active subphase rule in `.agents/rules.md` §7.1. Strictly for Explore feed discovery and Remix — live demo uses real-time planning.)*

- **Format:** `content/blueprints/<slug>.json` + media provenance manifest + `pnpm seed:validate` (validates schema, 16 Indonesia / 10 Global split, independently authored labels, zero forbidden Google fields, and responsive WebP outputs in `uploads_public/seed/<slug>/`).
- **Asset Strategy:** Real photography for iconic landmarks (compositing original landmark pixels unaltered if extended); AI-generated imagery permitted for non-landmark food/venue/atmosphere visuals and labeled as AI illustration.
- **Milestones:**
  - `[ ]` **3 pilot blueprints** (2 Indonesia + 1 Global — double as Phase 1 Explore fixtures) — *Target: Dec 28*
  - `[ ]` **10 blueprints** (7 Indonesia + 3 Global) — *Target: Dec 31*
  - `[ ]` **18 blueprints** (12 Indonesia + 6 Global) — *Target: Jan 1*
  - `[ ]` **All 26 blueprints** (16 Indonesia + 10 Global, ~65–75 derived Trip/Day Spotlight/Route Guide entries) — *Target: Jan 3*

---

## 5. Requirements Traceability Matrix (`FR-01`–`FR-22`, `NFR-01`–`NFR-08`)

| Requirement | Built In | Verified At Gate |
| --- | --- | --- |
| `FR-01`, `FR-02` | 1.2, 4.2, 7.1 | `G-FE`, `G-BE`, `G-INT` |
| `FR-03` | 0.2, 0.3, 2.1, 4.3 | `G-SCAFFOLD`, `G-FE`, `G-BE` |
| `FR-04`, `FR-05` | 0.3, 2.1, 2.2, 4.3 | `G-SCAFFOLD`, `G-FE`, `G-BE`, `G-INT` |
| `FR-06` | 0.2, 0.4, 3.1, 5.3, 7.2, 7.3 | `G-FE`, `G-BE`, `G-INT` |
| `FR-07`, `FR-08`, `FR-09` | 0.3, 2.1, 3.1, 4.3, 5.3 | `G-SCAFFOLD`, `G-FE`, `G-BE`, `G-INT` |
| `FR-10`, `FR-11` | 0.5, 3.2, 5.1, 7.2 | `G-FE`, `G-BE`, `G-INT` |
| `FR-12`, `FR-13`, `FR-14` | 0.3, 0.5, 2.3, 5.2, 7.2 | `G-FE`, `G-BE`, `G-INT` |
| `FR-15` | 0.2, 5.2, 5.3, 6.4, 7.2 | `G-SCAFFOLD`, `G-BE`, `G-INT` |
| `FR-16` | 0.2, 3.3, 5.4, 7.2 | `G-FE`, `G-BE`, `G-INT` |
| `FR-17` | 1.3, 5.4, 6.3, 8.1, 8.2 | `G-BE`, `G-CONTAINER` |
| `FR-18`, `FR-19`, `FR-20` | 1.3, 6.1, 6.2, 6.3, 7.2, Content Ledger | `G-FE`, `G-BE`, `G-INT` |
| `FR-21`, `FR-22` | 10.1 | `G-P1` |
| `FR-23`, `FR-24`, `FR-25` | 0.3, 0.4, 2.1, 3.1, 3.3, 4.3, 5.3 | `G-SCAFFOLD`, `G-FE`, `G-BE`, `G-INT` |
| `NFR-01`, `NFR-02` | 0.3, 2.1, 3.1, 4.3, 5.3, 6.1, 7.2 | `G-FE`, `G-BE`, `G-INT`, `G-DEPLOY` |
| `NFR-03` | 1.1–3.3, 7.2, 9.3 | `G-FE`, `G-INT`, `G-DEPLOY` |
| `NFR-04` | 0.1, 4.2, 5.4, 6.4, 8.1, 8.2, 9.1, 9.2 | `G-SCAFFOLD`, `G-BE`, `G-CONTAINER`, `G-DEPLOY` |
| `NFR-05` | 5.2, 6.1, 6.4, 7.2, 9.1 | `G-BE`, `G-INT`, `G-DEPLOY` |
| `NFR-06` | 3.1, 5.3, 8.2, 8.3 | `G-FE`, `G-BE`, `G-CONTAINER` |
| `NFR-07` | 4.1, 6.4, 8.3, 9.2 | `G-BE`, `G-CONTAINER`, `G-DEPLOY` |
| `NFR-08` | 9.3, 10.2 | `G-DEPLOY`, `G-P1` |

---

## 6. Daily Execution Calendar & Slip Cut-Line Triggers

| Date | Primary Focus | Hard Slip Trigger & Contingency Action |
| --- | --- | --- |
| **Dec 27** | Phase 0 (0.1–0.3, 0.5 spikes & GCP dev keys) | If Vertex/Kiwi/billing spike fails, resolve immediately before entering Frontend. |
| **Dec 28** | Phase 0 (0.4, `G-SCAFFOLD`) → Phase 1 (1.1–1.2); 3 pilot blueprints | Do not start feature screens until `G-SCAFFOLD` contract suite is green. |
| **Dec 29** | Phase 1 (1.3) → Phase 2 (2.1–2.3) | Keep visual polish lean; prioritize full interaction parity over secondary animations. |
| **Dec 30** | Phase 3 (3.1–3.3, `G-FE`) | **Hard Stop 22:00 WIB:** Freeze mock frontend polish unconditionally so Backend starts Dec 31. |
| **Dec 31** | Phase 4 (4.1–4.3); 10 blueprints | If Auth or `applyOps` slips, defer Community Story moderation UI behind Journey 1 backend. |
| **Jan 1** | Phase 5 (5.1–5.3); 18 blueprints | If live ReAct SSE cannot generate a 3-day draft by 22:00, **cancel all Phase 10 (P1)** immediately. |
| **Jan 2** | Phase 5 (5.4) → Phase 6 (6.1–6.4, `G-BE`) | Finish Proof extraction (5.4) before Story publishing (6.3); `G-BE` contract suite must pass before Integration. |
| **Jan 3** | Phase 7 (7.1, 7.3, 7.2, `G-INT`); all 26 blueprints; **P0 Feature Freeze** | If Journey 1 is not green live by 18:00, apply approved cut order below (requires user sign-off for P0 reductions). |
| **Jan 4** | Phase 8 (`G-CONTAINER`) AM → Phase 9 (9.1–9.2) PM | If automated CD stalls past 22:00, run manual `ship-release.sh` first to get HTTPS live, then fix CD. |
| **Jan 5** | Phase 9 (9.3: 10× live demo rehearsals, `G-DEPLOY`) → Phase 10 only if 10/10 by 15:00 | Zero P1 work until 10 consecutive production demo runs pass without manual intervention. |
| **Jan 6** | Phase 10.2: Final smoke check, AI declaration, **submit ≤ 18:00 WIB** | Buffer & critical bug fixes only (hard lock 23:59 WIB). |

### Ordered Cut-Line (Only If Behind Schedule)
1. **Cut first (no user approval needed):** All Phase 10 P1 items (`FR-21`, `FR-22`).
2. **Cut second:** AI-generated mood/outpainted seed imagery (use curated real photography only).
3. **Cut third *(requires user sign-off)*:** Reduce seeded blueprints from 26 → 16 → 10, or defer derived Day Spotlight / Route Guide entries.
4. **Cut fourth *(requires user sign-off)*:** Keep operator Hide as API-only (defer moderation UI).
5. **Never cut:** `applyOps` reducer, field-group conflict handling, server-enforced approvals, Selective Undo, Booking Proof confirmation, Google Maps persistence allowlist, `uploads_private` isolation, Gitleaks secret scan, or 10× live demo rehearsal.

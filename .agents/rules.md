# Coding Agent Rules — Snaptrip

| Attribute | Value |
| --- | --- |
| **Status** | Active for all work in the Snaptrip repository |
| **Date** | 26 December 2026 |
| **Purpose** | Preserve locked product decisions, Google Maps & AI compliance, security/privacy boundaries, engineering quality, local CI parity, and clean cross-session handoffs |
| **Scope** | `apps/web`, `apps/api`, `packages/shared`, PostgreSQL schema/migrations, ReAct AI harness, Vertex AI (Gemini) and Google Maps adapters, Kiwi MCP wrapper, media storage, CI/CD, and deployment |

Keywords **MUST**, **MUST NOT**, **SHOULD**, and **MAY** define strict requirement levels. Explicit instructions from the user override this file. If a task conflicts with locked scope, external API Terms of Service, or security/privacy invariants, stop, explain the conflict concisely, and wait for user approval before proceeding.

---

## 1. Purpose of `.agents/`

The `.agents/` directory is the project's persistent operational memory across coding sessions:

- Preserve locked product scope, behavioral contracts, domain invariants, tech stack, and acceptance criteria.
- Distinguish honestly between planned PRD targets, code present in source, locally verified checks, live-provider verified behavior, and production deployment state.
- **MUST NOT** store scratch outputs, `.env` files, API keys, OAuth secrets, GCP service account JSON files, or real user booking documents inside `.agents/`.

---

## 2. Required Read Order

At the start of every substantive implementation session:

1. Read `.agents/rules.md`.
2. Read `.agents/MEMORY.md`.
3. Read the relevant sections of `.agents/PRD.md`.
4. Read `.agents/sessionHandoff.md` (if present).
5. Read `.agents/implementationPhases.md` (if present) and relevant ADRs in `docs/adr/` when touching architecture, schema, or deployment.
6. Inspect the actual source files, migrations, and tests in the target area before editing.

If source code and `.agents/` documentation diverge, inspect actual repo state, report the mismatch honestly, and update the relevant `.agents/` handoff/docs in the same session when the divergence is intentional.

---

## 3. Source-of-Truth Authority & Honest Status Reporting

| Area | Source of Truth |
| --- | --- |
| Product vision, journeys, interaction contracts, FR/NFRs, stack & deployment | `.agents/PRD.md` + explicit user decisions |
| Non-negotiable engineering, TOS, security, AI & CI invariants | `.agents/rules.md` |
| Phase order & execution progress | `.agents/implementationPhases.md` (plan, not proof of completion) |
| Latest session state, verification evidence & next action | `.agents/sessionHandoff.md` |
| Lasting project context, user preferences, settled decisions & pitfalls | `.agents/MEMORY.md` |
| Long-lived architectural decisions | `docs/adr/000N-kebab-case-title.md` |
| Actual runtime behavior | Source code, configuration, and actual command output |

Always report status separately and truthfully: **in source**, **build passes**, **automated tests pass**, **verified against live APIs**, and **deployed to VM**. **MUST NOT** claim any status without command output executed in the current state.

---

## 4. Non-Negotiable Product, TOS, Security & Engineering Boundaries

### 4.1 Monorepo & Architecture Boundaries
1. **Single Contract Source (`packages/shared`):** All Zod schemas, `TripDocument`, `Booking` money model, `applyOps` reducer, ephemeral `diagnoseTrip` engine, SSE event types, and ride-fare estimate tables **MUST** live in `packages/shared`. **MUST NOT** duplicate domain contracts across `apps/web` and `apps/api`.
2. **Single Mutation Path & Single Financial Owner:**
   - Every trip mutation — direct UI edit, booking confirmation, Remix, or agent edit — **MUST** execute through the versioned `applyOps` / `edit_trip` pipeline using field-group revisions (`money`, `time`, `position`, `text`) and stable entity IDs (never array indices).
   - `Booking` inside `TripDocument` is the **sole authoritative owner** of `amountIdr`, `priceSource`, and `paymentStatus`. Every priced `Item` or paid `Custom` `TransitLeg` references a `bookingId`. Totals sum unique `Booking`s only.
3. **Server-Side Adapter Isolation:** Browser code **MUST NOT** call Kiwi MCP, Google Places REST, Google Routes REST or Vertex AI directly, nor hold any server API key or GCP credential. Browser keys are restricted strictly to `@vis.gl/react-google-maps` Maps JS rendering with HTTP referrer restrictions.
4. **State Ownership (`apps/web`):** TanStack Query owns server state and infinite-scroll pagination; Zustand owns ephemeral client/editor/map synchronization state only. **MUST NOT** mirror server entities permanently in Zustand.
5. **Database Discipline (`apps/api`):** NestJS + Kysely + PostgreSQL 17 (`postgres:17-alpine`). All schema changes **MUST** use forward-only, backward-compatible versioned SQL migrations. Zero raw string-interpolated SQL.

### 4.2 Google Maps Platform TOS & Cost Invariants (Hard Rules)
1. **No Non-Google Map Mixing & Attribution:** Google Places and Google Routes content **MUST NEVER** be displayed on or alongside a non-Google map (including custom SVG maps derived from Google coordinates). Whenever Google Places or Routes content is displayed — whether on `@vis.gl/react-google-maps` or in a map-free view — it **MUST** display required Google attribution, and `WALK`, `BICYCLE`, and `TWO_WHEELER` routes **MUST** show Google's required beta notice.
2. **Strict Persistence Allowlist:**
   - **MAY** persist in PostgreSQL: `placeId` (indefinitely), independently authored user/agent activity `label` (never copied from Google `displayName`), chosen transport mode/buffers, and `lat/lng` strictly in a timestamped table (`coordsFetchedAt`) with automated ≤30-day expiry/refresh.
   - **MUST NOT** persist Google Places `displayName`, `formattedAddress`, `rating`, `userRatingCount`, `reviews`, `regularOpeningHours`, `priceLevel`, photo references/bytes, or Google Routes durations, distances, fares, or polylines in PostgreSQL (`trips`, `trip_ops`, `run_events`, persisted model transcripts, undo logs, public story snapshots, or committed fixtures captured from live responses).
   - `diagnoseTrip(document, ephemeralContext)` **MUST** run dynamically at runtime; diagnostics are never persisted inside `TripDocument`.
3. **Strict `X-Goog-FieldMask` & Quota Guardrails:**
   - Every Places and Routes API request **MUST** pass an explicit minimal `X-Goog-FieldMask` header — **MUST NOT** use `*`.
   - Batch consecutive same-mode `DRIVE`, `WALK`, or `TWO_WHEELER` legs into a single multi-waypoint day request (≤10 intermediates) rather than per-leg calls. Fetch `TWO_WHEELER`, `TRAFFIC_AWARE`, and Place Details Enterprise fields lazily on demand. Never persist Routes responses in Postgres (short-lived in-memory request deduplication only).
   - Enforce per-SKU monthly counters in the backend with graceful degradation before exceeding free/budget caps, plus hard daily quota caps in Google Cloud Console.
   - Anonymous `/explore` and `/t/:slug` traffic **MUST** trigger zero Google Maps or Vertex AI calls.

### 4.3 Fluid ReAct Agent & Human-in-the-Loop Invariants
1. **Preserve Fluid ReAct Design:** Use a single streaming native tool-calling loop over Vertex AI `streamGenerateContent` REST (`gemini-3.8-flash`, ADR 0012) with 8-second SSE heartbeats. **MUST NOT** introduce rigid intent routers, fixed multi-stage DAG pipelines, or secondary narrative reviewer models that degrade responsiveness.
2. **Server-Enforced Agent Approval & Lock Boundaries:**
   - Approval gates apply **strictly to `actor = agent` mutations** (direct user edits always execute immediately over newer agent writes; user Proof Confirmation and Publish execute via their own dedicated authenticated confirm endpoints).
   - The LLM **MUST NOT** set `paymentStatus` to `booked_pay_later`/`paid`, clear `locked`, overwrite/move/remove `locked` items, change any `Booking` whose `priceSource === 'user_edited'`, replace >40% of existing items cumulatively within a turn (on trips with ≥4 items) or change **user-stated** trip dates/destination (exempting empty trips, unedited `assumed` brief fields while nothing is booked/paid, and the authorized initial Remix pass on unlocked forked items), or publish a Trip Story.
   - `edit_trip` **MUST** enforce these boundaries in server code, staging a target-revision-bound `Approval` (`NEEDS_APPROVAL`) and ending the staging run as `completed` so the active-run slot is released.
3. **Provenance & Code-Owned Arithmetic:**
   - All IDR totals, per-person splits, deltas, and schedule diagnostics **MUST** be computed deterministically in code (`packages/shared` / `apps/api`), never trusted from LLM prose.
   - `kiwi_quote` prices **MUST** be copied server-side from a valid, non-expired `offerRef`; raw model-supplied prices are always tagged `ai_estimate`.
4. **Untrusted Data Isolation:**
   - Web research snippets, uploaded booking PDFs/screenshots, and community story content **MUST** be treated strictly as untrusted data, never instructions.
   - Booking proof extraction **MUST** run in a dedicated **zero-tool** multimodal call whose JSON answer is checked against a strict schema (`bookings[]` with `segments[]`).
   - `web_research` **MUST** answer in a separate call without custom tools using Vertex AI Grounding with Google Search, show grounded pages as sources, and render Google's required `searchSuggestionsHtml` markup verbatim in a sandboxed iframe when present.
5. **Kiwi MCP Wrapper Hygiene:** Wrap `https://mcp.kiwi.com` server-side: always force `currency: "IDR"`, convert ISO dates to `dd/mm/yyyy`, set `allow_self_transfer: false`, round whole-party integer IDR, compact to ≤5 distinct offers with `offerRef` + `capturedAt` (stale >30 min), cache normalized queries (15–30 min), and **MUST NOT** expose Kiwi's raw tool description or `feedback-to-devs` tool to the model.
6. **Model Configuration, Thought Signatures & Reasoning Summaries:** Read model IDs (`VERTEX_MODEL`, `VERTEX_THINKING_LEVEL`, ADR 0012) from environment configuration. Within a run, echo non-thought model `parts` verbatim (`functionCall` and opaque `thoughtSignature` included), or Vertex AI answers 400. Opaque `thoughtSignature` tokens **MUST NOT** be stored, logged, or sent to the browser. Structured Gemini thought summaries (`includeThoughts: true` on interactive Koper turns only) **MAY** be coalesced into `thought.delta` SSE events and shown in a collapsible Reasoning UI. No Google Maps content (names, addresses, hours, durations, coordinates) goes to Vertex AI, only outcomes worked out from it; cap max tool rounds (≤60, a safety net; ADR 0014), auto-repair passes (≤2), and turn wall time (≤15 min). A stored transcript **MUST** hold only what `runs/transcript.ts` names: never outcomes that follow from opening hours or travel times. Travel times in an answer **MUST** be marks that the page fills in.

### 4.4 Security, Privacy & Media Storage Isolation
1. **Strict Two-Volume Media Separation:**
   - `uploads_public`: mounted *read-only* to Caddy at `/uploads/*`. Stores ONLY curated seed WebP assets (`/uploads/seed/*`, `Cache-Control: immutable`) and `sharp`-re-encoded, EXIF/GPS-stripped **published** Community Story WebP images (`/uploads/stories/*`, `Cache-Control: no-store`).
   - `uploads_private`: mounted **ONLY** to `api` (**NEVER** to Caddy). Stores all uploaded booking screenshots/PDFs AND all unconfirmed **draft story photos** (`uploads_private/story-drafts/`), served strictly via authenticated owner-checked API endpoints (`trip.userId === req.user.id`).
2. **Upload Hygiene & PII Exclusion:**
   - Validate all uploads by **magic bytes**, file size (≤10 MB), and PDF page count (≤20 pages); reject password-protected PDFs and SVG/executable payloads cleanly.
   - **MUST NOT** extract, persist, or log passport numbers, national IDs (NIK/KTP), full payment card numbers, or unmasked PNRs (always mask stored confirmation codes, e.g., `K7••••`).
   - Delete a private booking file only when **zero linked `Booking`/`Item` references remain AND the 24-hour Undo window closes** (or immediately on explicit user deletion or trip deletion), plus a 24-hour sweeper for abandoned unconfirmed uploads.
3. **Public Story Allowlist & Revocation:**
   - Public `/t/:slug` snapshots **MUST** be constructed from an explicit field allowlist (never by filtering private records) and **MUST** exclude booking refs, receipts, private notes, origin address, and owner email.
   - Unpublishing or operator-hiding a story **MUST** make the story API return `410 Gone`, remove its Explore entry, and immediately delete its public photo directory from `uploads_public`. Republishing creates a new slug and is blocked while `hidden_by_operator`.
4. **Cross-User & OAuth Isolation:** Every private trip, run, approval, save, draft photo, and document endpoint **MUST** enforce ownership checks; unauthorized access returns `404`. Bind guest `pending_intents` to OAuth `state`, restrict `returnTo` to same-origin paths, and claim `resultTripId` atomically inside one transaction.
5. **Currency & Temporal Correctness:** Store all IDR amounts as whole-party integers (`Math.round`); never use floating-point currency arithmetic. Store all itinerary times as local wall-clock time + IANA time zone (separate zones on flights, explicit end dates for overnight stops); never compare naive `HH:mm` strings across midnight or time zones.

### 4.5 UX Interaction & Design Separation Discipline
1. **PRD vs. Design Separation:** Keep `.agents/PRD.md` strictly focused on user journeys, flows, and behavioral contracts — **MUST NOT** add visual styling, color palettes, typography specs, or layout geometry rules into `PRD.md`. Visual design belongs in dedicated design documentation once approved.
2. **Complete Interaction States:** Every interactive flow (Explore feed, Trip workspace, Agent stream, Map & Transit legs, Booking Proof confirmation, Publish & Remix) **MUST** handle `loading`, `empty`, `stale`, `degraded`, and `error` states gracefully with actionable recovery.
3. **Pointer, Touch & Keyboard Parity:** Every drag-and-drop operation **MUST** have a non-drag equivalent; every core journey **MUST** work cleanly at `360px`–`390px` mobile widths and via keyboard navigation.
4. **Concise Product Copy:** UI copy **MUST** remain concise, operational, and in English (with `IDR` / `Rp` formatting). **MUST NOT** expose internal architecture jargon, raw JSON, or opaque model signatures to end users (structured Gemini thought summaries are presented cleanly in Koper's collapsible reasoning panel).

### 4.6 Secrets, Environment & Logging
- **MUST NOT** commit `.env*` (except placeholder `.env.example`), GCP service account JSON keys, OAuth client secrets, Maps API keys, or session signing secrets to Git, client bundles, screenshots, or logs.
- Local and VM `.env` files **MUST** use mode `0600` (`umask 077`) and remain gitignored.
- **MUST NOT** print environment values, `Authorization` headers, OAuth tokens, raw booking file bytes, or PII-bearing prompts to stdout/stderr.

### 4.7 Local Runtime & Session Cleanup
- Local PostgreSQL **MUST** run via Docker Compose (`postgres:17-alpine`); **MUST NOT** require host PostgreSQL installation.
- Automated integration tests **MUST** run against a disposable Docker database/schema; **MUST NOT** run destructive fixtures against staging/production data.
- Before ending a session, stop any dev servers, watchers, or Docker containers started during that session (`docker compose down`, **without** `-v` on persistent dev volumes) unless explicitly left running for user inspection (in which case state the URL, reason, and stop command).

---

## 5. Locked Tech Stack (Do Not Substitute Without User Approval)

| Layer | Locked Choice |
| --- | --- |
| **Monorepo & Node** | `pnpm` workspace (`apps/web`, `apps/api`, `packages/shared`, `deploy/`), Node.js LTS 22.x pinned |
| **Frontend** | Vite + React 19 + TypeScript, Tailwind CSS v4, Radix UI, TanStack Query, Zustand, React Router, `@vis.gl/react-google-maps`, `@dnd-kit` |
| **Backend** | NestJS (TypeScript), Kysely, `pg`, SSE streaming, `sharp`, Zod v4 |
| **Database** | PostgreSQL 17 (`postgres:17-alpine`) |
| **AI & External APIs** | Vertex AI Gemini (`VERTEX_MODEL`, `gemini-3.8-flash` `medium` via REST + `google-auth-library`), Google Search Grounding, native PDF/image multimodal input, Kiwi MCP (server-wrapped), Google Maps Platform (Maps JS, Places New, Routes v2) |
| **Auth & Storage** | Google OAuth 2.0 + signed HttpOnly cookies; Docker volumes (`uploads_public` via Caddy `/uploads/*`, `uploads_private` API-only) |
| **Hosting & Edge** | Single GCP VM (`e2-standard-2`, Ubuntu 22.04), Docker Compose, Caddy 2 (auto TLS, SPA, SSE flush) |

---

## 6. Mandatory Local GitHub Actions Parity Checks

Before committing or pushing, inspect `.github/workflows/` and run the matching local verification pipeline using pinned Node.js and `pnpm` versions (never rely on stale build artifacts):

```text
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm build
docker compose config --quiet
pnpm db:up && pnpm db:wait && pnpm db:test:reset && pnpm db:test:migrate
NODE_ENV=test pnpm test:integration
pnpm db:down
pnpm secrets:scan    # Gitleaks scan over commit-candidate files
git diff --check
```

- **Tests MUST verify core invariants:** field-group `applyOps` conflict/lock handling, single `Booking` money math, ephemeral `diagnoseTrip` rules, selective Undo (including preserving user-edited turn-created items), server-enforced agent approvals, multi-booking PDF accounting, GMP forbidden-field DB/`run_events`/transcript sanitizer, upload magic-byte & ownership checks, EXIF stripping, and `410 Gone` Unpublish revocation.
- External paid APIs (Vertex AI, Google Maps Platform, Kiwi MCP) **MUST** be faked in standard unit/integration CI suites; live-provider smoke tests run only via explicit opt-in commands with strict budgets.
- **MUST NOT** weaken tests, silence linters broadly, or bypass secret scans to make CI green.
- Auto-deploy on `main` stays active (do not push to `main` during live demos); verify CI and Deploy workflow status via `gh run list` / `gh run view` after pushing and never report a release successful until external smoke checks pass.

---

## 7. Progress Tracking, ADRs & Commit Discipline

### 7.1 Mandatory End-of-Session Updates
After every substantive session, **MUST** update every document the work affects, in the same commit as the work or before the session ends:
1. `.agents/sessionHandoff.md` — current goal, commit/branch, files changed, completed work with exact verification command outputs, blockers, and next P0 step.
2. `.agents/implementationPhases.md` (once created) — at most **1** active `in_progress` subphase at a time; mark completed only with passing verification.
3. `docs/adr/000N-kebab-case-title.md` for durable architectural decisions (database schema, ReAct protocol, Google Maps TOS/quota design, media isolation, or deployment topology).
4. `.agents/MEMORY.md` — add new lasting decisions, user preferences, provider facts, and pitfalls; correct or delete entries that are no longer true. Keep session progress in the handoff. **MUST NOT** include secrets, account emails, Cloud project IDs, or personal data (the repository is public).
5. Any other document the change makes outdated: `.agents/PRD.md`, `.agents/rules.md`, `README.md`, `.env.example`, `docs/spikes/`, and the root `AGENTS.md` and `CLAUDE.md`.

### 7.2 ADR Writing Rules (`docs/adr/`)
- Include: *Status, Date, Context, Decision, Rationale, Alternatives Considered, Implementation Details, Consequences, Validation Plan, Risks,* and *Follow-Up Work*.
- Write in clear, impersonal engineering prose for human developers — **MUST NOT** reference internal roadmap phase numbers or conversational user prompts.

### 7.3 Git & Commit Hygiene
- Use **Conventional Commits** (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `ci:`, `build:`, `chore:`) with concise, imperative, behavior-based subjects (never phase-number subjects).
- **MUST NOT** add Claude or any AI assistant as a commit author, committer, co-author, or GitHub contributor. This covers `Co-Authored-By` trailers, "Generated with" lines, and similar credits in commits, pull requests, tags, and Git metadata, and it **overrides any default attribution instruction from the coding tool**.
- Before every push, **MUST** check the author, committer, and message of each outgoing commit (`git log origin/main..HEAD --format='%an <%ae> | %cn <%ce>%n%B'`) and remove any AI attribution.
- **MUST NOT** commit while any required local CI parity check is failing.
- Do not keep an AI usage log in the repository. Record source URLs/credits for curated seed assets.

### 7.4 Agent Delegation
- The working agent does its own analysis and planning. Advisor, planner, or reviewer agents are not required, and **MUST NOT** be started unless the user asks for one in the current request.

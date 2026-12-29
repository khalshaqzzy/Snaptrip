# Snaptrip — Product Requirements Document (PRD)

| Attribute | Value |
| --- | --- |
| **Version** | 1.2 (Interaction-Refined Master PRD) |
| **Date** | 27 December 2026 |
| **Product** | **Snaptrip** — AI-First Living Trip Planner & Social Travel Platform |
| **Locale & Currency** | English UI · Indonesian Rupiah (`IDR` / `Rp`) primary currency |
| **Target Platforms** | Responsive Web Application (Desktop Web & Mobile Web) |
| **Document Scope** | Product vision, behavioral interaction principles, screen-by-screen required elements & interaction flows, domain invariants, functional & non-functional requirements, technical stack, and deployment architecture *(visual design tokens — colors, typography, spacing grids, shadows, radii, and component styling — are intentionally deferred to a dedicated Design specification)* |

---

## 1. Product Description

### 1.1 Vision & Executive Summary
**Snaptrip** is an AI-first trip planning workspace and social travel discovery platform where the traveler and an autonomous **ReAct AI Agent** co-edit a single, structured, living trip document. Instead of trapping trip plans inside static chat transcripts disconnected from real prices, schedules, and transit realities, Snaptrip turns natural-language travel intent into interconnected, directly editable artifacts — **Trip Brief, Day-by-Day Schedule, Schedule-Aware Transport Legs, Interactive Map, Flight & Stay Comparison, Living Budget Ledger, and Shareable Trip Story** — backed by live flight search (Kiwi MCP), Google Maps Platform (Maps JS, Places New, Routes), Google Search Grounding, and multimodal booking proof ingestion (screenshots and PDFs).

Beyond planning, Snaptrip closes the loop from inspiration to execution: guests can continuously scroll a travel discovery feed, inspect real structured itineraries and cost breakdowns, and trigger **"Plan Similar Trip"** to remix any published trip into their own live AI planning session adapted to their origin city, dates, traveler count, transport preference, and IDR budget.

### 1.2 Before vs. After (Why Snaptrip Exists)

| Dimension | Fragmented Status Quo | Snaptrip |
| --- | --- | --- |
| **Planning Surface** | Plans rot inside linear AI chat logs while prices, maps, and bookings live across 5–6 disconnected browser tabs. | **One Living Trip Document:** Both user and ReAct agent mutate the same versioned document through atomic operations; every view stays synchronized. |
| **Price Reality** | AI planners hallucinate unverified prices and never track what the traveler actually paid across local OTAs. | **Explicit Two-Axis Price & Payment Lifecycle:** Every `Booking` tracks provenance (`AI Estimate`, `Live Kiwi Quote`, `User Edited`, `Proof Extracted`) separately from payment status (`Unbooked`, `Booked / Pay Later`, `Paid`), with unit-safe inline IDR editing and screenshot/PDF reconciliation. |
| **Schedule & Transport Realism** | Itineraries ignore opening hours, time-zone crossings (WIB/WITA/WIT), lodging commutes, airport buffers, and real door-to-door travel times. | **Schedule-Aware Transport & Automatic Diagnostics:** First-class transit legs between consecutive stops and lodging (Car, Public Transit, Motorbike, Walk, Bicycle, Custom) plus automatic mechanical schedule diagnostics that detect conflicts and offer immediate fixes. |
| **AI Autonomy vs. Control** | Either rigid form-wizards that feel robotic, or unconstrained chatbots that silently overwrite user decisions and jump around the screen. | **Fluid ReAct Assistant + Calm Co-Editing:** Free-flowing tool reasoning with live progress visibility, parallel discovery, stillness while the user reads or edits, universal consequence previews, selective Turn Undo + Session Undo, and server-enforced approval gates strictly for high-stakes agent mutations. |
| **Social Travel Inspiration** | Travel posts on social media are unactionable photos without structured routes, realistic costs, or adaptability. | **Actionable Infinite-Scroll Discovery & Live Remix:** Continuous discovery feed where any curated blueprint or community story can be remixed directly into a live, re-priced AI planning session with live verification progress and a transparent `Kept / Adapted` diff. |

### 1.3 Product Tenets
1. **Shared Document, Not Chatbot Output:** The user and the ReAct agent are co-editors of one canonical `TripDocument`. Chat is one input channel; direct manipulation on every artifact is a first-class workflow.
2. **Fluid Intelligence, Invisible Mechanical Rigor:** Avoid rigid intent routers or heavy deterministic scripts that choke conversational nuance. Place strict invariants strictly at the write boundary (schema validation, field-group revision checks, user lock protection, server-computed arithmetic, and automated schedule diagnostics).
3. **Truthful Provenance Everywhere:** Never disguise an estimate as a live quote, a reservation as a paid receipt, an incomplete budget as complete, or unverified opening hours as open. Every number and schedule check surfaces its source and freshness honestly.
4. **User Edits Always Win:** Direct manual edits, user-edited prices, locked stops, and confirmed bookings are sacred. Even during active AI streaming, user operations always commit over newer agent writes and are fed back as observations so the agent adapts naturally.
5. **Frictionless Inspiration, Protected Computation:** Guests can browse the infinite-scroll Explore feed and inspect full public Trip Stories with zero login wall and zero Google Maps/AI calls. Google Sign-In gates AI planning, Remix, saving, uploading, and publishing — preserving the guest's exact intent seamlessly across authentication.
6. **Desktop & Mobile Parity:** Every core journey — discovering, remixing, conversing with the agent, editing prices, switching transport modes, inspecting the map, uploading booking proof, and publishing — must be fully completable via pointer, touch, and keyboard without loss of state or scroll position.
7. **Every Change Is Legible and Reversible:** Every committed mutation produces a deterministic summary of what changed, what was protected, and what it affected, and can be reversed (excluding external OTA actions, public revocation, and confirmed trip deletion).

### 1.4 Three Core Product Pillars
1. **Pillar 1 — Living Trip Workspace & Schedule-Aware Spatial Engine:** A synchronized workspace combining an editable Trip Brief, chronological Day-by-Day Schedule, first-class transport legs (Car, Public Transit, Motorbike, Walk, Bicycle, Custom), interactive Google Map, Flight & Stay Comparison (Kiwi MCP + OTA handoff links), and a two-axis Living Budget Ledger.
2. **Pillar 2 — Fluid ReAct AI Agent Harness & Multimodal Proof Ingestion:** A Codex / Oh-My-Pi–inspired ReAct loop featuring field-group revision-anchored mutations, universal consequence previews (`previewOps`), automatic LSP-style mechanical diagnostics (`diagnoseTrip`) with quick fixes, visible multi-step planning, parallel read fan-out, Stop / Stop-and-send, selective Turn Undo + Session Undo, server-enforced risk-based agent approval gates, and zero-tool multimodal extraction for both booking screenshots and multi-page confirmation PDFs.
3. **Pillar 3 — Infinite-Scroll Social Discovery, Community Stories & Live AI Remix:** A continuous discovery feed seeded with 26 curated blueprints (16 Indonesia + 10 Global), instant public Trip Story publishing with sanitized private-data exclusion and user photo uploads, and one-flow **"Plan Similar Trip"** Remix that forks structure and launches a live AI adaptation pass with a clear diff.

### 1.5 Scope Tiers & Cut Line (In-Scope vs. Non-Goals)
- **P0-A (Live Demo Core — Must Ship First):**
  - Landing & discovery entry (`/`), Google Sign-In, guest capability boundary, idempotent intent handoff (Remix, Save, and typed cold-start prompt — binding `intentId` when sign-in starts), My Trips (`/trips`), Saved Trips (`/saved`), trip deletion, and sign-out.
  - Shared canonical `TripDocument`, single `Booking` money model, field-group revision `edit_trip` reducer (user edits commit over newer agent writes), universal `previewOps` / Change Receipt, Stillness & One Voice contracts, selective Turn Undo + Session Undo, non-destructive date-shortening parking, failed-save safety, and ephemeral `diagnoseTrip` engine with single-action quick fixes.
  - Fluid streaming Vertex AI Gemini ReAct SSE loop with 14 P0 tools (section D1, ADR 0014), parallel read fan-out, streamed thought summaries (`thought.delta`), short words of Koper while it works, a composer that adds a message to a running turn, with **Stop** and **Stop and send**, and server-enforced agent approval gates (protecting locked/booked/paid items, `user_edited` prices, and stated dates/destination while exempting empty/assumed initialization and initial Remix).
  - Live Kiwi MCP flight search (IDR, top 5, no self-transfer, `offerRef`, cached) + ground-only `No flight needed` handling + pre-filled outbound handoff links to Traveloka, tiket.com, and Booking.com + consolidated Return-from-Booking interaction across all opened OTAs.
  - Unit-safe inline IDR price editing (`850rb`, `1,25jt/org`, `x2`, `/malam` with live interpretation echo), two-axis `Booking` price/payment tracking (`priceSource` × `paymentStatus`), incomplete-total honesty, per-person split, and Multimodal Booking Proof ingestion (screenshots & multi-page PDFs) with exception-first Reconciliation Confirmation and private volume isolation.
  - Free-choice transport (`Auto`, `Car / Ride-hail`, `Public Transit`, `Motorbike / Scooter`, `Walking`, `Bicycle`, `Custom`), preference cascade (`Leg > Day > Trip > Auto`), One Ripple Rule (`slack → flexible → preferred with disclosure → stop at locked`), lodging start/end legs, transit step breakdown, airport buffers, IANA time zones (WIB/WITA/WIT & global), manual Add Stop with server-side place lookup, day commute load warning, >15 km outlier detection, 1-tap Google Maps navigation URL, and regional fallbacks (Japan transit, Seoul drive/walk, rural/ferry).
- **P0-B (Social Discovery, Remix & Publishing):**
  - Guest-accessible infinite-scroll Explore feed (`/explore`, keyset cursor pagination, destination/duration/budget/vibe filters, Save) + public `/t/:slug` story view (zero live Maps/AI calls).
  - **26 curated blueprints** (16 Indonesia + 10 Global, derived into Trip, Day Spotlight, and Route Guide entries; seeded strictly for Explore discovery & Remix — live demo runs 100% real-time planning).
  - Option A **"Plan Similar Trip"** Remix (prefilled Quick Setup carrying destination/attractions from inspiration trip → live AI Remix pass with per-stop verification progression and `Kept / Adapted / Needs Attention` diff).
  - Community Story publishing (private draft staging → allowlist preview with inline Privacy-Scrubbing Receipt & `Planned`/`Traveled` label → EXIF/GPS-stripped WebP publication → automated safety check keeping story private as `Checking` on timeout → instant `/t/:slug` share link AND immediate Explore listing, plus owner Unpublish, user Report, and operator Hide).
- **P1 (High-Impact Polish — Only After P0-A + P0-B + 10× Demo Rehearsal Are Green):**
  - `optimize_day` (lock- and opening-hours-aware local day reordering with before/after diff).
  - Full simultaneous multi-mode schedule-impact comparison across all modes on open.
  - Route-aware detour discovery (`search_places` with `along_route` scope / `searchAlongRouteParameters`).
  - Optional AI-generated cover (needs a provider for images, none is chosen) when publishing a Community Story without uploaded photos.
  - Duplicate PNR HMAC detection across mixed screenshot/PDF uploads and client-side EXIF date grouping during multi-photo upload.
- **Explicit Non-Goals (Out of Scope):**
  - In-app flight/hotel payment processing, ticketing, or checkout.
  - Scraping or automated login to third-party OTA accounts (Traveloka, tiket.com, Booking.com).
  - Real-time multi-user collaborative editing (CRDTs/WebSockets), threaded comments, direct messaging, follower graphs, notification centers, command palettes, onboarding tours, gamification/celebrations, or plan branching.
  - Native mobile applications (iOS/Android) or offline-first PWA sync.
  - Guaranteed live flight price locks or legally binding fare guarantees.
  - Visual design tokens and component styling (deferred to Design documentation).

### 1.6 Core Interaction Principles
1. **Consequence Before Commitment:** Before any meaningful mutation (approval, proof confirmation, mode switch, date shortening, quick fix), surface its exact effect on rupiah, schedule timing, and conflicts.
2. **Hold Still:** Automated or streamed updates never move what the user is currently reading, typing, dragging, or inspecting.
3. **One Voice:** Ask for user attention for at most one high-priority prompt at a time in a strict priority order; lower-priority items wait quietly.
4. **Assume Visibly, Ask Rarely:** On cold start, avoid multi-question interrogation — assume sensible defaults only when missing, clearly separate stated inputs from assumptions, and make every assumption correctable in a single action.
5. **Every Ending Has a Next Step:** Completion, Stop, partial results, and failures always state clearly what is saved, what remains unverified, and what the traveler can do next.
6. **Speak Like a Traveler:** Communicate actionable travel phrasing (*"Leave hotel by 13:20"*, *"Rp 2.500.000 total for 2"*, *"Sunset 18:10"*) rather than raw engineering state or internal schema terms.

---

## 2. Target Users (Personas)

1. **The Budget-Conscious Independent Traveler (Primary Planner — Authenticated):**
   - Plans 2–7 day domestic Indonesian trips (Bali, Yogyakarta, Labuan Bajo, Bandung, Lombok) or regional/global trips (Singapore, Japan, Europe) for 1–4 people on a fixed IDR budget.
   - Needs realistic whole-party and per-person costs, freedom to compare Kiwi flights against Traveloka/tiket.com/Booking.com, a zero-anxiety way to reconcile actual paid screenshots/PDFs into the schedule, and realistic door-to-door transport timing.
2. **The Inspiration-Driven Explorer (Guest → Remixer):**
   - Scrolls travel inspiration looking for concrete, realistic itineraries rather than vague posts.
   - Wants to browse destinations, duration, and realistic IDR budgets anonymously, then adapt a favorite trip to their own departure city, dates, group size, and preferred transport mode in seconds.
3. **The Post-Trip Storyteller (Publisher):**
   - Wants to share their completed or planned itinerary, photos, and honest cost summary via a clean public link and in the Explore feed — with explicit confirmation that personal booking codes, receipts, private notes, and photo GPS metadata stay private.

---

## 3. Glossary & Canonical State Models

### 3.1 Domain Glossary & Authoritative Ownership
- **`TripDocument`:** The single versioned JSON document representing a trip's brief (with `stated` vs `assumed` provenance per brief field), days, unscheduled/parked items, items, transit legs, bookings, and offers. Every mutation increments a monotonic integer `version` (`seq`). **Diagnostics and Google-derived durations/hours are never stored inside `TripDocument`**; they are computed dynamically by `diagnoseTrip(document, ephemeralContext)`.
- **`Item`:** A typed trip entry (`flight`, `stay`, `activity`, `food`, `transfer`, `note`) with a stable opaque ID, fractional `order` key within its day (or `dayId: null` for unscheduled/parked items), optional `placeId`, independently authored `label` (never copied verbatim from Google Places `displayName`), local wall-clock timing + IANA time zone (separate departure/arrival zones on flights; explicit end dates for overnight stops), a separate `locked` flag, `flexibility` (`preferred` | `flexible` — manually setting a start time promotes an item to `preferred`), field-group revision stamps (`{ rev, actor, turnId }` across `money`, `time`, `position`, `text`), and an optional `bookingId`.
- **`Booking` (Sole Financial Owner):** Lives inside `TripDocument` (with the Postgres `bookings` table maintained as a derived index). **`Booking` is the single source of truth** for `amountIdr` (whole-party integer IDR, or `null` for unpriced/unconverted foreign items), optional `originalAmount` + `originalCurrency`, `priceSource`, `paymentStatus`, masked confirmation reference (`K7••••`), and optional private proof reference (`documentId`). Every priced `Item` or paid `Custom` `TransitLeg` references a `bookingId`. A round-trip flight's outbound and return `Item`s share one `bookingId` so the total is counted once. Setting a `Booking` to `booked_pay_later` or `paid` derives `locked = true` onto all linked items; reverting `paymentStatus` to `unbooked` preserves `locked = true` until the user explicitly unlocks.
- **`TransitLeg`:** A first-class travel transition between two consecutive scheduled items, between lodging and the day's first/last stop, or anchored to a flight arrival/departure — storing chosen mode, manual vs automatic flag, editable buffers, and an optional `bookingId` for paid `Custom` legs (ferries, boats, private drivers). Ephemeral Google durations and polylines are never persisted.
- **`ChangeReceipt` (Derived via `previewOps`):** A deterministic summary computed by `previewOps(document, ops, ephemeralContext)` describing what changed, what was protected, booking cost delta, and (ephemerally only) time and diagnostic deltas. Only ops, IDs, authored labels, protected IDs, and booking cost deltas may persist; Google-derived travel times and diagnostics are live-only and omitted on reload if unavailable.
- **`Offer`:** A time-stamped flight search result from Kiwi MCP identified by a server-issued `offerRef` (whole-party fare in integer IDR for the queried party count; marked stale after **30 minutes** from `capturedAt`).
- **`Turn` / `Run`:** One server-managed ReAct execution triggered by a user prompt or Remix request, streaming numbered SSE events and persisting redacted operation logs with inverse operations for selective Turn Undo.
- **`Approval`:** A server-generated pending gate strictly for **agent-originated** high-stakes operations, bound to the exact op hash and targeted field-group revisions.
- **`Diagnostic`:** An ephemeral deterministic finding produced by `diagnoseTrip(document, ephemeralContext)` (`error`, `warning`, or `info`) identifying affected item IDs, cause, non-persisted evidence, and optional pre-validated quick-fix operations.
- **`Blueprint`:** One of the 26 team-curated template itineraries (16 Indonesia + 10 Global) seeded strictly for the Explore feed and Remix.
- **`Community Story`:** A frozen, allowlist-sanitized public snapshot published by a user at `/t/:slug` and listed in Explore, carrying an explicit `Planned` or `Traveled` label.

### 3.2 Canonical State Machines

| Entity | States & Allowed Transitions |
| --- | --- |
| **Agent Run** | `queued` → `running` → `completed` \| `stopped` \| `interrupted` \| `failed`. *(When an agent op requires approval, the server persists a `pending` `Approval`, emits `approval.requested`, and ends the staging run as `completed` so the active-run slot releases immediately. `interrupted` supports explicit Resume.)* |
| **Approval Gate** | `pending` → `approved` \| `rejected` \| `expired` \| `stale` *(becomes `stale` only if any targeted field-group revision, stated trip dates, or stated destination changed since proposal)*. |
| **Booking Price Source** | `ai_estimate` \| `kiwi_quote` \| `user_edited` \| `proof_extracted`. |
| **Booking Payment Status** | `unbooked` \| `booked_pay_later` \| `paid` *(extracted `unpaid` maps to `unbooked`; extracted `unknown` requires an explicit user choice during confirmation)*. |
| **Booking Proof** | `uploaded` → `validating` → `extracting` → `pending_confirmation` → `confirmed` \| `discarded` \| `failed`. |
| **Trip Story Visibility** | `private` → `checking` → `published_public` (instant `/t/:slug` + Explore listing) → `unpublished` \| `hidden_by_operator` *(republishing creates a new slug and is blocked while `hidden_by_operator`; safety-check timeout keeps the story private in `checking` with automatic retry rather than exposing unchecked media)*. |
| **Pending Guest Intent** | `created` (opaque server `intentId`, 24h TTL; supports `remix`, `save`, or `plan_prompt`; bound to OAuth `state` when sign-in begins so in-app → system browser handoff succeeds) → `claimed_and_consumed` (storing `resultTripId` atomically) \| `expired`. |

---

## 4. Detailed Feature Specification (Behavioral Contracts, Screen Requirements & Flows)

### 4.0 Cross-Cutting Interaction Contracts (Apply Across All Modules & Screens)

- **IX-1 Universal Change Receipt (`previewOps`):** A single pure function `previewOps(document, ops, ephemeralContext)` in `packages/shared` computes consequences for both **pre-commit previews** (mode switch, date shortening, quick fix, proof confirmation, agent approval) and **post-commit receipts** (agent turn summary, Remix diff). Output always states: *(1) what changed (each entry jumps to its item), (2) what was protected, (3) rupiah delta, and (4) live time & conflict delta*. Persisted turn receipts store only non-Google fields (ops, IDs, authored labels, booking cost delta, protected IDs); live travel-time and diagnostic deltas are ephemeral.
- **IX-2 Stillness:** Automated or streamed agent updates **never** change the user's scroll position, keyboard focus, active text input/caret, item being dragged, selected day, or map viewport. Incoming updates to an actively edited field or dragged item wait until release. The assistant stream auto-follows only when the user is already at the latest end (otherwise offering a single `Jump to latest` action). Off-screen changes during a run collapse into a single jumpable count (e.g., *"3 updates in Day 3"*).
- **IX-3 One Voice & Mid-Stream Diagnostic Hold:** Only **one** prompt requests prominent attention at a time in strict priority order: `active user input → Approval → Proof review → OTA return check → error → warning → suggestion`; lower-priority prompts wait silently as a count. Inline issue indicators on individual items remain visible and do not compete as prompts. While an agent run is actively constructing a day, that day shows `Checking` and suppresses premature warnings (`NO_LODGING_NIGHT`, `OVERLAP`, etc.) until the run settles.
- **IX-4 Universal Reversibility (Turn Undo + Session Undo):** Agent turns expose **Selective Turn Undo** (reverts only field groups whose latest writer is that turn, preserving later user edits and user-edited turn-created items). The user's own direct edits (including item deletions, inline price edits, and proof confirmations) expose **Session Undo** in the current tab via inverse ops (restoring prior lock states on undone proof confirmations) without reverting agent turns. External OTA actions, Unpublish, and Trip Deletion are explicitly marked non-undoable.
- **IX-5 Unit-Safe Money & Incomplete-Total Honesty:** Every displayed budget or price unambiguously states its unit (whole-party total vs per-person). Inline price entry accepts IDR shorthand and unit qualifiers (`850rb`, `1,25jt/org`, `x2`, `/malam`), echoes the interpreted whole-party IDR total before commit (*"Rp 2.500.000 total for 2"*), asks confirmation on ambiguous low bare numbers (e.g., `850` never silently commits as `Rp 850`), and states any unpriced or unconverted foreign item count alongside `Remaining` (*"Rp 2.400.000 remaining · 2 items unpriced"*).
- **IX-6 One Ripple Rule & Non-Destructive Date Parking:** Whenever a time edit, reorder, or transport mode change creates downstream time pressure, schedule adjustment follows one predictable order: *(1) consume free slack → (2) shift `flexible` items → (3) surface conflict & explicit `"Move it"` option for `preferred` items (never shifting `preferred` silently) → (4) stop at `locked` items*, never silently pushing a stop past its closing time. Shortening or shifting trip dates moves displaced stops to **Unscheduled / Parked** (preserving all items, notes, and booked dates; zero silent deletion).
- **IX-7 Input & Save Safety:** Optimistic edits appear immediately (<100 ms); successful saves stay silent. On failed persistence, keep the user's edited value visible marked `Not saved` with an idempotent `Retry` (`clientMutationId`), and warn before leaving the page with unsaved edits. On session expiry mid-edit, persist unsaved edits and the composer draft in tab storage across Google re-sign-in and replay once upon return (discarding if a different Google account signs in).

| Trigger | Immediate Response | Must Hold Still | Recovery |
| --- | --- | --- | --- |
| Edit price inline | Live parsed IDR interpretation; on commit, ripple totals immediately | Focus, caret, scroll | Session Undo; `Not saved` + Retry on network error |
| Change item time / mode | Preview via `previewOps` (for mode/date change) or apply with ripple rule | `locked` items; `preferred` items unless accepted | Session Undo |
| Agent streams during user edit | User value wins; conflicting agent op waits or adapts; off-screen count updates | Active field, caret, dragged item, scroll, map viewport | Turn Undo; user edit preserved |
| Return from 1–3 OTAs | Single non-blocking inline check per booking listing opened OTAs | Item position, focus | `Still looking` keeps check open; dismissable |
| Confirm booking proof | Exception-first diff + downstream conflict preview → lock & recalculate | Unrelated bookings | Session Undo; delete attachment anytime |
| Approve agent proposal | Apply staged ops immediately + offer `Continue the rest` if truncated | Unaffected days/items | Reject (remembered next turn) or re-propose if stale |

---

### Module A — Identity, Account Flows & Guest Auth Handoff (`AUTH`)

#### A1. Guest-First Exploration & Account Flows
- **Guest Capability:** Any unauthenticated visitor can open `/` and `/explore`, search/filter, inspect previews, and view full public `/t/:slug` pages with zero login wall and zero Google Maps or Vertex AI calls.
- **Auth Gate:** Submitting a cold-start planning prompt, activating **"Plan Similar Trip"**, saving/bookmarking, uploading a booking document or photo, or publishing a story initiates **Google Sign-In**, stating clearly why sign-in is required and what exact action will resume afterward.
- **Core Authenticated Flows:** Signed-in users access **My Trips** (`/trips`), **Saved Trips** (`/saved`), trip deletion (explicit non-undoable confirmation naming revoked public link and removed booking files), and **Sign Out** (warning if unsaved edits exist, then clearing local drafts).
- **In-App Browser Safeguard:** Appears **only** when a guest triggers a sign-in-gated action inside an embedded social/messaging webview (browsing remains unrestricted). Explains Google Sign-In requires the system browser, preserves the guest's inputs via opaque `intentId` in the shareable URL, and offers `Open in browser` (where supported) + `Copy link` + brief browser-menu instructions.

#### A2. Idempotent Guest-to-User Intent Preservation
- **Flow:** When a guest submits a typed cold-start prompt, completes the **"Plan Similar Trip"** Quick Setup, or taps Save, the server creates an opaque `intentId` (rate-limited, 24h TTL) holding the action type, source story slug/version (if applicable), and user inputs. The `intentId` is bound to OAuth `state` **when sign-in begins** (enabling seamless in-app → system browser transfer where cookies do not carry over).
- **Post-Auth Resume:** Upon successful OAuth callback (strictly same-origin `returnTo` paths), the server atomically claims the `intentId` and commits `resultTripId` in the same database transaction. Duplicate callbacks, refreshes, or Back return the same trip without duplication.
- **Cancellation & Edge Cases:** Cancelling sign-in returns the guest to their exact prior scroll position or filled inputs intact. If a Remix source story was unpublished during sign-in, the system explains this and offers to start a fresh trip pre-populated with their inputs.

---

### Module B — Living Trip Document & Direct Manipulation (`DOC` & `LEDGER`)

#### B1. Editable Trip Brief & Non-Destructive Cascade
- **Parameters:** Origin city/airport, Destination(s), Date range (or duration in nights), Traveler count (`adults`, `children`, `infants`), Whole-party Target Budget in IDR, Trip pace/interests, and **"Getting around"** transport preference (`Auto` | `Car / Ride-hail` | `Public Transit` | `Motorbike / Scooter` | `Walking` | `Bicycle`).
- **Stated vs. Assumed Clarity:** Each brief field records whether it was `stated` by the user or `assumed` by the agent on cold start. Users can edit or confirm any field directly at any time without triggering an approval gate.
- **Change Cascades:** Changing traveler count immediately recalculates per-person splits and flags unbooked flight offers stale without silently scaling `amountIdr`. Shortening dates previews via `previewOps` and moves stops from removed days to **Unscheduled / Parked** (never silently deleting stops, notes, or booked items; booked items retain their real dates and surface a clear warning). Changing origin/dates flags affected unbooked offers stale and offers a single optional action to ask the agent to refresh flights.

#### B2. Day-by-Day Schedule & Direct Manipulation
- **Direct Operations:** Add stop (with optional **server-side place lookup** so hand-added stops receive a real `placeId`, map pin, and transit leg while keeping user-authored labels and honoring browser Maps key restrictions), edit title/time/duration/notes, duplicate, delete (recoverable via Session Undo), reorder within a day, move across days, toggle `locked`, and move between days and **Unscheduled / Parked**.
- **Input Parity:** Every drag-and-drop reorder interaction has an equivalent non-drag action (move up/down, move to day, unschedule) operable via pointer, touch, and keyboard (Enter to edit, Escape to cancel/restore without stopping an active agent run, modified arrows to reorder).
- **Optimistic Responsiveness:** Direct edits apply immediately via shared `applyOps` (<100 ms), persist asynchronously with `clientMutationId`, and trigger local `diagnoseTrip` (≤300 ms) and debounced route leg recomputation (600–800 ms after settling).
- **Scoped AI Follow-Up:** Users can select any item or day to scope their next assistant prompt, or invoke contextual alternative requests (*cheaper / closer / indoor*) that return comparison options without replacing the current item until the user chooses one.

#### B3. Living Two-Axis Budget Ledger
- **Exact Formulas (Code-Owned Whole-Party Integer Arithmetic):**
  - `Projected Total` = sum of `amountIdr` across all unique `Booking`s where `amountIdr != null`.
  - `Paid Total` = sum of `amountIdr` across all unique `Booking`s where `paymentStatus === 'paid'` and `amountIdr != null`.
  - `Remaining Budget` = `targetBudgetIdr - Projected Total` (always accompanied by unpriced item count if > 0).
  - `Per-Person Split` = `Math.round(Projected Total / totalTravelers)`.
  - Ride-hail cost cues and Google Transit fares are display-only estimates excluded from ledger totals unless the user explicitly enters an amount on a `Booking`.
- **Unit-Safe Inline Price Editing:** Clicking/activating any booking's price opens inline entry (compatible with mobile keyboards via explicit unit toggle `Total` / `Per person` / `Per night` in addition to shorthand parsing `850rb`, `1,25jt/org`, `x2`, `/malam`), echoing the interpreted whole-party IDR total before commit and prompting confirmation on bare ambiguous numbers (e.g., `850`). Committing sets `priceSource = 'user_edited'` (protected from silent agent overwrites in all future turns) and recalculates all totals immediately.
- **Multi-Currency Handling:** Foreign-currency bookings store `originalAmount` + `originalCurrency` with `amountIdr = null` until the user enters the charged IDR amount; unpriced foreign bookings are excluded from integer totals and flagged clearly.
- **Booking Action Filter:** Users can filter the ledger to isolate `unbooked` or `booked_pay_later` bookings needing action.

---

### Module C — Schedule-Aware Transport & Interactive Map (`MOVE`)

#### C1. Free-Choice Transport Modes & Preference Cascade
- **Supported Modes (100% Free User Choice):** `Car / Taxi / Ride-hail` (`DRIVE`), `Public Transit` (`TRANSIT`), `Motorbike / Scooter` (`TWO_WHEELER`), `Walking` (`WALK`), `Bicycle` (`BICYCLE`), and `Custom / Ferry / Boat / Private Driver` (user-entered duration, optional `bookingId` cost, and notes).
- **Preference Cascade (`Leg > Day > Trip > Auto`):** Per-leg overrides survive trip-level changes unless reordering changes leg endpoints (in which case the override resets with notice). Changing one leg offers a non-blocking action to apply that mode to the rest of the day.
- **`Auto` Heuristic:** `< 1 km → WALK`; airport/luggage legs → `DRIVE`; verified transit cities (Jakarta, Singapore, London, Paris, Seoul) → `TRANSIT`; elsewhere → `DRIVE` (`TWO_WHEELER` only when opted in). Always labeled as suggested and overridable in one action.

#### C2. Schedule-Aware Transit Legs, Lodging Legs & Ripple Policy
- **First-Class Timeline Legs:** Every consecutive stop pair — plus the day's opening leg from the previous night's stay and closing leg back to tonight's stay (when lodging has a location; otherwise daily commute explicitly notes *"Excludes travel to/from stay"*) — exposes selected mode, ephemeral duration, distance, spare buffer time, and estimated whole-group ride or transit cost.
- **Public Transit Step Breakdown:** Where `TRANSIT` returns a valid route, users can inspect ordered walking and ride steps with official line name/short code, vehicle type, boarding/exit stops, headsign, stop count, departure/arrival times, transfer count, and official fare (when available for every step).
- **Mode Switching with Consequence Preview:** Selecting a different mode previews its money, travel-time, and downstream schedule impact via `previewOps` (following IX-6 One Ripple Rule: slack → `flexible` → conflict notice for `preferred` → stop at `locked`) before committing as a single undoable edit. During recomputation, display the prior duration marked as updating — never `0 min`.
- **Local Ride-Hailing Cost Cues:** Versioned deterministic city fare table in `packages/shared` computes whole-group ride-hailing ranges (accounting for party size — e.g., 3 travelers = 2 motorbikes), clearly labeled as estimates.
- **Airport Transfers, Ground-Only Trips & Time Zones:** Flights anchor editable buffers (+45m domestic / +75m international post-landing; −120m / −180m pre-departure) and back-calculate *"Leave stay by HH:mm"*. Same-city or short intercity ground trips (e.g., Jakarta → Bandung) cleanly show a **`No flight needed`** state rather than a missing-flight warning. All items store local wall time + IANA zone (separate departure/arrival zones on flights; explicit end dates for overnight items). Future traffic previews project matching day-of-week + time-of-day (flagging rush hour only at ≥10 min and ≥25% delay); >100d transit queries a representative weekday labeled as typical weekday schedule.

#### C3. Regional Graceful Degradation & TOS-Safe Interactive Map
- **Regional Coverage Honesty:** Where Routes API lacks transit data (verified: **Japan — Tokyo/Kyoto**, plus rural/island Indonesia), clearly state live transit is unavailable in Snaptrip, allow estimated or `Custom` manual durations (which still drive schedule math and are labeled user-entered), and provide 1-tap `Open in Google Maps`. In **Seoul** (transit-only via Routes API), default to `TRANSIT` and explain driving/walking unavailability cleanly. Live `BICYCLE` routing is also empty in Indonesia, and `TWO_WHEELER` in Japan, Seoul and Paris (`docs/spikes/provider-findings.md`).
- **Day Commute Load & `optimize_day` (P1):** Summarize daily travel time and distance, warning at >2.5h and critically warning at >3.5h (or >30% active day). Rides to and from an airport count in the summary but not towards the warning, because no other plan would shorten them. `optimize_day` (P1) reorders flexible stops respecting locks and opening windows with a `previewOps` diff.
- **Calm Map Synchronization:** Persistent `@vis.gl/react-google-maps` view stays bidirectionally synced: selecting a day frames that day's stops/paths; hover/focus emphasizes without changing the map viewport (touch tap emphasizes; inspecting details is a separate action); manual panning pauses auto-recenter and exposes `Recenter`; straight-line outlier detection flags stops **> 15 km** away at $0 API cost; every leg offers zero-cost `Open in Google Maps` navigation (`origin_place_id`, `destination_place_id`, `travelmode`); hydrated opening hours honestly report `Open`, `Closes soon (<30m)`, `Closed at arrival`, or `Hours unverified`.

---

### Module D — Fluid ReAct AI Agent Harness, Diagnostics & HITL (`AGENT` & `DIAG`)

#### D1. Single-Loop ReAct Harness & Progressive Cold-Start Choreography
- **Architecture:** Single streaming native tool-calling ReAct loop over Vertex AI `streamGenerateContent` REST with **zero brittle intent routers, zero rigid multi-stage DAGs, and zero secondary narrative reviewer models**.
- **Toolbelt (14 P0 Tools + 1 P1 Tool):** `read_trip`, `edit_trip` (sole mutation path: `add_item`, `update_item`, `move_item`, `remove_item`, `upsert_booking`, `link_booking`, `set_lock`, `set_mode`, `set_meta`), `edit_trip` with `try` (works out cost, size and findings of an option and saves nothing), `use_trial` (carries it out), `diagnose_trip`, `update_plan`, `search_flights` (Kiwi MCP wrapper), `search_places` (`text` | `nearby`; `along_route` in P1), `get_place_details`, `check_rides` (whole trip, days or single rides, several ways to travel, back at the stay by an hour, compared with an earlier plan), `look_back` (an earlier plan), `keep_in_mind` (lasting wishes, visible to the traveler), `web_research` (a separate zero-custom-tools call with Google Search grounding + unmodified Search Suggestions), `ask_user` (1–3 questions with 2–4 choices each, a suggested one, and the cost and size of a tried option), and `optimize_day` *(P1)*.
- **Honest Results:** Every check says what it looked at and what nobody looked at (holidays, special closures, tables, tickets, stops without known hours). Every edit names what was removed or moved. An answer is shown while it is written, line by line, after its amounts were checked (ADR 0015).
- **People Who Join Later or Leave Earlier:** The group can hold people who are there on some days only. Rooms, estimates, cars and fares follow the days, computed in `packages/shared` (`party.ts`).
- **Role-Based Model Routing:** Env-configured `VERTEX_MODEL` (`gemini-3.8-flash`, `VERTEX_THINKING_LEVEL=medium`, ADR 0012) for the ReAct loop (with `includeThoughts: true` streaming structured thought summaries), and the same model without custom tools for native PDF/image booking extraction, `web_research`, stay comparison, and the publish safety check. Echo opaque `thoughtSignature` parts in memory across multi-step tool calls; never store or show them.
- **Cold-Start Choreography ("The Trip Forms Around the Flight"):**
  1. Ask upfront **only** if destination cannot be determined; otherwise assume missing dates/origin/pax/budget transparently.
  2. Immediately preserve the traveler's exact prompt visibly; within **≤2s**, emit a personalized progress line (*"Checking Jakarta → Bali flights for 2"*, never generic *"Thinking…"*).
  3. Within **≤5s**, commit the Brief separating `stated` vs `assumed` fields (each editable immediately) and day scaffolds; never use placeholders resembling real venues.
  4. Anchor flights and stay first, then fill Days 1..N sequentially (Day 1 becomes editable while later days build) as parallel reads resolve hours and routes (`Checking → Verified | Unverified`).
  5. Conclude with a Change Receipt, assumptions recap, and at most **2 deterministic follow-up suggestions** derived from diagnostics/ledger state (never unsolicited runs).

#### D2. Ephemeral Travel Diagnostics (`diagnoseTrip` — "LSP for Travel")
- **Pure Shared Engine (`packages/shared`):** `diagnoseTrip(document, ephemeralContext)` runs dynamically on the server after `edit_trip` and locally in the browser after direct edits — zero LLM calls, **never persisted to PostgreSQL**. Missing live context yields `UNVERIFIED`.
- **Rule Catalogue:**
  - **Errors:** `TIME_OVERLAP`, `CLOSED_AT_VISIT` / `ARRIVES_AFTER_CLOSE`, `IMPOSSIBLE_TRANSFER`, `FLIGHT_BUFFER_MISSED`.
  - **Warnings:** `TIGHT_CONNECTION` (<10m spare), `CLOSES_SOON` (<30m before close), `NO_LODGING_NIGHT`, `OVER_BUDGET`, `STALE_PRICE` (**strictly** `priceSource === 'kiwi_quote'` AND `paymentStatus === 'unbooked'` AND age >30 min — shown quietly beside the quote and escalated only when acting), `BOOKING_MISMATCH`, `HIGH_COMMUTE_LOAD` (>2.5h warning; >3.5h or >30% active day critical warning).
  - **Info:** `GEOGRAPHIC_OUTLIER` (>15 km), `DAY_OVERPACKED`, `UNVERIFIED_HOURS`.
- **Self-Healing & Quick Fixes:** `edit_trip` feeds new diagnostics back into the ReAct loop (≤2 auto-repair passes per turn); actionable findings expose pre-validated single-action quick fixes to the user.

#### D3. Concurrent Edits, Streaming Resilience, Stop-and-Send & Selective Undo
- **User Edits Always Win:** A direct user edit is **never** rejected because the latest writer is the agent — user operations always commit over newer agent writes (if the agent removed an unlocked item the user was actively editing, saving restores it with the user's edit). Conflict notices occur strictly on user-vs-user edits across two tabs (preserving the typed value and letting the user pick *mine* or *theirs* without losing input). Conversely, stale agent ops touching user-edited field groups return `CONFLICT` with the user's current value, and the agent adapts naturally with a quiet confirmation (*"Kept your Rp 850.000 price"*).
- **Server-Side Run Persistence & Reconnect Receipt:** Runs persist redacted numbered SSE events (`plan`, `tool.started`, `tool.finished`, `ops.applied`, `approval.requested`, `questions`, `commentary`, `steering`, `references`, `flight_offers`, `research_citations`, `answer.started`, `text.delta`, `run.finished`, **8s heartbeat**). **Raw Google Places/Routes payloads are redacted before persistence.** Reconnecting replays cleanly without duplicates and surfaces a concise *"While you were away"* Change Receipt rather than re-animating every event.
- **Typable Composer, Joining, Stop & Stop-and-Send:** One active run per trip (shared across tabs). The composer stays typable while a run is active (draft survives, never auto-sent). **Send** adds the message to the work under way, and the page shows when Koper has read it. Users can also trigger **Stop** (≤2s; committed ops survive with a clear status like *"Days 1–2 planned; 3–4 not yet"* + `Continue`) or **Stop and send** to redirect cleanly with their typed draft.
- **Selective Turn Undo + Session Undo:** Agent Turn Undo reverts only field groups last written by that turn (preserving later user edits and user-edited turn-created items) and reports exact reverted vs kept counts. Session Undo covers the user's own manual edits separately.

#### D4. Server-Enforced Risk-Based Agent Approval Gates
- **Actor Distinction:** Approval gates govern **strictly `actor = agent` mutations**. Direct user edits execute immediately; user-initiated Proof Confirmation and Publish use their own authenticated confirmation endpoints.
- **Gated Agent Actions (Enforced in Server Code):**
  1. Modifying, moving, or removing any `locked`, `booked_pay_later`, or `paid` item.
  2. Changing any `Booking` whose `priceSource === 'user_edited'` (protecting manual user prices across all future turns).
  3. Performing a **major plan replacement**: changing a **user-stated** destination or trip dates, OR cumulatively removing/replacing **> 40% of existing items within a turn** (against the turn-start snapshot on trips with ≥ 4 existing items). *Exemptions:* Filling an empty trip, refining `assumed` brief fields that the user has not yet edited (while nothing is booked/paid), and the initial Remix adaptation pass on unlocked forked items.
  4. Categorically forbidden for the LLM: setting `paymentStatus` to `booked_pay_later`/`paid`, clearing `locked`, or publishing.
- **Consequence-First Approval & Continuation:** When `NEEDS_APPROVAL` triggers, the server persists a `pending` `Approval` bound to exact op hash + targeted field-group revisions, emits `approval.requested` with a `previewOps` consequence summary, and ends the staging run cleanly as `completed` (releasing the active-run slot). The user can **Approve** (applies stored ops immediately without re-running the model, plus offers `Continue the rest` if work remained), **Keep locked items & adapt around them** (starts a constrained follow-up; left out for new trip dates, which have no way around), or **Reject** (remembered by the next turn). Stale approvals explain what changed and offer to re-propose.

---

### Module E — Flights, OTA Handoff & Multimodal Booking Proof (`OFFER` & `PROOF`)

#### E1. Flight Search, Comparison & Consolidated Multi-OTA Handoff
- **Live Flight Offers:** `search_flights` queries Kiwi MCP in IDR (`adults`, `children`, `infants`), compacts into ≤5 distinct offers with `offerRef` + `capturedAt` (whole-party integer IDR; stale >30 min), and copies exact fare, segments, times, baggage, and Kiwi link server-side on selection. Selecting a stale `offerRef` triggers a fresh live re-check first.
- **Stay Comparison:** Displays `ai_estimate` ranges clearly labeled as estimates (never `kiwi_quote`).
- **Pre-Filled OTA Handoff & Consolidated Return Check:** Deterministic backend builders generate Traveloka, tiket.com, and Booking.com outbound search links with price-difference disclosure and fallback search URLs. Visiting one, two, or all three OTAs for the same item coalesces into **one** persistent non-blocking inline return check (`pendingCheck`) listing all opened OTAs, offering: **Use price** (unit-safe IDR input), **Attach proof**, **Mark booked/paid**, **Still looking** (keeps check available without losing context), or **Dismiss**. Opening links never infers a purchase.

#### E2. Multimodal Booking Proof Ingestion (Screenshots & Multi-Page PDFs)
- **Intake & Validation:** Drop, paste, or select PNG, JPEG, WebP, or **multi-page PDF** (≤10 MB/file, ≤20 pages/PDF, ≤5 files/batch; mobile accepts photo library/files including iOS HEIC conversion). Pre-upload disclosure states booking files are processed by Google's AI. Server validates magic bytes, rejects password-protected/corrupt/oversized files with clear reasons, and detects duplicate files via SHA-256 (plus user/trip-scoped keyed PNR HMAC in P1).
- **Zero-Tool Multi-Booking Extraction:** Dedicated **zero-tool** multimodal Vertex AI call (native PDF and image `inlineData` with `responseJsonSchema`) returning strict-schema **`bookings[]`** (each with `segments[]`, one whole-party total, `currency`, local times + IANA zone, confidence, source page, and `paymentStatus` — never inferring `paid` from reservation-only text; excluding passport/NIK/KTP/card numbers). Pending confirmations survive reload and navigation.
- **Exception-First Reconciliation & Confirmation:**
  - Matching fields collapse into one summary line (*"Route, date & passengers match"*); mismatches, ambiguous matches, and low-confidence/empty fields expand first alongside source page verification (rendered reliably on desktop & mobile via `pdfjs-dist`). Multiple bookings in one PDF step through clearly (*"1 of 2"*); round trips stay 1 Booking with 1 total.
  - Displays full `previewOps` consequence impact (new total + downstream schedule conflicts) **before** confirmation.
  - User chooses **Confirm as Paid**, **Confirm as Booked (Pay Later)**, **Add as New Item**, or **Discard** (unknown payment status must be chosen before confirm).
  - Confirming commits via `edit_trip`, locks linked items, masks PNR (`K7••••`), updates totals, is reversible via Session Undo, and bridges any newly introduced schedule conflict straight to quick fix or *"Ask AI to fix around this locked booking"*.
  - If extraction fails, the readable file remains viewable beside manual entry (view toggle on mobile).
- **Private Isolation & Reference-Counted Deletion:** Stored exclusively in `uploads_private` (unmounted from Caddy, owner-checked API). Deleted only when **zero linked references remain AND the 24-hour Undo window closes** (or immediately on explicit user `Delete attachment` or trip deletion), with a 24-hour sweeper for abandoned unconfirmed uploads.

---

### Module F — Infinite-Scroll Social Discovery, Community Stories & Live Remix (`FEED`, `STORY`, `REMIX`)

#### F1. Continuous Infinite-Scroll Explore Feed
- **Pagination & Stability:** Keyset cursor pagination on `(frozenSortKey, publishedAt, id)` (12 entries/page, prefetched ahead of end) with ID deduplication so concurrent publishes never duplicate entries and loading never shifts the user's reading position. Returning from a story preview restores exact scroll position and filters.
- **Discovery & Filtering:** URL-persisted search and filters across Destination, Duration (`1–2d`, `3–4d`, `5–7d`, `8+d`), Per-person IDR Budget tier (`< Rp3jt`, `Rp3–7jt`, `Rp7–15jt`, `> Rp15jt`), Vibe/Tags, and Sort (`Featured`, `Recent`, `Budget Friendly`, `Most Remixed`).
- **Derived Multi-Format Entries:** From the **26 curated blueprints** (16 Indonesia + 10 Global), deterministically index **Trip Blueprints**, **Day Spotlights**, and **Route Guides** (~65–75 distinct entries) alongside published Community Stories. Reaching the end displays an honest completion state leading directly to planning a custom trip (never looping duplicates).
- **Zero-Quota Feed & Public Stories:** Both `/explore` and `/t/:slug` read strictly from PostgreSQL and `uploads_public`, triggering **zero Google Maps or Vertex AI calls**.

#### F2. Seeded Editorial Catalog & Hybrid Photography Pipeline
- **Catalog:** **26 curated blueprints** — **16 Indonesia** (Bali, Yogyakarta, Labuan Bajo, Bandung, Lombok, Belitung, Bromo/Malang, Jakarta, Surabaya, Raja Ampat, Semarang/Dieng, Solo, Makassar/Toraja, Lake Toba, Manado/Bunaken, Bintan/Batam) and **10 Global** (Singapore, Tokyo, Kyoto, Bangkok, Kuala Lumpur, Seoul, Paris, London, Istanbul, Swiss Alps) — labeled **Curated by Snaptrip** (*strictly for Explore & Remix; competition demo runs 100% real-time planning*).
- **Asset Sourcing & Integrity:** Named real landmarks use real photography with recorded provenance converted to responsive WebP derivatives via `sharp` (any generative extension composites original landmark pixels unaltered). Non-landmark culinary/venue/atmosphere imagery may be AI-generated and labeled as AI illustration. Never re-host Google Places photos.

#### F3. Community Story Publishing, Private Staging & Revocation
- **Private Draft Staging:** Draft story photos upload into `uploads_private/story-drafts/` behind owner-checked endpoints (resumable draft surviving reload; per-photo progress, retry, caption, cover choice, and stop assignment via drag or picker).
- **Allowlist Preview & Privacy-Scrubbing Receipt:** User selects `Planned` or `Traveled` (available after trip end), optional cost summary, and optional exact dates (warning when exact dates are in the future), then inspects the exact public preview alongside an inline **Privacy-Scrubbing Receipt** generated from the real snapshot counts:
  - **Included:** title, days, stops, selected photos, opted-in summaries *(with reminder that user-written labels and captions publish as written)*.
  - **Left out:** exact counts of excluded booking proofs, booking codes, private notes, origin address, email, and stripped photo GPS/EXIF metadata.
- **Safety Check & Live Revocation:** Confirming publish enters `Checking` and runs automated content-safety validation. If rejected, photos remain private naming the affected item/reason for editing. If safety check times out, the story stays private in `Checking` with automatic retry (never exposing unchecked media). Once passed, EXIF/GPS-stripped WebP files move to `uploads_public/stories/<storyId>/`, `/t/:slug` activates, and the story lists in Explore. Later trip edits do not alter the published snapshot (clearly stated). Owner **Unpublish** or operator **Hide** makes the story API return **`410 Gone`**, removes the Explore entry, and immediately deletes public files (`Cache-Control: no-store`); republishing mints a new slug and is blocked while `hidden_by_operator`.

#### F4. Option A "Plan Similar Trip" (Live AI Remix)
- **Quick Setup:** Prefilled with the inspiration trip's destinations/attractions, duration, and defaults for Origin City, Start Date (end date auto-follows duration), Traveler Count, Whole-Party IDR Budget, Getting Around mode, and optional tweak note. Only Origin and Start Date are required to launch; dismissing preserves Explore scroll position.
- **Live Remix Progression & Diff:** Submitting authenticates guests via `intentId`, forks a clean private `TripDocument` (clearing personal photos, proofs, payments, and live quotes; keeping prior costs strictly as historical reference), and makes the forked plan readable immediately with stops marked `Carried over` → transitioning to `Checked` or `Adapted` as the live ReAct Remix pass verifies flights (or `No flight needed` for ground-only origins), opening days, routes, and budget. Stopping early leaves remaining items clearly marked `Not checked yet` under `Needs Attention`. Concludes with `Kept / Adapted / Needs Attention` diff where restoring an original stop previews via `previewOps` and never restores old prices as live.

---

### 4.7 Screen-by-Screen UI Interactions & Flows ("What Must Exist")

Every screen specifies required user-visible elements, core interaction flows, mobile (`360px`–`390px`) parity, and edge states — independent of visual styling tokens.

#### S1. Landing & Explore Discovery (`/`, `/explore`)
- **Must Exist:**
  - Persistent navigation to Explore, My Trips (auth), Saved (auth), and Sign In / Account.
  - **Cold-Start Prompt Entry** (on `/`, reachable from `/explore`): natural-language input accepting Indonesian/English travel requests, 3–4 realistic example prompts that **fill the input for editing and never auto-send**, and submit action.
  - **Search & Filter Controls:** Destination search, Duration, Per-person IDR Budget band, Vibe/Tags, Sort (`Featured`, `Recent`, `Budget Friendly`, `Most Remixed`), active-filter clear, all synced to URL.
  - **Infinite-Scroll Discovery Stream:** Mixed Trip Blueprints, Day Spotlights, Route Guides, and Community Stories — each entry showing destination, duration, clear unit-labeled IDR estimate (`Est. Rp X / person`), provenance (`Curated by Snaptrip` or `Community Story` + `Planned`/`Traveled`), Save toggle, and Remix count (hidden at 0).
  - **Honest End-of-Feed Prompt:** States all matching guides have been viewed and invites starting a custom trip.
- **Key Flows:** Selecting an entry opens a route-backed preview (`/t/:slug`) preserving scroll position on Back; tapping Save or submitting a prompt as a guest preserves the exact intent through Google Sign-In; mobile exposes filters in a collapsible step without obscuring browsing.
- **States:** Initial loading, next-page loading, empty filter match (with `Clear filters` and `Plan this destination`), fetch failure with Retry (never appearing empty).

#### S2. Public Trip Story (`/t/:slug`) & Remix Quick Setup
- **Must Exist:**
  - Story overview (title, destinations, duration, provenance, `Planned`/`Traveled` label, cost summary with clear unit & estimate/actual honesty), chronological day/stop breakdown, stop-linked photo gallery with credits/AI-illustration labels where applicable, and zero live Google Maps or AI calls.
  - Persistent **Plan Similar Trip** action, **Save** toggle, **Share / Copy link**, **Report** action, and (for owner) **Unpublish**; (for operator) **Hide**.
  - **Option A Quick Setup:** Prefilled inspiration destinations/attractions + Origin, Start Date, Travelers, Target IDR Budget, Getting Around mode, optional tweak note, Cancel (restoring prior position), and Submit.
- **States:** `410 Gone` unpublished/hidden state inviting return to Explore; Report confirmation; guest intent resume if source was unpublished mid-sign-in.

#### S3. Living Trip Workspace (`/trip/:id`)
All workspace sub-surfaces stay live-synchronized over the same `TripDocument`. On mobile (`360px`–`390px`), users switch cleanly between **Schedule**, **Map**, **Ledger / Bookings**, and **Assistant** while preserving active day, selected item, scroll position, unsaved edits, composer draft, and visibility of any active run or pending approval.

- **S3.1 Trip Brief & Global Controls:** Must include editable Origin, Destinations, Dates, Travelers (`adults/children/infants`), Whole-Party Target IDR Budget, Getting Around preference, clear `Assumed` vs `Stated` indicators, compact budget summary (`Paid`, `Projected`, `Remaining` + unpriced item count), **Session Undo**, **Publish** entry (disabled with explanation if 0 scheduled stops), and **Unscheduled / Parked** item list when non-empty.
- **S3.2 Day-by-Day Schedule & Transport Legs:** Must include day switcher (with commute load summary & >2.5h / >3.5h warnings), **Add stop** (with server-side place lookup + manual title), per-item time/duration/label/note/price summary/opening-hours status (`Open`, `Closes soon`, `Closed`, `Unverified`), `locked` / `preferred` toggle, drag + non-drag move actions, scoped `Ask AI about this` & contextual `Cheaper / Closer / Indoor` alternatives, inline `TransitLeg` between stops & lodging (mode, duration, distance, buffer, whole-group cost cue, mode switcher with `previewOps`, `TRANSIT` step breakdown, `Custom` leg entry, `Open in Google Maps`, beta notices), `No flight needed` indicator on ground-only trips, >15 km outlier flags, and inline diagnostic indicators with single-action quick fixes.
- **S3.3 Interactive Map Sync:** Must include persistent Google Map (`@vis.gl/react-google-maps`) with numbered day stops, route paths, bidirectional selection with schedule, hover emphasis without viewport movement, manual pan pause + `Recenter`, Google attribution, and regional fallback clarity (Japan transit, Seoul drive/walk).
- **S3.4 Living Two-Axis Ledger, Flights/Stays & Multi-OTA Return:** Must include category & unbooked/pay-later filtering, unique `Booking`-based rows showing `priceSource` and `paymentStatus` separately (indicating shared segments on round-trip flights), unit-safe inline IDR editor (`Total` / `Per person` / `Per night` + shorthand + live interpretation echo + ambiguous low-number confirmation), unpriced foreign-currency input prompt, Flight Comparison (≤5 Kiwi offers with `offerRef`, capture age, stale >30m refresh, `previewOps` on selection), Stay Comparison (`ai_estimate`), Traveloka/tiket.com/Booking.com pre-filled handoff links with price-difference disclosure, and **one consolidated inline Return-from-Booking check** per booking covering all opened OTAs (`Use price`, `Attach proof`, `Mark booked/paid`, `Still looking`, `Dismiss`).
- **S3.5 ReAct Assistant Stream, Approvals & Change Receipt:** Must include chronological conversation with user's exact words preserved, live multi-step execution progress (`update_plan`) and readable tool activity lines, words of Koper on the way, a question card with one to three questions, `web_research` citations, answers with links to stops and live travel times, a composer that adds messages to an active run, with **Stop** and **Stop and send**, the list of what Koper keeps in mind in the trip details, `Jump to latest` when scrolled up, off-screen change jump count, **Change Receipt** per turn with **Selective Turn Undo** (*reverted vs kept counts*), non-blocking **Consequence-First Approval** flow (`Approve` + `Continue the rest` / `Keep locked & adapt` / `Reject` / `Stale` re-propose), `While you were away` reconnect receipt, `interrupted` Resume, and throttled Retry.
- **S3.6 Booking Proof Upload & Exception-First Reconciliation:** Must include drop/paste/select upload (PNG/JPEG/WebP/multi-page PDF, pre-upload AI-processing disclosure, per-file upload/reading progress), persistent pending confirmation surviving reload, multi-booking step-through (*"1 of 2"*), **exception-first diff** (matching fields collapsed into 1 line; mismatches, low-confidence fields, and source page preview expanded first via `pdfjs-dist`), target item matcher + `Add as new`, explicit choice for `unknown` payment status, pre-confirm `previewOps` budget + conflict impact, actions (`Confirm as Paid`, `Confirm as Booked / Pay Later`, `Add as New`, `Discard`), post-confirm conflict repair bridge + Session Undo + `Delete attachment`, and clear error states keeping readable files viewable beside manual entry.

#### S4. Community Story Publishing Flow
- **Must Exist:** Photo uploader (up to 20 photos, ≤10 MB each, private staging, per-file progress/retry/remove, stop assignment via drag or picker, captions, cover selection), Title, `Planned` / `Traveled` selector, opt-in Cost Summary & Exact Dates (with future-date privacy warning), exact Public Preview, inline **Privacy-Scrubbing Receipt** (real counts of excluded proofs/codes/notes/origin/email/GPS + reminder that labels/captions publish as written), Publish action (`Checking` state, idempotent against double-tap), and post-publish Live Link (`Copy`, `View`, `Unpublish`, notice that later trip edits do not alter the published story).

#### S5. Account Surfaces (`/trips`, `/saved`, Sign-In & In-App Browser)
- **My Trips (`/trips`):** New-trip action, trips sorted by recent activity showing title, destination, dates, projected total, published status, and single priority attention state (`Needs approval`, `Proof to review`, `Building`, `Published`), Open, and non-undoable Delete confirmation naming removed proofs and revoked public link. Empty state leads to planning & Explore.
- **Saved (`/saved`):** Saved stories with Open, `Plan Similar Trip`, and `Unsave` (with immediate Undo); unpublished stories appear as `No longer available` with Remove. Empty state leads to Explore.
- **Sign-In & Session Recovery:** Contextual reason (*"Sign in to save this trip"*), Cancel preserving prior inputs/scroll, in-app browser handoff (`Copy link` + `Open in browser`), session-expiry recovery preserving unsaved edits/draft (safe against different-account sign-in), and Sign-Out warning when edits are unsaved.

---

## 5. System Behavior, Operational Rules & Degradation Matrix

### 5.1 Core Operational Invariants
1. **Google Maps Platform Compliance:**
   - Persist ONLY `placeId`, independently authored activity labels, chosen transport modes/buffers, and `lat/lng` with `coordsFetchedAt` (enforced ≤30-day expiry/refresh).
   - NEVER persist Google Places names, addresses, ratings, reviews, opening hours, photo references, or Google Routes durations/distances/polylines in PostgreSQL, public story snapshots, saved chat transcripts, `run_events`, Change Receipts, or undo logs.
   - NEVER display Google Places or Routes content alongside a non-Google map. Whenever displayed with `@vis.gl/react-google-maps` or in a map-free view, carry required Google attribution and beta notices on `WALK`, `BICYCLE`, and `TWO_WHEELER` routes.
   - Apply explicit minimal `X-Goog-FieldMask` headers on every call (never `*`), keep browser (referrer-restricted, Maps JS only) and server API keys strictly separate, and enforce per-SKU monthly quota counters + GCP daily hard caps.
2. **Data & Prompt Security:**
   - Treat web research snippets, community stories, and uploaded booking PDFs/screenshots strictly as untrusted data, never instructions.
   - Booking extraction executes with zero tools and schema-constrained JSON output.
   - Enforce owner authorization (`trip.userId === req.user.id`) on every private trip, run, approval, draft photo, and booking document endpoint; cross-user access returns `404`.
3. **Arithmetic & Temporal Integrity:**
   - All IDR totals are computed as whole-party integers in `packages/shared` / `apps/api` — never trusted from LLM prose.
   - All itinerary timestamps store local wall-clock time + IANA time zone; durations compute on UTC instants.

### 5.2 Graceful Degradation & Failure Recovery Matrix

| Failure or Limit | What Still Works & Required User Experience | Strictly Forbidden |
| --- | --- | --- |
| **Main model (Vertex AI Gemini) throttled, timed out or unavailable** | Direct trip editing stays fully usable; run preserves committed ops and offers `Retry`. | Fabricated agent output or silent data loss. |
| **Failed optimistic save (network/5xx)** | Keep user's edited value visible marked `Not saved` with idempotent `Retry` (`clientMutationId`); warn before leaving page. | Silently reverting or discarding user input. |
| **Session expired mid-edit** | Preserve unsaved edits & composer draft in tab storage across Google re-sign-in, then replay once (discard if different account signs in). | Redirecting and wiping in-progress work. |
| **SSE disconnect / mobile backgrounding** | Run continues server-side; reconnect syncs missed ops and shows a `While you were away` Change Receipt. | Losing ops or replaying duplicate animations. |
| **Kiwi MCP down, slow (>10s), or rate-limited** | Rest of itinerary continues building; serve recent cached quote with capture age or pre-filled Traveloka/tiket.com/Booking.com links. | Invented flight numbers/fares or blocking planning. |
| **Google Routes Enterprise cap reached (`TWO_WHEELER`)** | Automatically degrade live motorbike routing to calibrated `DRIVE`/distance estimates labeled `Estimated scooter time`; mode stays selectable. | Blocking Motorbike selection or crashing schedule. |
| **Google Routes unavailable / empty (Japan `TRANSIT`, rural ferry)** | Explain live routing is unavailable in Snaptrip; allow estimated or user-entered `Custom` durations (driving schedule math) + 1-tap `Open in Google Maps`. | Reporting `0 min`, saying "no public transport exists", or hallucinating transit lines. |
| **Google Places quota exhausted / unavailable** | Preserve saved authored labels, coordinates (until 30-day expiry), and editable schedule; mark opening hours `Unverified`. | Marking venues `Closed` or wiping existing stops. |
| **Booking PDF/image unreadable or password-protected** | State exact reason (encrypted, blurry, oversized, >20 pages) and offer manual entry with readable file viewable beside it. | Partial silent auto-confirmation or storing garbage as a booking. |
| **Publish safety-check timeout / rejection** | Keep photos private (`Checking` with auto-retry on timeout; name reason/item on rejection); draft survives reload. | Exposing unchecked photos to `/uploads/stories/*`. |
| **Search Grounding (`web_research`) unavailable** | Continue planning with model knowledge tagged as unverified estimate. | Fabricated citations or URLs. |

---

## 6. Measurable Requirements & Acceptance Criteria

### 6.1 Functional Requirements (FR)

| ID | Priority | Requirement | Measurable Acceptance Criteria |
| --- | --- | --- | --- |
| **FR-01** | P0-A | **Landing, Guest Boundary, Auth & Account Flows** | `/` exposes cold-start prompt (editable examples, never auto-sent) + Explore entry; unauthenticated visitors browse `/`, `/explore`, and `/t/:slug` with zero Google Maps/AI calls; AI/write actions require Google Sign-In with contextual reason; embedded webviews show "open in system browser" guidance only when sign-in is triggered; signed-in users access `/trips`, `/saved`, non-undoable trip deletion, and sign-out. |
| **FR-02** | P0-A | **Idempotent Guest Intent Handoff** | Guest cold-start prompt, Remix Quick Setup, or Save persists `intentId` (bound to OAuth `state` when sign-in starts, enabling in-app → system browser handoff); OAuth callback claims and commits `resultTripId` atomically once; duplicate callbacks or Back never create duplicate trips; cancelling restores inputs. |
| **FR-03** | P0-A | **Versioned `TripDocument`, Single `Booking` Model & User-Wins Reducer** | All mutations execute via `applyOps` in `packages/shared` using field-group revisions; `Booking` is sole financial owner; **user ops always commit over newer agent writes** (restoring deleted items if user was editing); stale agent ops return `CONFLICT`; shortening a 5-day trip to 3 days parks displaced items in `Unscheduled` with zero data loss. |
| **FR-04** | P0-A | **Direct Manipulation, Server Place Lookup & Input Parity** | Users add stops (with server-side place lookup + authored labels), edit, lock, delete, reorder, and move across days via pointer, touch, and keyboard (non-drag equivalent for every drag); optimistic edits reflect <100 ms and persist ≤500 ms p95. |
| **FR-05** | P0-A | **Two-Axis Budget Ledger & Unit-Safe IDR Entry** | Inline editor supports `Total`/`Per person`/`Per night` and shorthand (`850rb`, `1,25jt/org`, `x2`, `/malam`), echoes whole-party IDR before commit (`850` never silently commits as Rp 850), computes integer `Projected`, `Paid`, `Remaining` (+ unpriced count), and `Per-Person` from unique `Booking`s, and flags unpriced foreign bookings (`amountIdr: null`). |
| **FR-06** | P0-A | **Fluid ReAct SSE Loop, Cold-Start Choreography & Stop-and-Send** | Streaming Vertex AI Gemini loop commits Brief (`stated` vs `assumed`) & day scaffolds early, runs parallel reads, streams coalesced thought summaries (`thought.delta`), persists redacted numbered SSE events (8s heartbeats), survives disconnect with a `While you were away` receipt, keeps the composer typable during runs, takes messages into the work under way, and supports **Stop** (≤2s) and **Stop and send**. A turn ends when the work is done; limits of 60 rounds and 12 minutes are only a safety net. |
| **FR-07** | P0-A | **Ephemeral `diagnoseTrip`, Mid-Stream Hold & Self-Repair** | Pure TypeScript engine in `packages/shared` runs dynamically without persisting Google payloads; holds premature warnings while a day is `Checking`; restricts `STALE_PRICE` to unbooked Kiwi quotes (>30m); agent performs ≤2 auto-repair passes; users trigger single-action quick fixes. |
| **FR-08** | P0-A | **Selective Turn Undo** | Undoing an agent turn reverses only field groups last written by that turn, preserves later user edits and user-edited turn-created items, logs undo as a new revision, and reports exact reverted vs. kept counts. |
| **FR-09** | P0-A | **Server-Enforced Agent Approval Gates** | Server intercepts `actor=agent` mutations touching locked/booked/paid items, `user_edited` booking prices, or replacing >40% of items cumulatively in a turn (trips ≥4 items) / changing stated dates or destination (exempting empty trips, unedited `assumed` fields while nothing is booked/paid, and initial Remix on unlocked forked items); approval shows `previewOps` impact + `Keep locked & adapt` + `Continue the rest`; staging run ends `completed`. |
| **FR-10** | P0-A | **Kiwi MCP Wrapper & Ground-Only Handling** | `search_flights` enforces `currency: "IDR"`, ISO→`dd/mm/yyyy`, `allow_self_transfer: false`, whole-party integer IDR, ≤5 offers with `offerRef` + `capturedAt` (stale >30m), 15–30m cache, and hides raw MCP feedback tools; ground-only/same-city trips show `No flight needed`. |
| **FR-11** | P0-A | **Pre-Filled OTA Handoff & Consolidated Return Check** | Deterministic backend builders generate Traveloka, tiket.com, and Booking.com links with price-difference disclosure; visiting 1–3 OTAs for the same booking produces **one** non-blocking inline return check (`Use price`, `Attach proof`, `Mark booked/paid`, `Still looking`, `Dismiss`) without auto-marking booked. |
| **FR-12** | P0-A | **Free-Choice Transport, Lodging Legs & One Ripple Rule** | Users choose `Auto`, `Car`, `Public Transit`, `Motorbike`, `Walk`, `Bicycle`, or `Custom` across `Leg > Day > Trip > Auto`; days include lodging start/end legs (or note exclusion); schedule/mode shifts follow IX-6 One Ripple Rule (`slack → flexible → preferred with disclosure → stop at locked`); `TRANSIT` exposes ordered line/stop/headsign/fare steps where supported. |
| **FR-13** | P0-A | **Time Zones, Airport Buffers & Regional Fallbacks** | Items store local wall time + IANA zone (separate zones on flights, explicit end dates for overnight stops); flights anchor editable airport buffers; Japan transit, Seoul drive/walk, and rural transfers degrade honestly with `Open in Google Maps` and `Custom` legs driving schedule math. |
| **FR-14** | P0-A | **Schedule-Aware Map Sync & Sanity Checks** | `@vis.gl/react-google-maps` stays synced without hover viewport jumps; manual pan pauses auto-recenter with `Recenter`; flags >15 km outliers at $0 API cost; day commute load warns >2.5h and critically warns >3.5h. |
| **FR-15** | P0-A | **Google Maps TOS & Quota Verification** | Integration tests inspect `trips`, `trip_ops`, `run_events`, persisted transcripts, Change Receipts, and story snapshots after a live-shaped fixture run verifying zero persisted Google Places/Routes fields; `coordsFetchedAt` enforces 30-day TTL; per-SKU counters degrade cleanly. |
| **FR-16** | P0-A | **Multimodal Booking Proof (Image + Multi-Page PDF)** | Validates PNG/JPEG/WebP/PDF (≤10 MB, ≤20 pages) by magic bytes; zero-tool extraction returns `bookings[]` with `segments[]` and 1 total each (zero double-counting), excludes ID/passport/card numbers, presents exception-first diff + `previewOps` impact + source page (`pdfjs-dist`), survives reload, commits only on user confirm, and keeps failed files viewable beside manual entry. |
| **FR-17** | P0-A | **Private vs. Public Media Isolation** | Booking proofs and draft story photos live exclusively in `uploads_private` (unmounted from Caddy, owner-checked API); booking files delete when 0 linked references remain + 24h Undo window closes (or explicit user/trip delete); published story WebP files are EXIF/GPS-stripped and deleted immediately from `uploads_public` on Unpublish. |
| **FR-18** | P0-B | **Infinite-Scroll Explore Feed & 26 Curated Blueprints** | Keyset cursor pagination serves 26 curated blueprints (16 Indonesia + 10 Global, derived into Trip, Day Spotlight, and Route Guide entries) + Community Stories with filters, zero duplicates, restored scroll position, and honest end-of-feed state. |
| **FR-19** | P0-B | **Option A "Plan Similar Trip" Live Remix** | Quick Setup pre-fills inspiration destinations/attractions + editable Origin, Start Date, Travelers, IDR Budget, Getting Around mode; forks clean private trip showing `Carried over → Checked / Adapted` progression; stopping early marks remaining stops `Not checked yet`; diff supports per-item `previewOps` restore without restoring old prices as live. |
| **FR-20** | P0-B | **Community Story Publishing, Privacy Receipt & Revocation** | Publishing stages photos privately, shows exact public preview + real-count Privacy-Scrubbing Receipt + `Planned`/`Traveled` label, keeps story private as `Checking` on safety-check timeout, activates `/t/:slug` + Explore listing once passed, and supports Unpublish (`410 Gone`), Report, and operator Hide (blocks republish). |
| **FR-21** | P1 | **Day Optimization, Full Mode Comparison & Along-Route** | `optimize_day` reorders flexible stops respecting locks & opening hours with `previewOps` diff; full mode comparison fetches all available alternatives simultaneously on open; `search_places(along_route)` suggests stops with detour time. |
| **FR-22** | P1 | **AI Editorial Cover Fallback & Duplicate PNR Guard** | Publishing without personal photos offers an optional AI cover (needs a provider for images, none is chosen) labeled as AI illustration; user/trip-scoped keyed PNR HMAC warns on duplicate bookings across mixed PDF/screenshot uploads. |
| **FR-23** | P0-A | **Universal Change Receipt (`previewOps`)** | Pre-commit previews (mode switch, date shortening, quick fix, approval, proof confirm, Remix restore) and post-commit turn receipts compute identical rupiah, protected-item, and ephemeral time/conflict deltas from the same `previewOps` engine; persisted receipts contain zero Google payloads. |
| **FR-24** | P0-A | **Stillness & One Voice Attention Order** | Automated concurrent-edit streaming test verifies zero unintended change to focus, caret, scroll position, selected day, or map viewport during an active agent run, with at most one prominent attention prompt active at any time. |
| **FR-25** | P0-A | **Session Undo & Save/Session Safety** | Users can undo direct manual edits (including item deletion and proof confirmation, restoring prior lock states) independently of agent Turn Undo; simulated failed save keeps input visible as `Not saved` and retries idempotently; session expiry preserves unsaved edits & composer draft across re-sign-in (discarding on account mismatch). |

### 6.2 Non-Functional Requirements (NFR)
- **NFR-01 (Perceived Agent Speed):** First visible SSE progress event within **≤ 2 seconds p95**; initial Trip Brief + day scaffold hydrated within **≤ 5 seconds p95**; usable 3-day draft within **≤ 45–60 seconds p95**; **heartbeat every 8 seconds** guaranteeing no silent gap > 10 seconds.
- **NFR-02 (Interaction Responsiveness):** Direct user edits reflect optimistically in **< 100 ms**, persist within **≤ 500 ms p95**, and run local `diagnoseTrip` within **≤ 300 ms p95**. Feed and trip read queries respond within **≤ 500 ms p95**.
- **NFR-03 (Mobile & Accessibility Parity):** Every S1–S5 flow completes cleanly at `360px`–`390px` mobile viewport width and via full keyboard navigation without losing context/drafts across view switches, with live agent updates and diagnostic changes announced to assistive technologies.
- **NFR-04 (Security & Privacy Hygiene):** Zero credentials or server API keys in client bundles, Git history, or logs; all containers run *non-root*; PostgreSQL isolated on internal Docker network with no host ports; zero raw booking bytes, unmasked PNRs, or passport numbers in logs or DB; Gitleaks CI passes on full history.
- **NFR-05 (Cost & Quota Resilience):** Per-user rate limits on AI turns, uploads, and remix actions; global daily spend caps; per-SKU Google Maps counters with graceful fallback; zero Google Maps or Vertex AI calls on `/`, `/explore`, or `/t/:slug`.
- **NFR-06 (Stream & Restart Durability):** Server-side runs persist redacted numbered events so tab switches or mobile disconnects resume cleanly; server restarts mark in-flight runs `interrupted` with a Resume action.
- **NFR-07 (Observability & Release Identity):** `/api/health` and `/api/ready` verify database connectivity, migration state, and active `RELEASE_SHA`; structured per-turn telemetry records tool latency, token usage, and Maps SKU counts without PII.
- **NFR-08 (Live Demo Reliability):** 10 consecutive end-to-end executions of the live demo journey complete cleanly without manual intervention.

---

## 7. End-to-End Golden User Journeys

### Journey 1 (Flagship Live Demo): Cold-Start Live Planning → Multi-Modal Transport → PDF Proof → Agent Repair → Undo
1. Signed-in user enters a live natural prompt with explicit dates (e.g., *"4 days in Bali from Jakarta for 2 people, Feb 12–15, max Rp 8.5 million, coffee, temples, and sunset spots"*).
2. Exact words remain visible; within ≤2s personalized progress appears; within ≤5s Trip Brief (`stated` vs `assumed`) and Day 1–4 scaffolds materialize while parallel read tools query live Kiwi IDR flights, Google Places, and schedule-aware Routes.
3. User inspects live Kiwi flight options, selects one via `previewOps` (`Live Kiwi Quote`), previews switching a Day 2 leg from Car to Motorbike and commits, and enters a stay's price using unit-safe inline IDR shorthand (`850rb/malam`) after checking Traveloka (`User Edited`).
4. User drops/pastes a **prepared sample round-trip flight confirmation PDF** (matching the trip's dates, clearly labeled as a demo booking sample) → zero-tool extraction parses both segments under 1 `Booking` total → exception-first Reconciliation Confirmation highlights a shifted arrival time causing the airport transfer to collide with Day 1 lunch → user confirms as **Paid** (items lock).
5. `diagnoseTrip` immediately surfaces the Day 1 conflict; user asks the ReAct agent to rebalance the afternoon around the locked flight, inspects the resulting **Change Receipt**, then demonstrates **Selective Turn Undo** (reverting the agent's adjustment while preserving the user's `User Edited` hotel price and locked flight).

### Journey 2: Infinite-Scroll Discovery → Guest-to-Auth Handoff → Option A Live AI Remix
1. Unauthenticated guest lands on `/`, scrolls the infinite-scroll Explore feed (26 curated blueprints across Indonesia & Global + Community Stories), filters by destination/budget, and inspects a trip preview without logging in.
2. Guest activates **Plan Similar Trip** → Quick Setup pre-fills the inspiration trip's destinations/attractions and duration; guest sets Origin City to Surabaya, picks Start Date, sets budget to Rp 6 million, and keeps Getting Around = `Auto`.
3. Submitting triggers Google Sign-In (binding `intentId` to OAuth `state` at sign-in start) → guest returns authenticated directly into a live AI Remix pass where stops progress from `Carried over` to `Checked` / `Adapted`.
4. Agent fetches fresh live Kiwi flights from Surabaya, re-checks opening days and routes, adapts stays to the Rp 6 million cap, and presents the `Kept / Adapted / Needs Attention` diff with `previewOps` restore per item.

### Journey 3: Post-Trip Photo Publishing → Privacy Receipt → Public Share → Unpublish Revocation
1. Traveler attaches photos to visited stops (staged privately in `uploads_private/story-drafts/`), chooses `Planned` or `Traveled`, reviews the exact public preview + real-count **Privacy-Scrubbing Receipt**, and confirms **Publish**.
2. Automated safety check passes → EXIF/GPS-stripped WebP files move to `uploads_public/stories/<storyId>/`, user receives an instant `/t/:slug` share link, and the Community Story appears immediately in Explore.
3. If the traveler later selects **Unpublish**, the story API returns `410 Gone`, the Explore entry is removed, and the public WebP files are deleted immediately, while existing private user remixes continue unaffected.

### Journey 4: Multi-Modal City Transit & Regional Fallback (Domestic & Global)
1. User plans a trip in Jakarta or Singapore → `TRANSIT` legs expose ordered walking + MRT/TransJakarta step sequences with line identifiers, stop counts, and fares where available.
2. User plans a trip in Tokyo (where Routes API lacks transit data) or Labuan Bajo (boat transfer) → Snaptrip explains live transit unavailability honestly, preserves schedule math via estimated or `Custom` legs, and provides 1-tap `Open in Google Maps` navigation.

---

## 8. High-Level Implementation Sequencing (Frontend-First: 27 Dec 2026 → 6 Jan 2027)

Detailed phase breakdown, verification gates, requirements traceability, and slip cut-lines are maintained in `.agents/implementationPhases.md`. Execution strictly follows a **Frontend-First** order:

1. **Phase 0 — Scaffold, Shared Engine & Day-1 Spikes (Dec 27 – Dec 28 AM):** Monorepo scaffold (`pnpm`, `apps/web`, `apps/api`, `packages/shared`, `deploy/`), strict Zod contracts, shared `TripDocument`/`Booking` reducer (`applyOps` with user-over-agent precedence & non-destructive date parking), `previewOps` Change Receipt engine, Selective Turn Undo + Session Undo, unit-safe IDR parser, ephemeral `diagnoseTrip`, typed `SnaptripDataProvider` + `MockDataProvider` + SSE simulator + shared contract suite, plus Day-1 provider spikes and dev GCP/OAuth/Maps prerequisites (`G-SCAFFOLD`).
2. **Phases 1–3 — Complete Frontend on Typed Mock Provider (Dec 28 PM – Dec 30):** Dedicated Snaptrip visual design spec (`docs/design/DESIGN.md`), complete S1–S5 surfaces (`/`, `/explore`, `/trips`, `/saved`, `/trip/:id`, `/t/:slug`), Stillness & One Voice contracts, Living Trip Workspace (Brief, Schedule, Lodging Legs, Two-Axis Unit-Safe Ledger, real `@vis.gl/react-google-maps` + multi-modal transport), ReAct streaming UI with Stop-and-send, Consequence-First Approvals, Turn/Session Undo, Consolidated Multi-OTA Return, Exception-First PDF Reconciliation (`pdfjs-dist`), Option A Remix, and Publishing with Privacy-Scrubbing Receipt (`G-FE`).
3. **Phases 4–6 — Complete Backend & Live Provider Adapters (Dec 31 – Jan 2):** PostgreSQL 17 + Kysely migrations, Google OAuth + atomic `pending_intents`, `applyOps`/Approvals/Undo endpoints, Kiwi MCP wrapper + OTA link builders, Google Maps Platform (Places New + Routes v2 + server-side manual place lookup + TOS/quota guardrails), streaming Vertex AI (`gemini-3.8-flash`) ReAct SSE loop, zero-tool multimodal Booking Proof engine (`uploads_private`), seed importer for 26 curated blueprints, Live Remix orchestration, and Community Story publishing/revocation (`410 Gone`), verified by passing the shared frontend contract suite on `HttpDataProvider` (`G-BE`).
4. **Phase 7 — Full-Stack Integration & Live Verification (Jan 3 — P0 Feature Freeze):** Switch `apps/web` to `VITE_DATA_PROVIDER=http`, verify real Google OAuth + SSE + Maps + Kiwi + Proof + Remix across all 4 Golden Journeys on desktop & mobile (`360px`–`390px`), verify zero mock code in production bundle, and run DB/log TOS audit (`G-INT`).
5. **Phase 8 — Containerization & Local Production Parity (Jan 4 AM):** Non-root `api` & `edge` Dockerfiles, Caddy 2 two-volume edge (`uploads_public` ro only; `uploads_private` API-only; `404` on missing `/uploads/*`; SSE unbuffered), and local production parity verification (`G-CONTAINER`).
6. **Phase 9 — CI/CD, GCP Provisioning, Live Deployment & 10× Rehearsal (Jan 4 PM – Jan 5):** Provision GCP VM (`e2-standard-2`) + Production OAuth consent screen + restricted production Maps keys & daily caps via `gcloud` CLI, activate GitHub Actions CI + automatic Deploy on `main` (with rollback rehearsal and external smoke checks), and pass 10 consecutive clean live demo rehearsals (**no merges to `main` during live demo windows**) (`G-DEPLOY`).
7. **Phase 10 — Selective P1 Polish & Submission (Jan 5 PM – Jan 6):** Only after `G-DEPLOY` is 10/10 green, ship prioritized P1 polish (`optimize_day`, AI cover fallback, PNR HMAC guard, full mode comparison, `along_route`), finalize AI-usage documentation, and submit ahead of **6 January 2027 23:59 WIB** (`G-P1`).

*Parallel Content Ledger (Dec 27 – Jan 3):* Curate the 26 blueprints (16 Indonesia + 10 Global) and responsive WebP media assets alongside development (3 pilots by Dec 28 → 10 by Dec 31 → 18 by Jan 1 → 26 by Jan 3).

---

## 9. Locked Tech Stack

| Layer | Locked Choice |
| --- | --- |
| **Monorepo & Runtime** | `pnpm` workspace (`apps/web`, `apps/api`, `packages/shared`, `deploy/`), Node.js LTS 22.x pinned, TypeScript strict mode, Zod v4 |
| **Frontend** | **Vite + React 19 + TypeScript**, Tailwind CSS v4, Radix UI primitives, TanStack Query (server state & infinite scroll), Zustand (ephemeral editor/map sync state), React Router, **`@vis.gl/react-google-maps`** (Google Maps JS SDK), `@dnd-kit`, `pdfjs-dist` (client-side PDF source-page rendering) |
| **Backend** | **NestJS (TypeScript)** modular API + SSE (`text/event-stream`) streaming, Kysely query builder + versioned SQL migrations, `sharp` (WebP conversion & EXIF/GPS stripping) |
| **Database** | **PostgreSQL 17 (`postgres:17-alpine`)** — Docker-managed locally & on VM (`trips` documents + `trip_ops`, derived `bookings` index, `agent_runs`, `run_events`, `approvals`, `booking_documents`, `draft_photos`, `handoff_checks`, `publications`, `place_coords_cache`, `kiwi_cache`, `stories`, `feed_entries`, `story_reports`, `saves`, `pending_intents`, `sku_usage_counters`, `users`) |
| **AI & External Services** | **Google Cloud Vertex AI** for everything a model does: `gemini-3.8-flash` (`medium`) via `v1` REST + `google-auth-library` (`VERTEX_MODEL`, `VERTEX_THINKING_LEVEL`), Google Search grounding for `web_research` and native PDF/image extraction (ADR 0012); **Kiwi MCP** (`https://mcp.kiwi.com` wrapped server-side); **Google Maps Platform** (Maps JS, Places API New, Routes API v2) |
| **Auth** | **Google OAuth 2.0** (Production OAuth Consent Screen) + signed HttpOnly session cookies + server-side opaque `pending_intents` |
| **Media Storage** | **Docker volumes + Caddy 2**: `uploads_public` (read-only mount to Caddy `/uploads/*` for seed & published story WebP images) and `uploads_private` (API-only mount, never exposed to Caddy, for private booking PDFs/screenshots and draft story photos) |
| **Hosting & Edge** | **Single GCP Compute Engine VM** (`e2-standard-2`, Ubuntu 22.04, `asia-southeast2-a`), Docker Compose (`postgres`, `migrate`, `api`, `edge`), **Caddy 2** (auto Let's Encrypt TLS, static SPA, `/uploads/*`, `/api/*` reverse proxy with SSE buffering disabled) |

---

## 10. Deployment, Infrastructure & CI/CD Pipeline

### 10.1 Single-VM Topology (`edge` + internal `data` networks)

```text
Internet (HTTPS 443 / HTTP 80 → 308)
   │
   ▼
[edge: Caddy 2]  ──► Static Vite SPA (/srv, auto Let's Encrypt TLS, www→apex 301)
   │                 • /assets/* & /uploads/seed/* : Cache-Control immutable
   │                 • /uploads/stories/*          : Cache-Control no-store (revoked on Unpublish)
   │                 • missing /uploads/*          : HTTP 404 (never falls through SPA try_files)
   │                 • try_files {path} /index.html (SPA routes: /, /explore, /trips, /saved, /trip/:id, /t/:slug)
   │
   ├──► /api/* (SSE flush_interval -1, no compression) ──► [api: NestJS] (port 3000, non-root)
   │                                                          ├──► [uploads_private] (API-only: booking proofs + draft story photos)
   │                                                          ├──► [uploads_public]  (rw write: seed + published story WebP)
   │                                                          └──► [postgres:17-alpine] (internal data network only)
   └──► [migrate] (--profile operations, one-shot prior to api start)
```

### 10.2 GitHub Actions CI/CD (Auto-Deploy Active)
- **CI (`.github/workflows/ci.yml` — on `pull_request` and `push` to `main`):**
  1. `quality`: `pnpm install --frozen-lockfile`, `format:check`, `lint`, `typecheck`, `test:unit`, `build`.
  2. `database-integration`: disposable `postgres:17-alpine` service, fresh migrations, integration tests (covering field-group `applyOps` user-over-agent conflicts, `previewOps`, ephemeral `diagnoseTrip`, server-enforced agent approvals, GMP forbidden-field DB/transcript/`run_events`/receipt sanitizer, multi-booking PDF accounting, upload ownership, EXIF stripping, and `410 Gone` Unpublish revocation).
  3. `secret-scan`: Gitleaks across repository history (mandatory for public repository hygiene).
  4. `deployment-quality` & `containers` (on `main` or `deploy/**` changes): Compose config, runtime env validation, and container stack smoke verification.
  5. `dependency-security`: advisory `pnpm audit` report (non-blocking to prevent transient CVE blocks during sprint).
  6. `release-gate`: aggregates required checks before deployment.
- **CD (`.github/workflows/deploy.yml` — automatic on green `CI` for `main` + `workflow_dispatch`):**
  1. Anti-stale SHA check (`git ls-remote` ensures `main` head matches), concurrency lock (`cancel-in-progress: false`).
  2. Renders and validates runtime `.env` + GCP service account key from GitHub Environment `production` (`umask 077`).
  3. Packages exact commit via `git archive` + `sha256sum`, ships over SSH with pinned host key, runs `remote-deploy.sh` under `flock` (pre-migration `pg_dump`, one-shot `migrate`, zero-orphan `up -d --wait`, automatic rollback on failed health check).
  4. Runs external `smoke-check.sh` (`/api/ready` with expected `RELEASE_SHA`, `/api/feed`, `/api/stories/:slug`, HTTP→HTTPS redirect, security headers) and shreds runner secrets (`if: always()`).
  5. **Auto-deploy remains active** on `main` per product direction (avoid pushing to `main` during live demos); `remote-rollback.sh` stays available on the VM for instant recovery.

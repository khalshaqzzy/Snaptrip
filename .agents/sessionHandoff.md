# Session Handoff — Snaptrip

**Updated:** 28 December 2026 · **Branch:** `feat/backend-api-ij23fm`, from `main` (pull requests 1 and 2 are merged) ·
**Scope of session:** the backend, Phases 4 to 6. Connecting the web app to it (Phase 7) is out of scope: the web app keeps
running on its mock

## State

| Area | In source | Tests pass | Live check |
| --- | --- | --- | --- |
| Phase 0 | yes | yes | Vertex AI, Kiwi and Maps checked; OTA links not |
| 1.1 Design system, shell, home | yes | unit and type checks | — |
| 1.2 Sign-in, My trips, Saved | yes | unit and type checks | — |
| 1.3 Explore, story, publish, Remix | yes | unit, type and browser tests | — |
| 2 Trip page: schedule, budget, map, rides | yes | unit, type and browser tests | — |
| 3 Koper, flights, stays, booking files | yes | unit, type and browser tests | — |
| New trip page, Koper's route and “Left for you”, motion | yes | unit, contract, type and browser tests | — |
| Contract changes for the backend, shared geography, feed and views | yes | unit and contract tests | — |
| 4.1 Database, API core, health | yes | integration tests on PostgreSQL 17 | — |
| 4.2 Sign-in, sessions, unfinished requests | yes | integration tests with a replaced Google | not run, no OAuth client |
| 4.3 Trips, edits, undo, proposals, lifecycle of runs | yes | integration tests with a scripted agent | — |
| 5.1 Fares and booking sites | yes | integration tests with a replaced Kiwi | not run with this code |
| 5.2 Google places and routes | yes | integration tests with a replaced Google | not run with this code |
| 5.3 Koper on DeepSeek (ADR 0007, 0009) | yes | integration tests with a replaced model | not run, no key |
| 5.4 Booking files and draft photos | yes | integration tests with a replaced reader | not run with this code |
| 6 Explore, copies, publishing, contract suite over HTTP | yes | integration tests with replaced providers | not run with this code |

Nothing is deployed and there is no CI workflow. All screens run on the mock. The API answers every endpoint of the
contract.
They were checked by eye in headless Chromium at 1440, 1024, 768, 390 and 360 px.

## Verification (28 December 2026)

- `pnpm verify`: all 10 checks pass, 579 unit tests.
- `pnpm test:integration`: 155 tests pass on PostgreSQL 17, through the HTTP provider of the web app.
- `pnpm test:e2e` was **not run** in this session: the machine cannot install the browser. The last run, before this branch, had 21
  passed and 1 skipped (journeys 1 to 4, a new trip as a guest, and recovery from failures, at 1440 and 390 px, with axe).

## Where things are written down

- What the API must keep for the web app to work, screen by screen: [Building the backend](#building-the-backend-what-the-web-app-depends-on)
  at the end of this file. Shared functions and the behaviour of the agent: `docs/api-and-agent-notes.md`. Read both before Phases 4 to 7.
- Decisions for the API: `docs/adr/0004` (HTTP boundary), `0005` (runs), `0006` (live Google content), `0008` (structure and
  storage) `0009` (the loop of the agent) and `0010` (public trips) are built.
- What the reviews of the backend changed and what was declined: `docs/backend-reviews.md`.
- The design and its rules: `docs/design/DESIGN.md`. What the reviews changed and what was declined:
  `docs/design/reviews.md`.
- How edits are saved and how Koper's stream works: `docs/adr/0003-edit-queue-and-replayable-runs.md`.

## Needs the account owner

1. **Google OAuth web client.** `gcloud` cannot create one. In Cloud Console for the project in
   `.env`: configure the consent screen (External; `openid`, `email`, `profile`), create a Web client
   with origin `http://localhost:5173` and redirect URI
   `http://localhost:5173/api/auth/google/callback`, then fill in `GOOGLE_OAUTH_CLIENT_ID` and
   `GOOGLE_OAUTH_CLIENT_SECRET`. Needed before 4.2.
2. **OTA links.** Open the URLs in `scripts/spikes/ota.mjs` on desktop and mobile. Needed before 5.1.
3. **Domain.** None is recorded. Needed before 9.1.
4. **Google account.** The Cloud project belongs to the account active in `gcloud`, which differs from
   the repository owner's. Confirm that this account should own and pay for it.

## Read before continuing

- Lasting context, settled decisions and pitfalls: `.agents/MEMORY.md`.
- Provider results: `docs/spikes/provider-findings.md`. Two of them change later work:
  - First chunks of a model can take many seconds, so 5.3 must send a server-written progress event.
  - Kiwi reports failures inside a successful response and failed most calls. 5.1 needs cache, retry
    and fallback from the start, and the live demo cannot rely on a fresh fare.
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

1. Phase 7: connect the web app (`loadDataProvider`, the proxy of the dev server, gaps 3 to 11 below), then the suggested choice and the
   visible retry (7.3 in `implementationPhases.md`), then `pnpm test:e2e` against the API.
   Before that: `pnpm db:migrate && pnpm seed:import`. A development database of an earlier state of this branch has to be made anew.
2. The owner fills in `DEEPSEEK_API_KEY` and runs `scripts/spikes/deepseek.mjs` (ADR 0007). Then the instructions in
   `apps/api/src/agent/prompt.ts` need a round of live runs.
3. Fourteen of the 26 curated trips are still to be written (content ledger in `implementationPhases.md`).

Known limits of the mock, to expect when the real providers replace it: prices, places and travel times are made up,
the agent understands a fixed set of requests, and data lives in one browser tab and is gone when it closes.

## Building the backend: what the web app depends on

Written after reading every screen, the mock and the contract suite. It says what a screen shows, what it calls and what breaks
when the API answers differently. Three documents belong to it and are not repeated here:

| Document | Holds |
| --- | --- |
| `docs/adr/0004-http-boundary-between-web-and-api.md` | Requests, results and errors, uploads, repeated requests |
| `docs/adr/0005-run-lifecycle-and-persistence.md` | What the server guarantees about runs and their events |
| `docs/adr/0006-live-google-context.md` | Routes and hours: caching, cost, what may ask Google |
| `docs/api-and-agent-notes.md` | Shared functions to use, and how the agent must behave |

The user accepted ADRs 0004 to 0006 on 28 December 2026, with the contract changes for gaps 1 and 2 below. Gaps 1, 2 and 4 are
closed in source, on the mock.

### 1. Settle before writing endpoints

Gaps in the contract or the web app. Each is small now and expensive later.

| # | Gap | What happens | Proposal |
| --- | --- | --- | --- |
| 1 | `runs.start`, `runs.stopAndSend` and `remix.start` have no request id | `/new` calls `trips.create`, then `runs.start`. If the second answer is lost, trying again finds the same trip but says “Koper is already working on this trip”, and the form stays open. A copy is made twice | Add `clientRequestId`; a repeat returns the first run |
| 2 | An undone turn is remembered only in the page (`Turn.undone`) | After a reload the message offers Undo again and answers “Nothing left to undo” | Add `Run.undone`, set by `trips.undoTurn` |
| 3 | An expired session is only handled while saving an edit | Every other request shows its error text with “Try again”, which cannot help. `noteSessionEnded` in `app/session.tsx` exists for this and nothing calls it | Call it from the HTTP provider on `UNAUTHORIZED`; the page then offers to sign in, and unsent edits stay in the tab |
| 4 | `readRunEvents` retries every failure | A 401 or 404 on the stream is tried for 32 seconds | Rethrow final codes at once |
| 5 | `SnaptripError` has no `retryAfterMs` | A `RATE_LIMITED` read is repeated after 0.5 and 1 second | Carry it, and wait that long |
| 6 | Proofs have the states `uploaded`, `validating` and `extracting`, but no screen shows or polls them | Such a file has no label, and its review is empty | Answer `proofs.upload` when reading is done (section 9), or add polling and a label |
| 7 | The ride window shows only routes with status `ok` | An `estimated` route reads as “No route found” | Show it with the word “about”, or do not send it there |
| 9 | A link `/?intent=<id>` acts at once in the account of whoever opens it signed in | A stranger could start a trip there, once per link | Ask first when the request was made in another browser. Decide when the web app is connected |
| 10 | A refusal about a stop reads as “The title below needs another wording” | The traveler changes the wrong thing | Show `reason` when it is not about the title |
| 11 | A check that was given up after a day ends as `private` without a word | “Checking” disappears | Say so on the page |
| 8 | A feed cursor can answer `STALE` | “Try again” sends the same cursor and fails again | Use a keyset cursor, which never goes stale |

### 2. Replacing the mock

- Write `apps/web/src/lib/data/http.ts` with `bindEndpoints` and `readRunEvents`, and return it from `loadDataProvider`. No
  screen should change.
- The Vite dev server needs a proxy for `/api` and for `/uploads/stories`. Its own middleware serves only `/uploads/seed` and
  answers 404 for the rest. Use the proxy without buffering, or streams arrive in one piece.
- Keep the mock: unit tests, `/kit.html` and the browser tests run on it.
- `setMediaResolver` is for the mock only. Real addresses are used as they come.
- Place ids of the mock start with `mock-`, and `mapsLink` in `rides.ts` drops them. Nothing of the mock may be imported into the
  database.

**The contract suite does not run against a real API as it is.** Prepare this first:

| In the suite | Why it fails | Change |
| --- | --- | --- |
| `PNG_BYTES` and `JPEG_EXIF_BYTES` have 12 bytes, `PDF_BYTES` is one line of text | `sharp` and a page count refuse them | Small valid files; `content/samples` has PDFs |
| The file name decides what is read from a file | Only the mock does that | A replaced reader keyed by content |
| Messages such as `[ask]`, `[slow]` and `[approval]` choose a script | The model does not know them | A replaced model with the same scripts, in tests only |
| `advance(ms)` moves a fake clock | A server has its own | Let the harness wait, with short delays in the replaced providers |
| `completeSignIn(redirectUrl, userId)` | Needs Google | A replaced OAuth server that signs in the named user; `operator` is the operator |
| Trips are dated February and March 2027 | A check against today would refuse them later | Set the clock of the server in tests |

The browser tests also depend on the mock: they sign in to an account with three demo trips (“4 days in Bali” is one) and set
faults through `sessionStorage`. Judges sign in with their own Google
accounts, which start empty: there are no demo trips and no shared account, so the empty states and the first draft are what they
see first. The consent screen must be in Production, or accounts that are not listed as test users are refused.

### 3. Rules for every endpoint

- **Messages are shown as they are.** `errorText` prints `error.message` for every `SnaptripError`. Write what happened and what to do, without
  field names or codes. The mock's validation text (`trips.create: Too big…`) is not an example.
- **Strict in both directions.** An extra field in an answer makes the client reject all of it. Run answers through the output schema in tests.
- **Trips of others do not exist.** 404 for every private id: trip, run, approval, proof, photo, check. The trip page then says
  “This trip is not in your account”.
- **Order matters.** `runs.list` is oldest first (the page takes the last ten), `proofs.list` oldest first (the page reverses it), `photos.list`
  oldest first (the first one inherits the cover), `trips.list` last changed first, `feed.saved` in the order saved.
- **Ids are made by the browser** for stops, bookings and edits. They are unique within a trip, not in the database: use keys of
  trip and id. Ids match `^[A-Za-z0-9_:.-]{1,120}$`.
- **The version only grows.** `acceptTrip` ignores a trip with a lower version than the one on screen. An undo, a restore or a repair
  must raise it.
- **Clocks.** Undo compares the time of an edit (browser) with `createdAt` of a run (server), and “12 s” under an answer counts from
  `createdAt`. Keep the server's clock in sync. Do not refuse dates as past by UTC; “today” is the traveler's day.
- **Speed the pages are built for:** an edit saved within 500 ms, lists and trips within 500 ms. A page waits 600 ms for its data
  before it opens, then shows its outline.

How often the web app asks by itself:

| Request | When |
| --- | --- |
| `trips.getLiveContext` | Each new version after 700 ms, at the end of a run, and once before the page opens |
| `approvals.list` | Each new version |
| `trips.list` | Every 3 s while a trip has `attention: building` |
| `remix.diff` | Every trip page on opening; every 1.5 s while a run is active |
| `stories.publication` | Every 1.2 s while `checking` |
| `stories.preview` | 250 ms after each change of title, switch or photo |
| `travel.lookupPlaces` | 350 ms after typing, from 3 letters |
| `stories.get` | When the pointer enters a card |

### 4. States of each screen

The screens have all of these. The API has to produce the difference between them.

| Screen | Loading | Empty | Partly working | Refused |
| --- | --- | --- | --- | --- |
| Home, `/new` | Place photos fade in later | — | No photo of the place: plain ground | The error stands in the form, which keeps its text |
| Explore | Cards as outlines | Nothing matches: change a filter or plan there | Next page failed: the list stays, with a retry | `Trips` could not load, with a retry |
| Story | Outline | — | No cost, no photos | `GONE`: no longer public. `NOT_FOUND`: no trip here |
| My trips, Saved | Outlines | An invitation to start | A saved trip that is gone is a card with Remove (`entry: null`) | Guest: sign in |
| Trip | Its own outline, with the photo it had before | Ask Koper or add a stop | See the next table | 404: not in your account |
| Koper | Two lines | Three ideas | Connection lost: “Koper keeps working”, connect again | The conversation could not load, with a retry |
| Flights | “This can take a few seconds” | — | Cached, older than 30 minutes, for other dates, none, not needed | “Live fares are not available”, with booking sites |
| Stays, places, rides | Outlines | No place with that name | Route not available, with a reason | A sentence in place |
| Booking files | “Reading your file” | — | Hard to read fields, a duplicate, another currency | A reason per file |
| Publish | Outline | Nothing to publish yet | `checking`, `rejected` with the photo or the title | `hidden_by_operator` |

At the top of the trip page stands **one** notice. The first that applies wins, so an API that reports too much hides what matters:

1. Edits not saved (or signed out) 2. Changed in another tab 3. Koper is working, asks, was interrupted or has news 4. Back from
   a booking site 5. A booking file waits 6. Travel times could not be checked

### 5. Signing in and unfinished requests

`/new`, Home, Save and “Plan a similar trip” go the same way for a guest:

1. `intents.create` with the action, then `session.signIn({ returnTo, intentId })`, which answers `redirectUrl`. The browser leaves the page.
2. The callback starts the session, claims the intent in one transaction, and redirects: to `/trip/<id>` when a trip was made, otherwise to
   `returnTo`.
3. The trip page opens with a run already working.

| Case | What the callback must do |
| --- | --- |
| Cancelled, denied, unknown or old `state` | Redirect to `returnTo` with `signin=cancelled` added. The page says that nothing is lost |
| The intent cannot be carried out (story gone, expired) | Keep the session and redirect to `returnTo` with `intent=<id>`. The page claims it again and shows the reason |
| Callback opened twice, or two at once | One trip; both lead to it |
| `returnTo` has a query already | Add with `&`. Only paths of our own site; the schema refuses `//` and `/\` |

- The form is forgotten (`draft:prompt`, `draft:new-trip`) only when the page lands on `/trip/…` or a claim succeeds. A wrong redirect
  therefore brings back a filled form and a second trip.
- Google refuses sign-in inside Instagram, LINE and similar. The page offers a link `/?intent=<id>` for the real browser. That is why
  `intents.get` is public and a claim is bound to the session that claims, not to the browser that created it. An intent holds a
  message and trip facts, so its id must be impossible to guess and it expires after 24 hours.
- A claimed intent answers its result again to the same person and 404 to anyone else.
- A signed-in traveler skips intents: `/new` calls `trips.create` and `runs.start`; a copy calls `remix.start`.
- `session.get` answers `null` for a guest. Sign-out ends the session on the server; the browser clears its cache by itself.
- `isOperator` shows “Hide” on public trips. There is no screen to appoint one, so it comes from configuration.

### 6. A trip and its edits

**Flow.** An edit is applied in the page by the shared engine, put in a queue in `sessionStorage` (`unsaved:<tripId>`) and sent, one at a
time. The next one goes with the version of the last answer.

| Answer of `applyOps` | What the page does |
| --- | --- |
| `applied` | Takes the trip, renames temporary days by date, remembers the edit for Undo |
| `duplicate` | The same. This is the normal answer after a lost connection |
| `conflict` | Takes the trip, stops the queue, asks “Use this change” or “Keep the other”. The first sends it again with a new id |
| `error` | Drops the edit, says “… was not saved” and the reason, loads the trip again |
| Failed with `UNAUTHORIZED` | Keeps the queue and offers to sign in. After that it goes out by itself |
| Any other failure | Keeps the queue with “Try again”, also after a reload and when the network is back |

- Answer a bad edit with `status: error`, not with an HTTP error. An HTTP error keeps it at the head of the queue, where it blocks
  every later edit for good.
- Lock the row, read, `applyOps`, write trip and operation log, commit. The traveler may edit **while Koper works**; both use this path, and
  the traveler wins. Never hold the lock during a call to a model or provider.
- Check the operation log for a repeated id. The list in the trip has 50 entries.
- Refuse `fromProof` (`VALIDATION`) and `put_offers` (the engine does) from the browser.
- A new day gets its id from the server. The page matches it by date, so dates must stay unique in a trip.
- Undo needs `changes` of the operation, or of all operations with that turn id. It writes a new version and answers how much was taken
  back and what stayed. Nothing left is `revertedCount: 0`; `NOT_FOUND` is for an unknown id.
- Undo by keyboard and in messages covers what this tab did. It is gone after a reload, on purpose. The page can take back
  proof confirmations and restored stops by the mutation id it sent, so they go in the same log.
- Totals, clashes and what is “left for you” are computed in the page from the trip. The API must not send its own.
- Nothing is pushed to a second tab. It sees changes when the page is opened again, or as a conflict.

**My trips** needs more than the trip: `attention` (in this order: `needs_approval`, `proof_to_review`, `building`, `published`), `opening` (first three
stops of the first planned day), `stopsPerDay` without notes, `projectedIdr` for the group, `proofCount` for the delete warning, `publishedSlug`.
Check here whether approvals have expired or are outdated, or a badge leads to nothing.

**Deleting** stops the run, takes the public page offline and removes files, photos, runs, approvals and checks. The page promises
that in the dialog.

### 7. Koper's runs

**What happens after a message**

1. The page waits for the edit on its way, so Koper sees the plan on screen. Then `runs.start`, or `runs.stopAndSend` while one is active.
2. The run is shown and its stream opened. The panel shows “Thinking” until the first event.
3. `plan` draws the route. Steps named exactly `Day 1`, `Day 2` colour the days that are still to come. `tool.*` stand under the active step.
4. `ops.applied` makes the page fetch the trip. The event must come after the commit.
5. Text is written out, then come fares, sources, what changed, proposals and suggestions.
6. `run.finished` refreshes trip, routes, proposals, My trips and the list of a copy.

- **8 seconds without news** and the page adds “Still working”. Send a step or tool before every slow call. The main model needs
  up to 14 seconds for its first piece, so the first event has to come from the server.
- `CONFLICT` on start means that another tab was faster. The page asks `runs.active` and shows that run, so the two must agree.
- The names of tools are part of the contract: `search_flights`, `search_places`, `web_research`, `compute_routes` and `get_place_details` become
  “Checked flights, places…”. Others read as “details”.
- A result `degraded` or `failed` is left out of that line. Do not report `ok` for a search that found an outage.
- After a reload the last ten runs are read at once, and one that fails takes the whole conversation down. See ADR 0005.
- `message` is the headline, `text.delta` the answer. A stopped or interrupted run keeps its steps, so send no `plan` that marks them done.
- `interrupted` offers Continue (`runs.resume`), `stopped` in a first draft offers the days that are left, `failed` offers “Try again” unless
  `retryable` is false.

**Messages the app writes itself.** They arrive like typed ones and need a good answer:

| Message | From |
| --- | --- |
| `Use <label>` | A choice of `ask_user`. It has to be read together with the question before it |
| `Fill Day 3`, `Fill Day 3, Day 4 and Day 5`, `Fill Day 3 with stops that fit the trip` | Empty days |
| `Check times and budget` | A draft stopped after its last day |
| `Find a time that works for <stop>`, `Fix the timing on Day 2`, `Cut the travel on Day 2` | A clash |
| `Find a <wish> alternative for <stop>`, `Check if <stop> works for my dates`, `Find something indoors instead` | A stop, with `scope` |
| `Work around it` | `approvals.adapt`; the run knows the declined operations |
| `setupPrompt(setup)` | The form on `/new` |

**Suggestions the page carries out itself.** These openings lead to a window instead of a message, so keep the words: `Compare flights`,
`Compare stays`, `Find a cheaper stay`, `Book the stay`, `Book the flights`, `Review changes`. `Fill …` is dropped when the page offers the same.

**Proposals**

- The run ends as `completed`, and the proposal waits, for days if need be. The page computes its effect from `ops`, so it needs them unchanged.
- States on the card: waiting, approved (with Undo), declined, replaced by a newer one, no longer fits, expired. “Replaced” is a `stale` one with a
  newer `createdAt` for the same target.
- `approve` checks hash, targets and expiry again, applies, and returns proposal **and** trip together. The page shows them in the same moment.
- Approving twice changes nothing the second time.
- `adapt` declines the proposal and starts the run in one step. The mock starts first; when another run is active, the proposal must
  stay as it was.
- “Yes”, “keep my plan” and “undo that” are answered in the page and never reach the agent.

### 8. Travel and booking

**Routes and hours** are in ADR 0006. For the screens: every ride of every day needs an entry in `legs`, and an unavailable one needs `message`, because
the page prints it. `openingPeriods: null` means not verified, an empty list means closed.

**Flights**

- The window searches by itself when the trip has no fares, or only fares for other dates. It shows the **newest search only**, and
  recognises it by `capturedAt`: all offers of one search must have the same value, to the millisecond.
- An outage is `unavailable`, never an error and never an empty `live`. With older fares it is `cached`, with their own `capturedAt`.
- `not_needed` is for pairs like Jakarta and Bandung. That list, airports per city and regions per city are in
  `packages/shared/src/geography.ts`.
- Fares are stored in the trip by a `system` operation and raise its version. `put_offers` drops the ones that are too old to choose and
  that no booking uses.
- Fares are for the whole party. After 30 minutes the choice is off; the engine refuses it too.

**Stays** are estimates by the agent, not offers. An id, a label and a nightly range are enough. `placeId` gives it a pin.

**Booking sites.** `links` fills the page “Book it”; `prefilled` decides between “Search on” and “Open”, and whether the traveler is told to
type the dates. Opening one creates a check, further sites for the same stop join it, and coming back asks once “Did you book …?”.
Opening a site is never a purchase. Checks outlive a reload.

### 9. Booking files

1. The page checks size, type, password and number of pages first, then uploads up to five files, one after the other.
2. The answer has the values read, the matching stops (`matchProofItems`) and `duplicateOf`. Nothing in the plan changes.
3. The traveler compares and confirms **each booking of the file on its own**.

- The page says that reading takes up to half a minute and that it can be closed. So finish the work when the connection is gone, and
  keep proxy and server from cutting it before 60 seconds.
- Which booking comes next is counted from the bookings in the trip that have this file as `documentId`. Write it in the same
  operation as the booking, and set the file to `confirmed` only after the last one.
- “Leave this one out” on a later booking calls `proofs.discard` for the whole file, of which one booking is already in the plan. That booking
  and its file must stay readable.
- `confirm` uses `proofConfirmOps` with the **server's** stored values. The browser sends only choices: paid or later, which stops, a corrected amount.
- Repeat with the same id: `duplicate`. Changed meanwhile: `conflict`, and the page asks to check again.
- After Undo the file stays `confirmed` and is shown as “Replaced”. The file is needed for 24 hours in case of another Undo.
- Deleting a file keeps the booking and clears `documentId`. It raises the version, so the answer has the trip.
- A file is shown from its bytes and mime type, page by page. The `sourcePage` of each segment and stay leads there, so it must be right.
- Never keep or log what the notice excludes: passport, identity and card numbers. Codes are masked before they are stored.

### 10. Publishing

`private` → `checking` → `published_public`, or `rejected` → corrected → `checking`. `unpublished` can be published again under a new address,
`hidden_by_operator` cannot.

- `publish` stores title, switches and photos as they are at that moment, answers `checking`, and the check goes on without the page. A
  restart must not leave a trip in `checking` for good: run it again or go back to `private`.
- `rejected` needs `reason` in the traveler's words and `photoId` when it is about a photo. The page then marks that photo or the title.
- A published trip does not follow later edits. The page has no update; the way is offline and again.
- Photos: at most 20, 10 MB each. `previewUrl` must open in an `<img>` for the owner, with the cookie. The first photo is the cover. A removed one
  can come back for a short time, with its caption and as the cover.
- In `stories.preview` the address of photo `<id>` is exactly `/uploads/stories/preview/<id>.webp`; the page replaces it by that pattern.
- `leftOut` counts what stays private and is shown as a promise. Count the real things.
- `stories.preview` throws `VALIDATION` with the reason when there is no stop or destination. The page shows it as “Not ready to publish”.
- Taking a page offline: the story answers `GONE` at once, its feed entries go, its files are deleted, and saved copies become `entry: null`.
  The page says that this cannot be undone.

### 11. Explore, saved trips and copies

- Home, `/new`, My trips and the trip page take their photos from the feed: the first **curated** entry with a cover whose `destinations` contain the
  exact name of the place. Use the same names everywhere (“Bali”, not “Bali, Indonesia”), and put curated trips first in `featured`.
- Turning a curated file into a story and feed entries, with credits and order, is in `packages/shared/src/curated.ts`.
- With any filter only entries of kind `trip` come back. `destination` also searches titles, without regard to case. Ranges: under 3, 3–7, 7–15, over 15 million per person.
- `saved` depends on who asks. Do not cache the feed in the proxy for everyone.
- `remixCount` is sorted and shown, but the mock never raises it. Count finished copies.
- **A copy** keeps where it came from: the story, its title and cost, the original name of each stop, what the run checked and why it
  changed something. `remix.diff` is made of that, also when the original is offline.
- While the run works, stops go from `carried_over` to `checked` or `adapted`; after it, what is left is `not_checked`. The list is not empty for a copy,
  and that alone tells the page that a trip is one.
- `remix.restore` has no version; it applies to the current one.
- The first run of a copy may change more than 40% of the stops (`initialRemix`). A resumed one as well; later ones may not.
- Copying a story that just went offline answers `GONE`. The page then offers a new trip with what was typed.

### 12. What to store

Beyond the tables in `implementationPhases.md` 4.1, the web app needs:

| Record | Why |
| --- | --- |
| Request id per trip and user, unique | A repeated `trips.create`. The mock looks at the title, which can change |
| `changes`, actor, turn and version per operation | Undo |
| Run: kind, declined operations, days left, undone | Resume, `adapt`, reload |
| Draft photos with caption, stop, cover, `removedAt` | Publishing and taking a removal back |
| Publication: state, reason, photo, input at the time | The check goes on without the page |
| Origin of a copy with original names, checks and reasons | `remix.diff` and `restore` |
| Booking site checks with sites and state | The question on return |
| Hash and stored values of a booking file | Duplicates, confirming with the server's values |

Public addresses come with the slug: a taken down one keeps answering `GONE`, so its row stays.

What stays in the browser and is not the API's concern: unsent edits, drafts of forms, the last result seen (`koper-seen:<tripId>`), and the look of a
page before a reload.

### 13. Order of work

| Step | Do | It works when |
| --- | --- | --- |
| Before Phase 4 | Contract changes 1 and 2 of section 1, in registry, mock, callers and suite | The suite passes on the mock |
| 4.1 | Tables, including those of section 12 | A fresh database migrates |
| 4.3 | `http.ts` with trips, edits and undo; the harness for the suite | “trip mutations” of the suite pass over HTTP |
| 4.2 | Sessions, intents, callback | “access” and “guest intents” pass; a cancelled sign-in brings back a filled form |
| 5.3 | Runs with a replaced model first, then DeepSeek | “runs” pass; restart, reload and a second tab end the same |
| 5.2, 5.1, 5.4 | Routes, fares, files | “bookings” pass; an outage of each still leaves a usable page |
| 6 | Importer, feed, copies, publishing | The whole suite passes over HTTP |
| 7 | `pnpm test:e2e` against the API, then the four journeys live | No screen was changed for it |

Check by hand what no test covers: closing the tab during a first draft, the back button after signing in, a phone that loses its connection
while an edit is on its way, and a file that takes 30 seconds to read.

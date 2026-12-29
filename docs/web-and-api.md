# What the web app depends on

Written before the API existed, after reading every screen, the mock and the contract suite. It says what a screen shows, what it calls and what breaks
when the API answers differently. Three documents belong to it and are not repeated here:

| Document | Holds |
| --- | --- |
| `docs/adr/0004-http-boundary-between-web-and-api.md` | Requests, results and errors, uploads, repeated requests |
| `docs/adr/0005-run-lifecycle-and-persistence.md` | What the server guarantees about runs and their events |
| `docs/adr/0006-live-google-context.md` | Routes and hours: caching, cost, what may ask Google |
| `docs/api-and-agent-notes.md` | Shared functions to use, and how the agent must behave |

## 1. Rules for every endpoint

- **Messages are shown as they are.** `errorText` prints `error.message` for every `SnaptripError`. Write what happened and what to do, without
  field names or codes. The mock's validation text (`trips.create: Too big…`) is not an example.
- **Strict in both directions.** An extra field in an answer makes the client reject all of it. Run answers through the output schema in tests.
- **Trips of others do not exist.** 404 for every private id: trip, run, approval, proof, photo, check. The trip page then says
  “This trip is not in your account”.
- **Order matters.** `runs.list` is oldest first (the page takes the last ten), `proofs.list` oldest first (the page reverses it), `photos.list`
  oldest first (the first one inherits the cover), `trips.list` last changed first, `feed.saved` in the order saved.
- **Ids are made by the browser** for stops, bookings and edits. They are unique within a trip, not in the database: use keys of
  trip and id. Ids match `^[A-Za-z0-9_:.-]{1,120}$`.
- **A repeated id is the same request.** The browser sends edits, undos, messages, Stop and answers to proposals up to three times when no
  proper answer comes (`persist`), with the same `clientMutationId` or `clientRequestId`. The second one gets the result of the first.
  Requests without an id, such as deleting, are repeated too: `NOT_FOUND` or `GONE` then means that it is done.
- **Every request has a time limit** in the browser: 12 s, and 120 s for those that wait for Google, Kiwi or the model
  (`lib/data/http.ts`). A new endpoint that asks a provider belongs in that list.
- **An edit without an answer can be undone.** The browser sends the undo with the id of the edit. `NOT_FOUND` tells it that the edit
  never arrived.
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

## 2. States of each screen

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

## 3. Signing in and unfinished requests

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

## 4. A trip and its edits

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

## 5. Koper's runs

**What happens after a message**

1. The page waits for the edit on its way, so Koper sees the plan on screen. Then `runs.start`; while one is active `runs.steer`, or `runs.stopAndSend` from its own button.
2. The run is shown and its stream opened. The panel shows “Thinking” until the first event.
3. `plan` draws the route. Steps named exactly `Day 1`, `Day 2` colour the days that are still to come. `tool.*` stand under the active step.
4. `ops.applied` makes the page fetch the trip. The event must come after the commit.
5. Text is written out, then come fares, sources, what changed, proposals and suggestions.
6. `run.finished` refreshes trip, routes, proposals, My trips and the list of a copy.

- **8 seconds without news** and the page adds “Still working”. Send a step or tool before every slow call. The main model needs
  up to 14 seconds for its first piece, so the first event has to come from the server.
- `CONFLICT` on start means that another tab was faster. The page asks `runs.active` and shows that run, so the two must agree.
- The names of tools are part of the contract: `search_flights`, `search_places`, `web_research`, `check_rides` and `get_place_details` become
  “Checked flights, places…”. Others read as “details”.
- A result `degraded` or `failed` is left out of that line. Do not report `ok` for a search that found an outage.
- After a reload the last ten runs are read at once, and one that fails takes the whole conversation down. See ADR 0005.
  The plan waits three seconds for it at most, then opens without it.
- `message` is the headline, `text.delta` the answer. `answer.started` empties the text and sets the headline while the run is active, so an answer can begin, be taken back and begin
  again. A stopped or interrupted run keeps its steps, so send no `plan` that marks them done.
- `interrupted` offers Continue (`runs.resume`), `stopped` in a first draft offers the days that are left, `failed` offers “Try again” unless
  `retryable` is false.

**Messages the app writes itself.** They arrive like typed ones and need a good answer:

| Message | From |
| --- | --- |
| `Use <label>` | A choice of a single question. It has to be read together with the question before it |
| `<question> <answers>`, one line each | Several questions, sent together. An open one says `You decide` |
| `You decide` | The button below every question |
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
- Approving twice changes nothing the second time. Declining what was approved answers with the approved proposal, and the page says so.
- `adapt` declines the proposal and starts the run in one step. The mock starts first; when another run is active, the proposal must
  stay as it was.
- “Yes”, “keep my plan” and “undo that” are answered in the page and never reach the agent. “Undo that” asks `runs.list` first.

## 6. Travel and booking

**Routes and hours** are in ADR 0006. For the screens: every ride of every day needs an entry in `legs`, and an unavailable one needs `message`, because
the page prints it. A ride without an entry is shown as “Not checked yet”. `openingPeriods: null` means not verified, an empty list means closed.

**Flights**

- The comparison orders fares with `sensibleOrder`: one that saves almost nothing and takes hours longer goes behind.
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

## 7. Booking files

1. The page checks size, type, password and number of pages first, then uploads up to five files, one after the other.
2. The answer has the values read, the matching stops (`matchProofItems`) and `duplicateOf`. Nothing in the plan changes.
3. The traveler compares and confirms **each booking of the file on its own**.

- The page says that reading takes up to half a minute and that it can be closed. So finish the work when the connection is gone, and
  keep proxy and server from cutting it before 60 seconds.
- A booking of the file has `segments` (flights), `stay` with an optional `checkInTime`, or `ride` (train, bus). A ride is confirmed as a stop
  of the type transfer.
- Which booking comes next is counted from the bookings in the trip that have this file as `documentId`. Write it in the same
  operation as the booking, and set the file to `confirmed` only after the last one.
- “Leave this one out” on a later booking calls `proofs.discard` for the whole file, of which one booking is already in the plan. That booking
  and its file must stay readable, so the file is `confirmed` then and not `discarded`. Asked twice, the answer is the same.
- `confirm` uses `proofConfirmOps` with the **server's** stored values. The browser sends only choices: paid or later, which stops, a corrected amount.
- Repeat with the same id: `duplicate`. Changed meanwhile: `conflict`, and the page asks to check again.
- After Undo the file stays `confirmed` and is shown as “Replaced”. The file is needed for 24 hours in case of another Undo.
- Deleting a file keeps the booking and clears `documentId`. It raises the version, so the answer has the trip.
- A file is shown from its bytes and mime type, page by page. The `sourcePage` of each segment and stay leads there, so it must be right.
- Never keep or log what the notice excludes: passport, identity and card numbers. Codes are masked before they are stored.

## 8. Publishing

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

## 9. Explore, saved trips and copies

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
- A copy also keeps the original hours of its stops (`RemixOrigin.times`). A stop with another hour is `adapted`, `was` in the list says
  where it stood, and `remix.restore` brings back the hour as well. Copies from before that have no `times`.
- `remix.restore` has no version; it applies to the current one.
- The first run of a copy may change more than 40% of the stops (`initialRemix`). A resumed one as well; later ones may not.
- Copying a story that just went offline answers `GONE`. The page then offers a new trip with what was typed.

## 10. What to store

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

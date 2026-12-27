# Session Handoff — Snaptrip

**Updated:** 28 December 2026 · **Branch:** `feat/web-frontend` (not pushed) · **Scope of session:**
Phases 1–3, frontend on the mock provider

## State

| Area | In source | Tests pass | Live check |
| --- | --- | --- | --- |
| Phase 0 | yes | yes | Vertex AI, Kiwi and Maps checked; OTA links not |
| 1.1 Design system, shell, home | yes | unit and type checks | — |
| 1.2 Sign-in, My trips, Saved | yes | unit and type checks | — |
| 1.3 Explore, story, publish, Remix | yes | unit, type and browser tests | — |
| 2 Trip page: schedule, budget, map, rides | yes | unit, type and browser tests | — |
| 3 Koper, flights, stays, booking files | yes | unit, type and browser tests | — |

Nothing is deployed. There is no database schema, real OAuth or CI workflow. All screens run on the mock.
They were checked by eye in headless Chromium at 1440, 1024, 768, 390 and 360 px.

## Verification (28 December 2026)

- `pnpm verify`: all 10 checks pass, 389 unit tests.
- `pnpm test:e2e`: 19 pass, 1 skipped (keyboard test on the phone size). Journeys 1–4 and recovery from
  failed saves, expired sessions, lost connections and a visit to a booking site, at 1440 and 390 px, with axe (WCAG 2.2 A and AA) on each main screen. Google Maps is blocked there; the map was checked by
  eye.

## Found while building the screens

- A published cost split was the whole party's while its total was per person. `buildStorySnapshot` now
  divides both.
- A confirmed flight was placed at the end of its day. `proofConfirmOps` now places it by the clock.
- Photos in a publish preview have no public address yet. The page shows each draft's `previewUrl`; the
  API must do the same as the mock (see the comment on `stories.preview`).
- A stop moved behind a hotel ignored the ride from the airport before it. `moveOps` now counts every
  ride on the way.
- A trip with most prices missing was published as if it were cheap. Its cost basis is now `partial`.
- The first and last flight named the home airport on the public page. They are now “Flight to Bali” and
  “Flight home”.

## Contract additions the API must follow

- `PublicStorySnapshot`: `photos` for the whole trip, a `title` per day, and `onward`, the way to the next
  stop (a mode, never a duration). `costSummary.basis` can be `partial`.
- `FeedEntry.costBasis`; `TripSummary.travelers` and `TripSummary.opening`.
- `Blueprint` days have a `title` and a `mode`.
- A filtered feed returns whole trips only. Day and route cards appear only in the open feed.
- `photos.restore` undoes `photos.remove`, so the API keeps a removed draft for a short time. Removing the
  cover makes the oldest photo left the cover.
- `Run.scope` and `runs.stopAndSend.scope` keep which stop or day a message was about.
- `chooseOfferOps` puts a chosen fare in the plan, `proofItems` decides which stops a booking file belongs
  to. Both are in `packages/shared/src/flows.ts`; the API should use them too.
- `upsert_booking.estimated` marks a price the traveler did not type, such as a compared stay.
- `remix.diff` of a trip that was not copied is an empty list, not an error.
- A copied trip keeps its check-in stop. The run adds the flight first in day 1 and prices that stop.
- `StayOption.placeId`: choosing a stay also moves it on the map. Its old travel times are dropped.
- `countedBookings`: an unbooked price counts only when one of its stops has a day. Stops in Ideas cost
  nothing; what is paid or booked always counts.
- `proofConfirmOps` renames a stay and clears its place when the booking file names another hotel.
- `rippleDay` and `moveOps` leave 10 minutes to spare when the ride is known, and `moveOps` waits until the
  place is open.
- `moveOps` never moves a stop past midnight to find a place open. It keeps the time and the finding says
  that the place is closed.
- `ridesCost` and `rideFare` in `transport.ts` say what the rides cost the group. Koper's first draft
  names it when the rides may use up what is left.
- A drafted flight carries the `offerRef` of its fare, so the comparison knows which one is in the plan.
- `StoredReceipt.changes[].stop` is the stop right after the change (kind, day, start), so an old answer of
  Koper still reads as it did when the stop changes again.
- New dates (`layoutDays`) take an open flight home, an open flight out and a stay for the whole trip along to
  the new last and first day. Locked and booked ones stay where they are.
- `titleForDays` keeps a name like “4 days in Bali” true when the dates change.
- `StoredReceipt.changes[].value` is what a number or date was and is: budget, travelers, dates, a price, the
  nights of a stay. `StoredReceipt.stopsPerDay` is the shape of the plan right after the change. Both keep an
  old answer true when the plan changes again.
- `StoredReceipt.projectedIdr` is the total right after the changes, for the “in all” line of a first draft.
- `StoredReceipt.changes[].was` is the old name of a stop that another one replaced.
- `HIGH_COMMUTE_LOAD` leaves out rides to and from an airport.
- Moving a stop: use `moveOps` and `retimeOps` from `packages/shared/src/placement.ts`.

- `add_item` without `afterItemId` goes where its time puts it in the day.
- `Diagnostic.onStop` is the short text next to the stop; `message` stands alone.
- `remix.diff` returns `original` (slug, title, costs per person) for the cost comparison.
- `leaveFrom` in `schedule.ts`: a stay is free after check-in. Rides and `moveOps` use it.
- `forkStory` keeps the original's way between two stops when the traveler has no preference.
- `buildReceipt` compares the two documents, so a stop added and removed in one turn is left out. A change
  of price alone is `priced`, not `changed`.
- `departures` in `transport.ts` carries a late landing through the stay to the next stops. Diagnostics and
  the ride lines both use it.
- `Diagnostic.quickFix` holds ready operations for late starts, opening hours and tight gaps.
- `buildStorySnapshot` takes `suggestedMode`, so rides nobody chose are published only when known.

## Design reviews of the finished frontend

| Pass | Reviewers | Result |
| --- | --- | --- |
| 1 | Opus 5.6, Sonnet 5.6, Gemini 4 Neon | Fixed: the approval card, Koper's follow-up, the trip header, laptop layout with Koper, the file check, booking sites, budget rows, drafts with impossible stops |
| 2 | the same three models, fresh | Fixed: late landings carried through the whole day, fixes that can be applied at once, Koper's undo in the header, the first question before a plan exists, unplanned days said openly, dragging over days, the account menu on tablets, cut amounts on phones, money left said before rides, moved stops that make room for the ride, Koper's changes shown as stops and days of the plan |
| 3 | the same three models, fresh | Fixed: quick fixes that never leave another clash, one finding per clash, countries asked down to a place, moving, removing and lightening on request, a real “Work around it”, open approvals kept in view, later days listed on large screens, no empty frames before a new plan, a destination photo and one line of facts at the head of the trip, one button for all clashes of a day, added stops that cause no new problem, clashes moved to another day instead of dropped, copied trips priced per category from the original, stays that match the comparison |
| 4 | the same three models, fresh | Fixed: Koper does what was asked or says what it did instead (counts, part of the day, own words, swapped days, weather, “undo that”, fuller days), a larger opening for the trip page, free days that look free, Ideas that cost nothing, stays compared at the plan's own price, no airport rides in the travel warning, copied trips that trade a stop only for its own kind, first drafts with more than one stop a day, weekends and months read as dates, approval buttons that stay in view |
| 5 | the same three models, fresh | Fixed: a question never changes the plan and gets a real answer (day, stop, cost, bookings), Indonesian hours and meals, a choice when a name fits several stops, replacements of the same kind without made-up captions, stays that sit where they are, stops dropped after closing time, a photo at the head of the trip on phones and in My trips, budget warnings that are never cut, the drafted fare known in the comparison, a next step for every picked stay, the old name in Koper's change card, the booking check with two columns that scroll on their own, messages above open dialogs, no “Rp 0” while a plan is being made |
| 6 | the same three models, fresh | Fixed: budget, people and dates changed in words (they were read as stops or as a wish for something cheaper), times read off the plan, new dates asked for with the old and new ones side by side, a flight home and a stay that follow the last day, answers that keep showing what they changed, savings that never repeat, more Lombok places, no travel times while a copied trip is still being adapted, a flight that would break the plan marked in the list, every other day under the open one on large screens, all days of a longer trip in the strip, money left that is never cut, one quiet cost per ride line, a sticky day strip that is not cut by the header, focus back on the button that opened a dialog |
| 7 | the same three models, fresh | Fixed: the question about new dates shows old and new dates and the bookings that stay behind, no “Work around it” where there is none, changed facts as one line with old and new values, a first draft's card that keeps its own days, no false “Moved since”, an added day that is planned, a first day that starts after the landing, shorter rides for a day that is too long, answers that lead with what was asked, dishes that go in under their own name, one question at a time while a proposal waits, one chip for everything assumed, stops without a price named, budget columns that follow the room they have, readable place names |

Declined in pass 1: changing the time notation inside the browser's own time field (the browser decides
it), and preselecting “New” when a booking file names another airline (rebooking is the usual case; the
airline is shown as a difference instead).

Declined in pass 3: Undo in the header for a whole first draft (one press would empty the plan, and there
is no redo; Koper's card has it), a subtotal on budget cards with one row, a stored note that a ticket
shows another time than the plan (there is no field for it in the contract; Koper's card says it), and
flights on the map.

Declined in pass 4: a longer ride to Borobudur in the mock (real times come from Google), hiding business
pins on the map (that needs a style in Google Cloud), a border or fill for the idle Koper panel, and taller
controls with a mouse (touch already has 44 px).

Declined in pass 5: photos in the rows of the plan (one picture per row, and Google's may not be stored), day
dots that count only numbered stops (a flight and a check-in also take time of the day), a white panel for a
free day that is open (it is where the traveler works, and it says that it is free), a taller photo on wide
screens, and places left out for the general stops of a city the mock knows little about.

Declined in pass 6: a strip that scrolls on wide screens from eight days on (the days share the width there,
so all of them stay in view), a second button that takes a flight and repairs the day around it (the offer
warns; Koper can repair it afterwards), and “Estimates” instead of “To book” (the filter lost its count and
says that estimates are included).

Declined in pass 7: moving every later stop when one is dragged past a place that then closes (the finding on
the stop has a button that solves it), and keeping a booking on a day of the new dates it is not booked for
(it waits in Ideas and says so).

### What the real agent must do as the mock does

- Read budget, people and dates as facts about the trip before looking for a stop. New dates the traveler
  stated need an approval, and that proposal carries the stay's new estimate.
- With more people or nights, recount its own estimates only. Prices typed, quoted or paid stay.
- Plan the days it adds to its own draft, and leave time for the airport on the last one. Plan the first day from
  the hour the flight lands.
- When a day is long because of its rides, shorten the rides. Fewer stops alone do not help.
- Put a dish or place that was named in the plan under that name. Another one is no answer.
- Read a time off the plan when asked for one (“What time is my flight?”).
- Never change the plan when only asked a question. Answer it and offer the change as a button.
- When a name fits several stops, show them and carry out the first request with the one chosen. When it
  fits none, change nothing.
- Read hours by what they are for: “dinner at 8” and “makan malam jam 8” are at 20:00.
- Say in the title when a second city was left out. The mock plans one place per trip.
- Never report another change as if it were the one that was asked. Name the difference in the title.
- Say how many of the stops asked for were added, and why not all.

- Stay inside what was asked: a message about one stop or day changes only that. The contract does not
  enforce this yet; `Run.scope` carries it.
- Say so when it cannot do something, or when days are left without a plan, instead of reporting success.
- Never offer the same stop twice in a trip, and give stops hours that suit them.
- Leave a price the traveler typed alone and ask first.
- When only a country is named, ask where in it, and keep the days, people and budget said before.
- Match a stop by name only when one fits clearly better than the others; otherwise ask.
- After a declined change, look for another way on the same day before giving up.
- Give an added stop a place that causes no new problem. If the day has none, use another day and say so.
- Move a stop that no longer fits before putting it in Ideas, and never the ones paid or locked.
- Answer a question in words. A list of sources alone is no answer.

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
  - The main model's first chunk took 2.3–13.9 s, so 5.3 must send a server-written progress event.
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
- The mock pages the feed by 6 so its small fixtures need several pages; the contract allows 12.
- TypeScript stays on 6.0 because `typescript-eslint` does not support 7 yet.
- `pnpm secrets:scan` needs `gitleaks` on the machine.

## Next step

Eight design reviews of phases 1–3 in total, each followed by a round of fixes, as the user asked. Then a
full documentation update and a pull request to `main`. Phase 4 comes after that.

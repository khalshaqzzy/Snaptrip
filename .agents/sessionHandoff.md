# Session Handoff — Snaptrip

**Updated:** 28 December 2026 · **Branch:** `feat/new-trip-and-motion`, on top of
`feat/web-frontend` (pull request 1 to `main`, open), with a pull request of its own to `main` · **Scope of session:**
the start of a trip, Koper's states and motion, on the mock provider, and five rounds of design review (passes 9 to 13)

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

Nothing is deployed. There is no database schema, real OAuth or CI workflow. All screens run on the mock.
They were checked by eye in headless Chromium at 1440, 1024, 768, 390 and 360 px.

## Verification (28 December 2026)

- `pnpm verify`: all 10 checks pass, 494 unit tests.
- `pnpm test:e2e`: 21 pass, 1 skipped (keyboard test on the phone size). Journeys 1–4, a new trip filled in as a guest, and recovery from
  failed saves, expired sessions, lost connections and a visit to a booking site, at 1440 and 390 px, with axe (WCAG 2.2 A and AA) on each main screen. Google Maps is blocked there; the map was checked by
  eye.

## Where things are written down

- What the API and the agent must do for the app to keep working: `docs/api-and-agent-notes.md`. Read it before
  Phases 4 to 7.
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

1. Merge pull request 1 first, with a merge commit, then the pull request of this branch. A squash of the first one would
   leave its commits in the second. This branch adds `setup` to `trips.create` and to the `plan_prompt` intent, so Phase 4
   should start after both. `docs/design/reviews.md` lists what not to reopen.
2. Start Phase 4 with 4.1 (migrations) and 4.3 (trips, `applyOps`, undo). 4.2 waits for the OAuth client above.
3. Fourteen of the 26 curated trips are still to be written (content ledger in `implementationPhases.md`).

Known limits of the mock, to expect when the real providers replace it: prices, places and travel times are made up,
the agent understands a fixed set of requests, and data lives in one browser tab and is gone when it closes.

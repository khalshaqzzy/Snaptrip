# Session Handoff — Snaptrip

**Updated:** 27 December 2026 · **Branch:** `main` · **Scope of session:** Phase 0 only

## State

| Area | In source | Tests pass | Live check |
| --- | --- | --- | --- |
| 0.1 Workspace and tooling | yes | yes | — |
| 0.2 Contracts and SSE codec | yes | yes | — |
| 0.3 Shared engines | yes | yes | — |
| 0.4 Provider contract, mock, 15 scenarios | yes | yes (mock only) | — |
| 0.5 Spikes and Google Cloud | yes | — | Vertex AI, Kiwi and Maps checked; OTA links not |

Nothing is deployed. There is no UI, database schema, OAuth or CI workflow yet.

## Verification (27 December 2026)

- `pnpm verify`: all 10 checks pass (format, lint, 156 unit tests, build, typecheck, compiled API
  import, web bundle, compose config, Gitleaks, whitespace).
- `pnpm test:integration` on `postgres:17-alpine`: 2 pass.
- Undo property tests passed once at 5,000 runs each; the suite uses 400.
- Six deliberate defects were each caught by the suite.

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

Phase 1.1: write `docs/design/DESIGN.md` and agree on it with the user before building screens.

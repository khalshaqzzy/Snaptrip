# Snaptrip

An AI-first trip planner where the traveler and an assistant edit the same living trip: schedule,
transport, budget and bookings.

The web app runs on its API: sign-in, trips, edits, undo and proposals, the assistant ([how it works](docs/adr/0009-agent-loop.md)),
fares, maps, booking files, Explore, copies and publishing. Containerization, Caddy 2 edge parity, GCP VM provisioning, and GitHub Actions CI/CD ([ADR 0013](docs/adr/0013-production-containers-and-cicd.md)) are configured for `https://snaptrip.site`.

## Setup

Needs Node.js 22, pnpm 11, Docker and [gitleaks](https://github.com/gitleaks/gitleaks).

```sh
pnpm install
cp .env.example .env && chmod 600 .env   # fill it in to use the real services
pnpm verify                              # format, lint, types, tests, build, secret scan
```

Database tests:

```sh
pnpm db:wait && pnpm db:test:reset && pnpm db:test:migrate && pnpm test:integration
pnpm db:down
```

Run the app at http://localhost:5173 on the API and its database, with the services of `.env`:

```sh
pnpm db:wait && pnpm db:migrate && pnpm seed:import && pnpm dev
```

`seed:import` brings the curated trips of `content` into the database. Run it again after changing them. Signing in needs a Google
OAuth client, the assistant and booking files a Google Cloud Vertex AI project and credentials (ADC or service account), places and routes a Maps key. What has no key says so and the rest works.

The app alone, on made-up data in the browser: `pnpm dev:mock`.

The four main journeys in a real browser at laptop and phone size, with accessibility checks, on made-up data and on the API with
replaced services (needs the test database above, and once `pnpm --filter @snaptrip/web exec playwright install chromium`):

```sh
pnpm test:e2e
```

To try the booking file check, drop a file from `content/samples` on a trip. `node scripts/samples.mjs`
makes them again.

## Layout

| Path | Contents |
| --- | --- |
| `packages/shared` | Trip schemas, `applyOps`, undo, budget, diagnostics, stream codec, endpoint contracts |
| `apps/web` | Vite + React app, data provider and mock |
| `apps/api` | NestJS API and SQL migrations ([structure](docs/adr/0008-api-structure-and-storage.md)) |
| `content` | Curated trips, their photos and sample booking files |
| `deploy` | Non-root `api`/`edge` Dockerfiles, Caddy 2 edge config, remote Compose stack, VM bootstrap/deploy/rollback/smoke scripts, and `verify-local-stack.sh` |
| `.github/workflows` | CI (`ci.yml`) and automatic production deploy on `main` (`deploy.yml`) |
| `scripts/spikes` | Opt-in checks against live providers |
| `docs` | The design (`design`), decisions (`adr`), provider findings (`spikes`), reviews of the [backend](docs/backend-reviews.md) and of the [connection](docs/integration.md), [what the API must do](docs/api-and-agent-notes.md) |

# Snaptrip

An AI-first trip planner where the traveler and an assistant edit the same living trip: schedule,
transport, budget and bookings.

The shared trip engine, the data contracts and the whole user interface are in place. The interface runs
on a mock data provider in the browser. The API has its database, sign-in, trips, edits, undo and proposals,
the assistant ([how it works](docs/adr/0009-agent-loop.md)), fares, maps, booking files, Explore, copies and publishing. The two are
not connected yet.

## Setup

Needs Node.js 22, pnpm 11, Docker and [gitleaks](https://github.com/gitleaks/gitleaks).

```sh
pnpm install
cp .env.example .env && chmod 600 .env   # optional: only the API and live provider checks need real values
pnpm verify                              # format, lint, types, tests, build, secret scan
```

Database tests:

```sh
pnpm db:wait && pnpm db:test:reset && pnpm db:test:migrate && pnpm test:integration
pnpm db:down
```

Run the API at http://127.0.0.1:3000 (sign-in needs a Google OAuth client in `.env`):

```sh
pnpm db:wait && pnpm db:migrate && pnpm seed:import && pnpm start:api
```

`seed:import` builds the API and brings the curated trips of `content` into the database. Run it again after changing them.

Run the app on the mock provider at http://localhost:5173:

```sh
pnpm --filter @snaptrip/shared build && pnpm --filter @snaptrip/web dev
```

The four main journeys in a real browser, at laptop and phone size, with accessibility checks (once:
`pnpm --filter @snaptrip/web exec playwright install chromium`):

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
| `scripts/spikes` | Opt-in checks against live providers |
| `docs` | The design (`design`), decisions (`adr`), provider findings (`spikes`), [reviews of the backend](docs/backend-reviews.md) and [what the API must do](docs/api-and-agent-notes.md) |

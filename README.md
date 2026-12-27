# Snaptrip

An AI-first trip planner where the traveler and an assistant edit the same living trip: schedule,
transport, budget and bookings.

The shared trip engine, data contracts and a mock data provider are in place. The user interface,
API and database are not built yet.

## Setup

Needs Node.js 22, pnpm 11, Docker and [gitleaks](https://github.com/gitleaks/gitleaks).

```sh
pnpm install
cp .env.example .env && chmod 600 .env   # optional: only live provider checks need real values
pnpm verify                              # format, lint, types, tests, build, secret scan
```

Database tests:

```sh
pnpm db:wait && pnpm db:test:reset && pnpm db:test:migrate && pnpm test:integration
pnpm db:down
```

`pnpm --filter @snaptrip/shared build && pnpm --filter @snaptrip/web dev` serves a placeholder page
backed by the mock provider at http://localhost:5173.

## Layout

| Path | Contents |
| --- | --- |
| `packages/shared` | Trip schemas, `applyOps`, undo, budget, diagnostics, stream codec, endpoint contracts |
| `apps/web` | Vite + React app, data provider and mock |
| `apps/api` | NestJS API (health check only) and SQL migrations |
| `scripts/spikes` | Opt-in checks against live providers |
| `docs` | Decisions (`adr`) and provider findings (`spikes`) |

AI assistance is recorded in [AI_USAGE.md](AI_USAGE.md).

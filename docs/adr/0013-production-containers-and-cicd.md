# ADR 0013: Production Container Topology, Edge Isolation, and CI/CD Pipeline

- **Status:** Accepted
- **Date:** 29 December 2026

## Context

Snaptrip must run reliably on a single Compute Engine VM with automatic HTTPS, zero-downtime-style safe migrations, strict separation between public and private media volumes, unbuffered SSE streaming for the AI agent, and automated deployments triggered on merge to `main`.

## Decision

### 1. Container Architecture (`deploy/docker/`, `deploy/compose/docker-compose.remote.yml`)

- **`api` image (`deploy/docker/api/Dockerfile`):** 3-stage `node:22.20-bookworm-slim` build (`builder` compiles `@snaptrip/shared` and `@snaptrip/api`; `prod-deps` runs `pnpm install --frozen-lockfile --prod --filter @snaptrip/api...`; `runtime` copies compiled outputs, migrations, seed scripts, curated content, and production `node_modules`). Runs as non-root `uid 10001` (`snaptrip`) with `HOST=0.0.0.0` and `NODE_ENV=production`. Symlinks `/app/apps/api/node_modules/pg` into `/app/node_modules/pg` so ESM `scripts/db.mjs` resolves `pg` cleanly in one-shot migrations.
- **`edge` image (`deploy/docker/edge/Dockerfile`):** 2-stage build (`node:22.20-bookworm-slim` builds the Vite SPA with `VITE_DATA_PROVIDER=http`, build-time `VITE_GOOGLE_MAPS_BROWSER_API_KEY` and `VITE_GOOGLE_MAPS_MAP_ID`, and runs `scripts/check-web-bundle.mjs`; `caddy:2.9-alpine` serves static assets as non-root `uid 10002` using `cap_net_bind_service=+ep`).
- **Two-Network & Two-Volume Isolation:**
  - `data` network (`internal: true`): connects `postgres:17-alpine` (zero host ports), one-shot `migrate`/`seed` (`--profile operations`), and `api`.
  - `edge` network: connects `edge` (Caddy 2) and `api`.
  - `uploads_public`: mounted `rw` to `api` (and `seed`) and `ro` to `edge` at `/var/www/uploads`.
  - `uploads_private`: mounted `rw` **only** to `api` (never mounted to `edge`).

### 2. Caddy 2 Edge Rules (`deploy/caddy/Caddyfile`)

- Automatic Let's Encrypt TLS on `snaptrip.site` with `www.snaptrip.site` → `https://snaptrip.site` 301 redirect.
- Loopback-only health listener on `http://127.0.0.1:8080/healthz` for Docker healthchecks.
- `/api/*`: proxied to `api:3000` with `flush_interval -1` and compression disabled so SSE events stream without buffering.
- `/uploads/seed/*`: served with `Cache-Control: public, max-age=31536000, immutable`; missing files return explicit `404`.
- `/uploads/stories/*`: served with `Cache-Control: no-store` so story unpublish revocations take effect immediately; missing files return explicit `404`.
- Any other `/uploads/*`: explicit `404` (never falls through to SPA `try_files`).
- Hardened security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS, CSP permitting Google Maps JS, Google OAuth, and `blob:` PDF workers; `Server` header stripped).

### 3. Single-VM Hosting & Bootstrap (`deploy/scripts/bootstrap-vm.sh`)

- Compute Engine `e2-standard-2` (2 vCPU, 8 GB RAM), 80 GB `pd-balanced` SSD, Ubuntu 22.04 LTS, `asia-southeast2-a`, reserved static external IP, firewall allowing only `80/tcp`, `443/tcp`, and SSH.
- Attached least-privilege service account (`roles/aiplatform.user`) for Vertex AI ADC.
- Bootstrap installs Docker Engine + Compose plugin, 2 GB swapfile, `ufw`, `fail2ban`, hardened key-only SSH for dedicated `deploy` user, and `/opt/snaptrip/production/{releases,shared,backups,incoming}`.

### 4. CI/CD Pipeline (`.github/workflows/ci.yml`, `.github/workflows/deploy.yml`)

- **CI (`ci.yml`):** runs on `pull_request` and `push` to `main` with jobs `quality`, `database-integration` (Postgres 17), `secret-scan` (Gitleaks full history), `deployment-quality` (Compose validation + `shellcheck`), `containers` (`deploy/tests/verify-local-stack.sh`), advisory `dependency-security` (`pnpm audit`), and `release-gate`.
- **CD (`deploy.yml`):** triggers automatically when `CI` succeeds on `main` (plus `workflow_dispatch`). Verifies anti-stale SHA against `origin/main`, renders and validates `.env` from GitHub Environment `production` (`umask 077`), packages exact commit via `git archive` + `sha256sum`, transfers over SSH with pinned host keys (`StrictHostKeyChecking=yes`), executes `remote-deploy.sh` under `flock` (pre-migration `pg_dump`, build, one-shot `migrate` + `seed`, `up -d --wait`, `/api/ready` SHA check, automatic rollback on failure), runs external `smoke-check.sh`, and shreds runner secrets (`if: always()`).

## Rationale

- A single VM with Docker Compose and Caddy 2 minimizes operational overhead and cost while providing automatic TLS, strong container isolation, and repeatable local parity (`verify-local-stack.sh`).
- Building `edge` with `VITE_*` args on the VM during release ensures the browser key is never committed to Git while staying in sync with GitHub Environment `production`.
- Running `pg_dump` before every migration and retaining the last 5 releases enables instant recovery via `remote-rollback.sh`.

## Alternatives Considered

- **Managed Kubernetes / Cloud Run + Cloud SQL:** higher monthly cost, more moving parts for SSE + local volume media isolation, and harder to reproduce identically locally.
- **Serving `/uploads` from Express in production:** slower and couples static file serving with API event-loop load.

## Consequences

- Merging to `main` automatically deploys to production once `CI` passes; do not merge to `main` during live demos.
- `remote-deploy.sh` builds Docker images on the VM (~1–2 min with warm cache), using the 8 GB RAM and 80 GB SSD comfortably.

## Validation Plan

- `deploy/tests/verify-local-stack.sh` verifies all container, non-root, caching, `404`, `uploads_private` isolation, `sharp` writeability, and volume persistence invariants locally and in CI.
- `deploy/scripts/smoke-check.sh` verifies live HTTPS redirect, `/api/ready` `RELEASE_SHA`, `/api/feed`, `/api/stories/:slug`, missing `/uploads/*` `404`, and security headers after every production deploy.

## Risks

- A broken migration that drops/rewrites data cannot be undone by image rollback alone; pre-migration `pg_dump` backups mitigate this, and all migrations remain forward-only and backward-compatible.

## Follow-Up Work

- Monitor disk usage of Docker build cache and `/opt/snaptrip/production/backups/` periodically; `remote-deploy.sh` prunes releases beyond 5, backups beyond 14, and images older than 72 hours.

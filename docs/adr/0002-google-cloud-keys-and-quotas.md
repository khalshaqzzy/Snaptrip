# ADR 0002: Separate Google Cloud project, keys and quotas

- **Status:** Accepted (development and production)
- **Date:** 27 December 2026 (updated 29 December 2026 with production key provisioning)

> Vertex AI is back in active use for all model workloads ([ADR 0012](0012-vertex-gemini-3-8-flash.md)), so the `roles/aiplatform.user` service account and ADC setup described here apply in both development and production.

## Context

Snaptrip needs Vertex AI and three Google Maps Platform services (Maps JavaScript API, Places API New, and Routes API). The repository is public, the browser key is embedded in the client bundle and visible to every visitor, and the billing account also pays for unrelated live systems.

## Decision

Snaptrip uses a dedicated Google Cloud project with strictly separated development and production credentials, each scoped to the minimum required APIs, callers, and IAM roles.

### Credential Matrix & Permissions

| Environment | Credential | Mechanism | Allowed APIs / IAM Roles | Caller Restriction | Storage |
| --- | --- | --- | --- | --- | --- |
| **Development** | `snaptrip-dev-browser-maps` | API key (`gcloud services api-keys create`) | `maps-backend.googleapis.com` | HTTP referrers: `http://localhost:5173/*`, `http://127.0.0.1:5173/*`, `http://localhost:4173/*` | Local gitignored `.env` (`0600`) |
| **Development** | `snaptrip-dev-server-maps` | API key (`gcloud services api-keys create`) | `places.googleapis.com`, `routes.googleapis.com` | None (dynamic dev IPs); bounded by daily quotas | Local gitignored `.env` (`0600`) |
| **Development** | `snaptrip-api-dev` | Service account + JSON key | `roles/aiplatform.user` | Local `GOOGLE_APPLICATION_CREDENTIALS` | Outside repository (`0600`) |
| **Production** | `snaptrip-prod-browser-maps` | API key (`gcloud services api-keys create`) | `maps-backend.googleapis.com` | HTTP referrers: `https://snaptrip.site/*`, `https://www.snaptrip.site/*` | GitHub Environment `production` secret + local gitignored `.secrets/production/production.env` (`0600`) |
| **Production** | `snaptrip-prod-server-maps` | API key (`gcloud services api-keys create`) | `places.googleapis.com`, `routes.googleapis.com` | Server IP restriction: static external IP of the production VM (`/32`) | GitHub Environment `production` secret + local gitignored `.secrets/production/production.env` (`0600`) |
| **Production** | `snaptrip-api-prod` | Attached Compute Engine Service Account (ADC) | `roles/aiplatform.user` only | Attached directly to the production VM; no static JSON key file on disk or in CI | GCE VM metadata server (`GOOGLE_APPLICATION_CREDENTIALS` left unset) |
| **Both** | Google OAuth 2.0 Web Client | Cloud Console OAuth 2.0 Client | OpenID / `email` / `profile` | Authorized JS origins & redirect URIs (`localhost:5173` and `https://snaptrip.site`) | GitHub Environment `production` secrets + local `.env` / `.secrets/production/production.env` (`0600`) |

### Generation Commands (Reproducible via `gcloud` CLI)

1. **Production Browser Maps JS key** (baked into Vite at `edge` Docker image build time):
   ```bash
   gcloud services api-keys create \
     --display-name="snaptrip-prod-browser-maps" \
     --api-target=service=maps-backend.googleapis.com \
     --allowed-referrers="https://snaptrip.site/*,https://www.snaptrip.site/*"
   ```
2. **Production Server Maps key** (injected into `api` container at runtime only):
   ```bash
   gcloud services api-keys create \
     --display-name="snaptrip-prod-server-maps" \
     --api-target=service=places.googleapis.com \
     --api-target=service=routes.googleapis.com \
     --allowed-ips="<STATIC_VM_IP>"
   ```
3. **Production Vertex AI Service Account** (attached to VM; zero static JSON key):
   ```bash
   gcloud iam service-accounts create snaptrip-api-prod \
     --display-name="Snaptrip API (production)"
   gcloud projects add-iam-policy-binding "<PROJECT_ID>" \
     --member="serviceAccount:snaptrip-api-prod@<PROJECT_ID>.iam.gserviceaccount.com" \
     --role="roles/aiplatform.user"
   ```
4. **Google OAuth 2.0 Web Client:** Cannot be created via `gcloud` CLI; managed in Google Cloud Console under *APIs & Services → Credentials* and *OAuth consent screen* (published to Production so external users can sign in).

## Rationale

- Separating browser and server keys guarantees that the public client bundle can never call paid Places/Routes REST endpoints.
- Restricting the production server key to the VM's static external IP prevents abuse even if the key were leaked.
- Attaching `snaptrip-api-prod` directly to the Compute Engine VM lets `google-auth-library` obtain short-lived tokens via GCE ADC metadata without storing or rotating long-lived service account private key JSON files in GitHub Secrets or on disk.
- Billing alerts arrive late and stop nothing, so hard daily quotas in Cloud Console plus application-level counters (`core/usage.ts`, `AI_DAILY_LIMIT_USD`) remain the primary cost guardrails.

## Alternatives considered

- **Reuse an unrelated project:** rejected; it runs unrelated production workloads.
- **One key for browser and server:** rejected; a visible browser key could then call paid server APIs.
- **Static JSON service account key in production:** rejected; unnecessary when running on a Compute Engine VM that supports attached service accounts and short-lived ADC tokens.

## Implementation details

Requests per day: Text Search 2,000, Place Details 1,000, Autocomplete 1,000, Nearby Search 150, Place Photos 100, Routes 1,000, Route Matrix 100, map loads 2,000. The API also counts calls per month (`core/usage.ts`): 10,000 text searches, 3,000 details with opening hours, 15,000 other details, 15,000 routes, and 2,000 routes for two-wheelers. A Cloud Billing budget alert of IDR 400,000 per month fires at 50%, 90%, and 100%. Vertex AI spending is capped in application code via `AI_DAILY_LIMIT_USD`.

## Consequences

- Heavy testing or traffic can hit a daily quota; the application degrades gracefully without crashing.
- If the production VM's static IP ever changes, `snaptrip-prod-server-maps` IP restrictions must be updated to match.
- Local backups of production credentials live strictly in gitignored `.secrets/production/` (`0700`/`0600`) and are never committed.

## Validation plan

- Verify key restrictions via `gcloud services api-keys list` (`apiTargets`, `browserKeyRestrictions`, `serverKeyRestrictions`).
- Verify `api` container obtains Vertex AI tokens via attached VM service account ADC without `GOOGLE_APPLICATION_CREDENTIALS`.
- Verify `pnpm secrets:scan` (Gitleaks) passes with zero findings across history and working tree.

## Risks

- The development server key has no IP restriction because developer IPs change; it remains bounded by daily quotas.
- Google OAuth consent screen must remain in Production status for external users to sign in.

## Follow-up work

- Rotate `SESSION_SECRET` or API keys if any credential is ever suspected of exposure, updating both GitHub Environment `production` and `.secrets/production/production.env`.

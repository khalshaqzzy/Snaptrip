# ADR 0002: Separate Google Cloud project, keys and quotas

- **Status:** Accepted for development
- **Date:** 27 December 2026

> Vertex AI is back in active use for all model workloads ([ADR 0012](0012-vertex-gemini-3-8-flash.md)), so the `roles/aiplatform.user` service account and ADC setup described here apply again.

## Context

Snaptrip needs Vertex AI and three Google Maps services. The repository is public, the browser key is
visible to every visitor, and the available billing account also pays for unrelated live systems.

## Decision

Development uses its own Google Cloud project with two API keys and one service account.

| Credential | Allowed use |
| --- | --- |
| Browser key | Maps JavaScript API, from local development origins only |
| Server key | Places API (New) and Routes API |
| Service account | `roles/aiplatform.user` only |

Real values live in an ignored `.env` with mode `0600`. The service account key stays outside the
repository.

## Rationale

A separate project keeps quotas, keys and permissions away from other systems and is easy to delete.
Billing alerts arrive late and stop nothing, so daily quotas are the real limit.

## Alternatives considered

- **Reuse the existing project:** rejected; it runs unrelated production workloads.
- **One key for everything:** rejected; a visible key could then call paid server APIs.
- **Personal credentials for Vertex AI:** rejected; the API needs an identity it can use on a server.

## Implementation details

Requests per day: Text Search 2,000, Place Details 1,000, Autocomplete 1,000, Nearby Search 150, Place
Photos 100, Routes 1,000, Route Matrix 100, map loads 2,000. The first limits (300 for most) were used up
by about a dozen new plans, and the owner accepted paying for more on 29 December 2026. The API also
counts calls per month (`core/usage.ts`): 10,000 text searches, 3,000 details with opening hours, 15,000
other details, 15,000 routes and 2,000 routes for two-wheelers. Beyond the free part of each, a month at
all of these limits costs a few hundred US dollars at most. A budget of IDR 400,000 per month alerts at
50, 90 and 100 percent.

## Consequences

- Heavy local testing can hit a daily limit; the app must then degrade as designed.
- Vertex AI has no daily cap here, so the API must enforce its own spending limit.

## Validation plan

Calls with the wrong key were confirmed to be refused, and effective quotas were read back.

## Risks

The server key has no IP restriction because development addresses change. A leaked key could use the
daily quota until it is revoked. The service account key does not expire.

## Follow-up work

Create separate production keys, restrict the server key to the server's static IP address, and use
the attached service account instead of a key file where possible.

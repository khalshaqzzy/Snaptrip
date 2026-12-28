# ADR 0002: Separate Google Cloud project, keys and quotas

- **Status:** Accepted for development
- **Date:** 27 December 2026

> Vertex AI is no longer used, so the service account and its key are not needed any more
> ([ADR 0011](0011-one-model-provider.md)). What is said about Maps still holds.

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

Requests per day: Text Search 300, Place Details 300, Autocomplete 300, Nearby Search 150, Place
Photos 100, Routes 300, Route Matrix 100, map loads 500. A budget of IDR 400,000 per month alerts at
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

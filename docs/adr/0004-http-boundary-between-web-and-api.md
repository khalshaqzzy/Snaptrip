# ADR 0004: HTTP boundary between the web app and the API

- **Status:** Accepted; the contract changes it names are in source, the API is not built yet
- **Date:** 28 December 2026

## Context

The web app was finished on a mock provider. Every screen reads and writes through
`SnaptripDataProvider`, whose methods are generated from `EndpointRegistry` in `packages/shared`. The API
has to replace the mock without changes to the screens. Types alone do not settle that: the screens also
depend on which outcomes are results and which are errors, on the wording of errors, on how files and
streams travel, and on what a repeated request does.

## Decision

1. `EndpointRegistry` is the wire contract. Method, path, access, input and output come from it, on both
   sides. A path written in another document gives way to the registry.
2. The API is served from the same origin as the web app, under `/api`, with an HttpOnly session cookie. There
   is no CORS and no token in browser storage.
3. An outcome that a screen can act on is a **result with status 200**. Only a request that could not be carried out is
   an **error**, with a body that matches `ApiErrorSchema`.
4. `ApiError.message` is written for the traveler, because the web app shows it as it is.
5. Every request that creates something carries an id made by the browser, and repeating it returns the first
   outcome.
6. The provider contract suite is the gate. The API replaces the mock when the same suite passes over HTTP.

## Rationale

- One registry cannot drift between a client and a server that both import it.
- A conflict carries the current trip and the fields in question. As an HTTP error it would need a second format and
  would be caught by the code that retries.
- Same origin makes the cookie safe with `SameSite=Lax`, and lets `<img>` load private draft photos without extra
  code.
- Mobile connections lose responses, not only requests. Without an id, a retry makes a second trip or is refused
  because the first one is already running.

## Alternatives considered

- **OpenAPI with a generated client:** rejected; the Zod schemas already give both sides types and validation.
- **HTTP status codes for conflicts and approvals (409, 202):** rejected for the reason above.
- **JSON with base64 for files:** rejected; a 10 MB file grows by a third and passes the JSON parser.
- **A separate API domain:** rejected; it needs CORS and `SameSite=None`, for no gain on one server.

## Implementation details

### Mapping a registry entry to HTTP

| Part of the input | Where it goes |
| --- | --- |
| Fields named in the path | Path, encoded |
| Other fields of `GET` and `DELETE` | Query. `null` and `undefined` are left out; the server turns a missing nullable field back into `null` |
| `feed.list` `filters` | Flat query fields (`destination`, `duration`, `budget`, `tag`, `sort`) |
| Other fields of `POST` | JSON body |
| `bytes` in `proofs.upload` and `photos.upload` | `multipart/form-data` with one file and `fileName` |

- `proofs.file` answers with the file itself. The client builds `{ mimeType, bytes }` from the content type and body.
- An endpoint whose output is `null`, such as `session.get` for a guest, answers 200 with `null`. A guest is not an
  error.
- Inputs and outputs are strict objects. The server strips internal columns before it answers, because one extra field
  makes the client reject the whole response.
- Limits: JSON 1 MB, files 10 MB plus the multipart overhead. A body that is too large answers with `VALIDATION`
  in the same error format, not with the default page of the framework or the proxy.

### Results and errors

| Case | Answer |
| --- | --- |
| Edit applied, already applied, in conflict, or refused by an engine rule | 200 with `MutationResult` |
| Approving a proposal that is stale or expired | 200 with the approval in that status and the current trip |
| Fares not available, cached or not needed | 200 with `status` |
| A file that cannot be read | 200 with a proof in status `failed` and its `failure` |
| A story being checked or refused | 200 with `Publication` |

| Code | HTTP | Use |
| --- | --- | --- |
| `VALIDATION` | 400 | The input breaks the schema or a rule of the request |
| `UNAUTHORIZED` | 401 | No session, or an expired one |
| `NOT_FOUND` | 404 | Missing, or it belongs to someone else. Also an operator endpoint for anyone else |
| `CONFLICT` | 409 | The state does not allow it: a run is active, a file was already confirmed |
| `STALE` | 409 | The reference is too old, such as a feed cursor |
| `GONE` | 410 | A story that was public, or an expired intent |
| `RATE_LIMITED` | 429 | Too many requests, with `retryAfterMs` |
| `UPSTREAM_DEGRADED` | 503 | A provider or the server itself failed and trying again can help |

The web app repeats a failed read twice for the last two codes and for unknown failures, and never for the others. A
schema failure names fields the traveler has never seen, so the server logs it and answers with a plain sentence.

### Idempotency

| Request | Key | Unique per |
| --- | --- | --- |
| `trips.create` | `clientMutationId` | user |
| `trips.applyOps`, `undoTurn`, `undoMutation`, `proofs.confirm`, `remix.restore` | `clientMutationId` | trip |
| `intents.claim` | `intentId` | intent |
| `approvals.approve`, `reject` | `approvalId` | approval |
| `runs.start`, `runs.stopAndSend`, `remix.start` | **to be added:** `clientRequestId` | trip, or user for `remix.start` |

Keys are stored with a unique constraint. `recentMutationIds` in the trip holds the last 50 only and is not enough on
its own. A repeated key returns the stored outcome, also when the trip has changed since.

### Routes outside the registry

The browser reaches these by address, not through the provider:

- `GET /api/auth/google/callback`
- the preview of a draft photo, whose address the API puts in `DraftPhoto.previewUrl`
- `GET /api/health` and `GET /api/ready`

### Writing requests from other sites

`SameSite=Lax` keeps the cookie off cross-site `POST` requests. State-changing requests also check that `Origin` is the
app's own.

## Consequences

- The HTTP client is small: `bindEndpoints` plus one function for requests and one for the stream.
- Three endpoints get a new required field before the API is built. The mock, the contract suite and the callers change
  with them.
- Web app and API must be released together, because strict schemas reject a newer or older shape.
- An open tab can run an older web app after a release. A response it cannot read shows the general error, and a reload
  solves it.

## Validation plan

- Run `describeProviderContract` against the API over HTTP, with external providers replaced.
- Add cases for a repeated `runs.start` and `remix.start`, for every error code, and for an upload over the limit.
- Check in a browser that a private draft photo loads for its owner and answers 404 for another account.

## Risks

- A framework error page (413, 502 from the proxy, an unhandled exception) is not `ApiError`. The client must read it as
  an unknown failure and not try to show it.
- Validating a large trip on every response costs time on slow phones. Measure before removing it.

## Follow-up work

- Carry `retryAfterMs` in `SnaptripError`; it is dropped today, and the web app waits its own short time.
- Decide in one place what an expired session does to the page that is open.

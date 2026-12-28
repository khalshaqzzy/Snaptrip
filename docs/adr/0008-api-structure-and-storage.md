# ADR 0008: Structure and storage of the API

- **Status:** Accepted
- **Date:** 28 December 2026

## Context

[ADR 0004](0004-http-boundary-between-web-and-api.md) fixes what travels between the web app and the API, and
[ADR 0005](0005-run-lifecycle-and-persistence.md) what a run guarantees. This record settles how the API is built: how the
registry becomes routes, how a trip is stored and locked, how sign-in is kept safe, and what the database may hold.

## Decision

1. **Routes come from `EndpointRegistry`.** One table, `src/http/handlers.ts`, maps each endpoint to a service. The compiler
   refuses a missing endpoint and a wrong shape; the router checks input and output with the registry's schemas at run time.
2. **NestJS wires classes by factory.** `provide(Class, ...dependencies)` names them, so nothing depends on decorator metadata.
   Controllers exist only for the addresses outside the registry: the sign-in callback, the event stream and health.
3. **A trip is one row** with its document, its version and, for a copy, where it came from. An operation log keeps what undo needs.
4. **Every change takes the row of the trip first**, in a transaction that never waits for a provider or a model.
5. **Work that follows a change starts after the commit**: announcing an event, starting a run.
6. **The database holds hashes of secrets**, never a session token, an OAuth state or an email address.

## Rationale

- A controller per endpoint would repeat 60 paths and shapes that the registry has already.
- The engine works on whole documents. Splitting stops and bookings into tables would need a second model that has to agree with it.
  Nothing searches inside a trip.
- One lock per trip gives edits, runs, approvals and undo the same order everywhere, so they cannot block each other in a circle.

## Alternatives considered

- **`jsonb` for documents:** rejected. It changes the order of keys, and nothing is queried inside a document. `json` keeps it.
- **Tables for offers:** rejected. Fares belong to the trip they were searched for, and the engine drops old ones.
- **Optimistic locking with retries:** rejected; the engine already rebases edits, so a short wait is simpler.
- **Stateless signed sessions:** rejected; signing out has to end a session on the server.
- **An ORM:** rejected; Kysely gives typed SQL and leaves the statements visible.

## Implementation details

### Requests

- `src/http/router.ts` puts path, query, body and file together, checks access before input, and answers every error as `ApiError`
  with a sentence for the traveler. Names of fields go to the log only.
- Writes are refused when `Origin` or `Sec-Fetch-Site` names another site.
- Limits are counted in memory per person, or per address for a guest. Addresses are neither stored nor logged.
- A log line has ids, codes, counts and times. An unexpected error is logged by its kind and place, without its message, because drivers
  and providers put data into messages.

### Sign-in

- Authorization code with PKCE. The state is stored as a hash for 15 minutes together with the page to return to and the unfinished request.
- A cookie ties the callback to the browser that left, so nobody can be signed in to another person's account by a link.
- A callback that arrives twice, even at the same moment, does its work once and leads to the same page.
- The session cookie is signed, `HttpOnly` and `SameSite=Lax`, and carries the `__Host-` prefix over HTTPS. It lasts 30 days.
- Operators are named by address in the configuration and recognised by a keyed hash of the verified address.

### Storage

| Table | Holds |
| --- | --- |
| `users`, `sessions`, `oauth_states`, `pending_intents` | Accounts and sign-in |
| `trips`, `trip_ops`, `bookings` | The document, its log, and an index of bookings that is rebuilt with it |
| `agent_runs`, `run_events`, `approvals` | Conversations and proposals |
| `booking_documents`, `draft_photos`, `handoff_checks` | What belongs to a trip beside the plan |
| `stories`, `feed_entries`, `saves`, `story_reports`, `publications` | What is public, and its state |
| `place_coords_cache`, `kiwi_cache`, `sku_usage_counters`, `ai_spend` | Caches and limits |

- Ids of stops and bookings are made by the browser, so they are unique only within a trip.
- A unique index allows one active run per trip. Request ids are unique per trip, or per person for a new trip.
- A trip holds at most 400 stops, 400 bookings and a million characters, because each edit reads and writes all of it.
- `stories.trip_id` has no automatic rule on delete: deleting a trip without taking its story offline fails.
- A story that was taken down loses its content but keeps its row, so its address keeps answering `GONE`.
- Migrations only go forward. `GET /api/ready` compares their checksums with the files of the release.

## Consequences

- One process serves the app. Limits, the work at hand and readers of a stream live in its memory; a second process needs a shared store.
- A large trip is read and written whole. Sizes stay in the tens of kilobytes.
- A server without a database starts, reports that it is not ready and recovers its runs once the database is back.

## Validation plan

- Integration tests run against PostgreSQL 17 through the real HTTP client of the web app: simultaneous edits, callbacks, claims and
  messages, stop, restart, stale proposals, and access of another person.
- The provider contract suite runs over HTTP with replaced outside services.

## Risks

- Strict output schemas turn a mistake into a refused answer. The contract suite over HTTP has to cover every endpoint for that reason.
- Changing `SESSION_SECRET` signs everybody out and forgets who is an operator until the next sign-in.

## Follow-up work

- Decide how long the operation log and the events of old runs are kept.

# ADR 0003: Edit queue in the browser and replayable agent runs

- **Status:** Accepted for the web app; the API side is not built yet
- **Date:** 27 December 2026

## Context

A traveler edits a trip while an agent may be editing it too, often on a phone with a poor connection.
An edit must show at once, survive a reload or an expired session, and never conflict with another
edit from the same tab. A conversation with the agent must look the same after a reload, in a second
tab, or after the connection drops.

## Decision

1. The page shows the last saved trip plus a queue of unsent edits, replayed with `applyOps`. The
   queue is sent one edit at a time, and each response becomes the new saved trip.
2. Every agent run is a numbered list of events kept on the server. The browser builds the
   conversation only from those events.

## Rationale

- The replay uses the same engine as the server, so there is no separate optimistic state to undo.
- One edit in flight means each edit is based on the version that the previous one produced.
- A conversation built by one pure function from stored events cannot differ between a live view and
  a reload.

## Alternatives considered

- **Optimistic cache updates with rollback:** rejected; two quick edits followed by one failure leave
  the cache in a state that neither side produced.
- **Sending edits in parallel:** rejected; a tab would conflict with its own earlier edit.
- **Storing the finished conversation as messages:** rejected; it needs a second format and loses the
  progress of a run that is still working.

## Implementation details

- Unsent edits live in `sessionStorage` per trip and are sent again on load, on reconnect and after
  signing in. The edit id is the `clientMutationId`, so a repeated send is a `duplicate`.
- An older response never replaces a newer trip in the cache.
- Days added by an unsent edit get temporary ids. When the server answers, they are matched by date
  and renamed in the rest of the queue.
- A conflict stops the queue until the traveler picks a version.
- A message to the agent waits for the edit in flight, so the agent sees the plan on screen.
- `runs.events` takes `afterSeq`. A client reconnects from its last event and ignores repeats.
- Leaving the page closes the connection but does not stop the run. Only an explicit stop does.

## Consequences

- The API must store run events, replay them in order, and keep each `seq` stable.
- `applyOps` calls must be idempotent by `clientMutationId`.
- Stored events may not contain Google Places or Routes content. Receipts are stored without travel
  times, and the browser adds the live part.

## Validation plan

Unit tests cover the reducer that turns events into a conversation. Browser tests cover a failed save
followed by a retry, an expired session, a reload during a run, and a dropped connection. The provider
contract suite must pass against the real API before it replaces the mock.

## Risks

- `sessionStorage` is lost when the tab closes, so the page warns before closing with unsent edits.
- Long conversations replay many events. The page loads the latest ten runs first.

## Follow-up work

Store run events in PostgreSQL and test reconnecting through the production proxy. What the server must
guarantee about runs is in [ADR 0005](0005-run-lifecycle-and-persistence.md).

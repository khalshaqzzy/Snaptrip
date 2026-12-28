# ADR 0005: Lifecycle and persistence of agent runs

- **Status:** Accepted; the contract changes it names are in source, the API is not built yet
- **Date:** 28 December 2026

## Context

[ADR 0003](0003-edit-queue-and-replayable-runs.md) decides that a conversation is built only from the stored events of its
runs. This record settles what the server must guarantee about those events, so that a live view, a reload, a second
tab and a restarted server all end in the same place. The web app depends on more than the event types:

- It loads the last ten runs by reading each of their streams to the end, all at once.
- It treats a stream that ends without a terminal event as a lost connection and tries again, six times over about 32
  seconds. A trip page that was reloaded waits for that.
- It refetches the trip as soon as it hears of a change, and compares the version in the event with the one it gets.
- It answers proposals and undoes turns long after the run has ended.

## Decision

1. **Every run ends with exactly one terminal event**, `run.finished` or `run.error`, whatever ended it. The status of the
   run, `endedAt` and that event are written in one transaction.
2. **A change is committed before it is announced.** `ops.applied`, `approval.requested` and `flight_offers` are written in
   the transaction that stores the change, and sent after it.
3. **Event numbers start at 1 and have no gaps.** A heartbeat is not stored and is sent as an SSE comment, without a
   number.
4. **One active run per trip** is enforced by the database, not by a check before the insert.
5. **A run belongs to the server.** A closed connection, a second reader or a reload does not affect it. Only stop, delete, a
   limit or a restart does.
6. **Undoing a turn is stored on its run**, so a reload does not offer it again.

## Rationale

- A finished run without a terminal event would keep the trip page of a returning traveler on its outline for more than a
  minute, because each of the three attempts reads the stream to its last retry.
- An event that arrives before its commit makes the browser fetch the old trip and show changes that are not there.
- The contract suite checks that numbers are consecutive. Stored heartbeats would add a row every eight seconds and be
  replayed for nothing.
- Two tabs can send a message in the same moment. A unique index decides that without a lock in the application.

## Alternatives considered

- **Storing heartbeats as events:** possible with the present schema, rejected for the volume. The event type stays in the
  schema for the mock and is ignored by the page.
- **An event bus such as Redis:** rejected; one API process serves all streams, and PostgreSQL holds the events. This
  needs another look with a second process.
- **WebSocket:** rejected; the stream goes one way, and SSE reconnects through any proxy.
- **Stopping the run when nobody listens:** rejected; the page says that the traveler can leave.

## Implementation details

### States

| From | Event | To |
| --- | --- | --- |
| — | `start`, `stopAndSend`, `resume`, `adapt`, `remix.start`, a claimed intent | `queued` or `running` |
| `running` | The agent is done, asked a question or staged a proposal | `completed` |
| `running` | Stop | `stopped` |
| `running` | The server restarted | `interrupted` |
| `running` | The provider failed, or a limit was reached | `failed`, with `run.error` |

- A question or a proposal does not keep a run open. The answer is a new message or an approval call.
- `stop` on a run that has ended returns it unchanged. The traveler can press Stop while the last event is on its way.
- `stopAndSend` stops, waits until that run has its terminal event, and then starts the next. When the run has already
  ended, it only starts the next.
- `resume` accepts only `interrupted`, and starts a **new** run with the same message.
- On start, the server gives every run without an end the status `interrupted` and its terminal event, before it accepts
  requests.
- Deleting a trip stops its run first.

### What is stored

| Record | Beyond the fields of the contract |
| --- | --- |
| Run | What kind it is (first draft, change, copy, way around a proposal), the declined operations of an `adapt`, what is left of a draft, whether the turn was undone |
| Run event | Primary key run and number; type and payload as sent, after the check for Google content |
| Trip operation | Trip and mutation id (unique), turn id, actor, resulting version, operations, and the `changes` returned by the engine. Undo needs the changes |
| Approval | Operations, hash, targets with their revisions, reasons, expiry |

- The receipt in `run.finished` covers the whole turn and replaces the sum of the earlier ones. `buildReceipt` computes it
  from the trip at the start of the turn, so that trip, or its version, is kept while the run is active.
- An approved proposal is applied with the turn id of its run and the approval id as mutation id. That is why Undo on
  the message also takes back what was approved later.
- Payloads hold no Google Places or Routes content. This includes free text: the summary of a tool, the label of a choice
  and the answer itself.

### Reading a stream

- `GET /api/runs/:runId/events?afterSeq=N` sends the stored events after N, then follows the run, then closes after the
  terminal event. `Last-Event-ID` means the same.
- To follow without a gap: subscribe first, read the stored events, then send what arrived meanwhile and is newer.
- Headers: `Content-Type: text/event-stream`, `Cache-Control: no-store`, `X-Accel-Buffering: no`, no compression. Send
  something within 2 seconds, and a comment line every 8 seconds of silence.
- The client uses `fetch`, because `EventSource` cannot start from a number and hides status codes.

### Undone turns

`Run` gets `undone: { reverted, kept } | null`, set by `trips.undoTurn`. Today the web app keeps this in memory only, so
after a reload it offers Undo again and learns that nothing is left.

## Consequences

- A crash between two events loses at most the unfinished step. What was applied is in the plan and can be undone.
- Two contract changes go before the API: `Run.undone`, and the request ids of
  [ADR 0004](0004-http-boundary-between-web-and-api.md).
- The mock numbers its heartbeats. It should send comments too, so both providers behave the same.

## Validation plan

- Kill the process during a run, start it again, and check for one terminal event, `endedAt` and a working `resume`.
- Start two runs for one trip at the same time; one must be refused with `CONFLICT`.
- Disconnect after every event of a run in turn and compare the collected events with an unbroken read.
- Refetch the trip on every `ops.applied` and check that its version is never lower than the one in the event.
- Search the stored events for marker values planted in the replaced Google responses.

## Risks

- Text sent word by word makes many rows. Join pieces for about 100 ms before storing them; the browser sets its own
  pace anyway.
- A long transaction around a model or provider call would block the traveler's own edits. Calls happen outside, and
  only the change itself takes the lock on the trip.

## Follow-up work

- Decide how long events of old runs are kept.
- Let `readRunEvents` stop at once for `UNAUTHORIZED` and `NOT_FOUND`. It retries every failure today.

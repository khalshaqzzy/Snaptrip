# ADR 0001: Shared trip engine with field-group revisions and authored undo

- **Status:** Accepted
- **Date:** 27 December 2026

## Context

Travelers and an AI agent edit the same trip at the same time. Traveler edits must win, protected
items need approval before the agent changes them, and both sides need undo that does not destroy the
other's work. The browser applies edits optimistically, so it must reach the same result as the API.

## Decision

`packages/shared` holds one pure engine, compiled as ES modules only and used by the web app, its
mock and the API. `applyOps` is the only way to change a `TripDocument`. A batch applies fully or not
at all, and returns `applied`, `duplicate`, `conflict`, `needs_approval` or `error`.

## Rationale

- One implementation means an optimistic result cannot drift from the saved one.
- Changes are found by comparing documents before and after. Side effects, such as parked stops or
  derived locks, therefore pass through the same approval check and log as direct edits.
- ES modules are enough: Node 22, NestJS 12 and Vite all load them.

## Alternatives considered

- **One revision per item:** rejected; editing a title would conflict with a time change.
- **CRDTs:** rejected; there is a single owner, and money needs explicit rules.
- **Stored inverse operations:** rejected; they go wrong when another writer has touched the item.
- **Dual ESM and CommonJS build:** rejected; it adds a second artifact without a consumer.

## Implementation details

- Each field belongs to exactly one group: `money`, `time`, `position` or `text`. A stamp records
  `rev`, `actor`, `turnId` and `mutationId`.
- A user write conflicts only with a newer user write. An agent write conflicts with any newer user
  write. Clients must send one mutation at a time per trip and rebase on each response; otherwise a
  tab can conflict with itself.
- `locked` is separate from `flexibility`, so unlocking an item keeps the traveler's timing choice.
- An item the agent removed is kept as a tombstone, and a late user edit restores it.
- Undo reverts a field group only if its latest stamp belongs to the undone turn or edit. The earlier
  author is restored too, so older edits can be undone next and user prices stay protected.
- The agent can never mark a booking as paid, unlock an item or claim a proof, even with approval.
- New dates of equal length, or with no overlap, move the plan as a block. Otherwise days match by
  calendar date. Booked items keep their real dates.
- Receipts have a storable part and a live part. Travel times and diagnostics exist only in the
  latter.

## Consequences

- The op log must store the returned `changes`, because undo needs them.
- Documents carry stamps and up to 100 tombstones, which makes them larger.
- Strict schemas reject unknown fields, so adding a field needs a schema change everywhere at once.

## Validation plan

Unit tests cover each rule. Property tests check that undoing a full turn restores the exact earlier
content, and that undo among mixed edits leaves a valid document and keeps the traveler's text.

## Risks

- A leg whose stops are separated loses its stored mode. Its booking stays in the budget, and a
  notice reports the reset.
- Proof confirmation rejects airports missing from the time-zone table instead of guessing.

## Follow-up work

Store the op log in PostgreSQL, enforce mutation ids with a unique constraint, and extend the airport
table.

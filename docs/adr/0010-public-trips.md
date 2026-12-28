# ADR 0010: Public trips: Explore, publishing and taking a trip offline

- **Status:** Accepted and built; the safety check is not yet tried on the live model
- **Date:** 28 December 2026

## Context

A traveler can publish a trip. Anyone can then read it, find it in Explore and make a copy of it. Next to these stand trips written by the
team. A page that is public by mistake cannot be called back from people who saw it, and photos and labels can hold what nobody meant to
show. Visitors without an account read these pages, so they must cost nothing and stay fast.

## Decision

1. **A public trip is a copy, not a view.** `buildStorySnapshot` builds it field by field from a list of what may be public. The page, the cards
   and the check use this copy. Later edits do not reach it.
2. **Nothing is public before it was checked,** first by fixed rules, then by a model without tools. Without a verdict it stays private.
3. **Public files are written last and only then.** Drafts live in the private folder; the public folder holds photos of open pages only.
4. **An address is used once.** Publishing again gives a new one. An old address answers `410 Gone` for ever.
5. **Explore reads the database alone,** with a cursor that names the last card instead of a position.
6. **Curated trips come from files** in `content`, through an importer that can run at any time.

## Rationale

- Removing private fields from a trip fails with the next field someone adds. A list of public ones does not.
- The traveler agrees to what the preview shows. If the check looked at the trip as it is later, something else could go public.
- A page number shows a card twice when a trip is published meanwhile.

## Alternatives considered

- **Publish at once and check later:** rejected. Search engines and people are faster than a check.
- **People who approve every trip:** not possible for this team. An operator can hide a trip, and visitors can report one.
- **Keeping an old address alive after an update:** rejected; links would show other content than the one that was shared.
- **A separate store for photos with signed links:** rejected; one server with two folders is enough and simpler to reason about.

## Implementation details

### Publishing

`private → checking → published_public`, or `rejected`; later `unpublished` or `hidden_by_operator`.

- `publish` stores the snapshot and the photos on it in `publications.pending` and answers `checking`. Pressed twice, it is one check.
- Fixed rules refuse at once when a text has an e-mail address or nine digits or more. Amounts, dates and times are left out of the count.
- The model gets the texts in one question and the photos in another, so words cannot vouch for photos. It names a kind of problem and a photo; the
  sentence the traveler reads is ours.
- When the model, the disk or the database fails, the trip waits in `checking` and is tried again after 3 seconds, 15 seconds, a minute, then every
  5 minutes, for a day. When the model refuses for a reason that does not pass (no balance, a wrong key), the check ends at once. A verdict is remembered between tries. A restart takes up what waits.
- Photos are written first, then story, card and state in one transaction, which asks once more whether this very check is still wanted. When a
  step fails, an hourly sweep removes photos that belong to no open page.
- The first and last flight, and ways over land that name the home city, get a neutral label.
- A refusal about words ends when the trip is changed, because the page can only ask for another title.

### Taking offline

- Owner, operator and the deletion of a trip go the same way: the story loses its content, its cards are deleted, and after the commit its photos.
- Hiding also works when the owner was faster. The trip can then not be published again.
- Hiding a curated trip removes its photos too, and the importer leaves it hidden.

### Explore

- One rising number per order (`rank`, date, cost, copies) and the id make the cursor. A cursor of another order is refused.
- Curated trips come first in the usual order, trips of travelers after them, the newest first.
- The number of copies counts finished copies by other people, once per trip.
- The filters follow the ranges in `packages/shared/src/views.ts`; a test compares both for each filter.

### Curated trips

`pnpm seed:import` checks every file, copies photos that are new, and then replaces stories and cards in one transaction. It keeps the number of copies
and what people saved, and takes trips offline whose file is gone.

## Consequences

- Correcting a public trip means taking it offline and publishing it again, with a new link.
- Checking a trip costs up to two questions to a model. Each person can publish 20 times an hour and use 40% of a day's money.
- An outage of the model stops publishing and nothing else.

## Validation plan

- Tests search stories, cards, questions and logs for marked private values, and read the published files for metadata.
- Tests cover a second press, edits meanwhile, a restart, a deleted trip, a failing disk, nonsense as an answer, and an operator who is slower
  than the owner.
- With a key: photos of tickets and documents, ordinary travel photos, and titles that try to talk the model round.

## Risks

- A model misses things. Reports and hiding stay necessary.
- The names of stops are public as they were written. A traveler can write down where they live; the page says so before publishing.
- A photo stays in the caches of visitors who saw it. The proxy sends `no-store` for photos of travelers to keep that short.

## Follow-up work

- The proxy must serve `/uploads/stories` with `Cache-Control: no-store` and `/uploads/seed` as unchanging files.
- Let the page show the reason of a refusal about a stop, and say when a check was given up.
- A screen for reports. They are only stored and logged so far.

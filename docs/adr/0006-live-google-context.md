# ADR 0006: Google content as a live context next to the trip

- **Status:** Accepted, built (`apps/api/src/maps`) and checked against the live services
- **Date:** 28 December 2026

## Context

Places, opening hours, routes and their durations come from Google. Its terms forbid storing them, apart from place ids and,
for a limited time, coordinates. The trip page needs them all the time: for the map, for each ride, for the time to leave,
and for the findings of `diagnoseTrip`. The page asks for the context of a trip **again for every saved version**, after a pause
of 700 ms, and once more when a run ends. Every day has several rides, and Google bills per request.

## Decision

1. Google content travels in one object, `EphemeralLiveContext`, that is computed on request and never stored.
2. The API builds it from a **process-memory cache per ride and per place**, not per trip or version. An edit asks Google only
   for rides it changed.
3. A ride or place without an answer is part of a normal response, with a reason in the traveler's words. The request
   fails only when nothing can be said at all.
4. Work that does not show rides uses `emptyLiveContext` and asks Google for nothing.

## Rationale

- One object with a clear name makes it easy to see and to test that nothing of it reaches the database.
- Most edits change one or two rides of one day. A cache per version would ask for all of them each time.
- The page works without travel times. One missing ride must not hide the others.

## Alternatives considered

- **Storing routes with the trip and refreshing them:** rejected; the terms do not allow it.
- **Calling Google from the browser:** rejected; it needs a key that is open to anyone, and cannot be limited per user.
- **Asking only when the traveler opens a ride:** rejected; the time to leave and the clashes would be unknown on the day
  itself.

## Implementation details

- Cache key of a ride: both places, the mode, and for transit and traffic the departure rounded to a quarter of an hour.
  Entries live in memory only, with a limit on their number: routes for 30 minutes, opening hours for 6 hours. Requests
  for the same key at the same time share one call.
- Consecutive rides with the same mode in one day go out as one request with stops in between, up to ten. The parts of
  the answer fill the entries of the single rides.
- `legs` is keyed by `from--to`, the id of the derived ride, and holds **every** ride of every day, those from and to the stay
  and the airport included. `places` is keyed by place id and needs `location` for the pin.
- Departure times go to Google only for transit. Car rides use the usual time without live traffic, so that a preview and the
  plan show the same number.
- A timetable is known for about 100 days. For a later trip the same weekday some weeks earlier is asked for, and the times are moved
  back.
- When one ride of a request has no road, the rides are asked for one by one.
- Every service has a counter per month, and stops before the free amount is used up. Each person can cause at most 250 new calls
  a day. After that, and when Google fails or answers in an unknown shape, the plan goes on without times.
- Endpoints of a ride: a flight counts as its airport, a stop without a place id has no location. That ride is `unavailable`
  with a reason, and is not looked up by its name.
- When a mode has no routes in a region, `REGION_MODES` says so without a call, and the answer names what works there.
- `betaNotice` is true for walking, cycling and two-wheelers. `fare` is per person in the local currency.
- `now` is the time of the server. The page replaces it with its own clock.
- Coordinates may be stored apart from the trip for at most 30 days. Names, hours, ratings, durations, distances, fares and
  lines may not be stored anywhere, including logs, events, receipts and error reports.

### Which work may ask Google

| Work | Live context |
| --- | --- |
| `trips.getLiveContext`, `travel.routeLeg`, `travel.lookupPlaces` | yes |
| The agent's own checks | yes, through the same cache |
| `trips.applyOps`, undo, confirm, `buildReceipt` for a stored receipt | no, `emptyLiveContext` |
| `trips.list`, feed, story, `stories.publication` | never |
| `stories.preview`, which is asked again while a title is typed | no new call; what is in the cache, or nothing |

### Finding a place by its name

- Koper names places; the server looks them up. A match counts only when the words that carry the name agree (`maps/meant.ts`). A
  wrong pin is worse than none.
- `place_names` keeps the name that was asked, the area and the place id Google answered with, for 180 days. The name is ours and the id
  may be stored; nothing else of the answer is. The same place in another trip costs no search.
- “Google did not answer” and “Google knows no such place” are different outcomes, down to the sentence the traveler reads. After a
  refusal for too many requests, that service rests for 60 seconds, and refused calls are not counted as used.

## Consequences

- After a restart the cache is empty, and the first view of each trip asks Google again.
- When a daily quota is used up, the plan, budget and editing go on. The page says that travel times could not be checked.
- Findings can differ between two moments, because hours and routes do. They are computed where they are shown and are
  never stored.

## Validation plan

- Count the calls: opening a trip, moving one stop, undoing it. Undo within the cache time must cost nothing.
- Fill the replaced provider with marker values and search every table and the logs for them.
- Use up a counter in a test and check that the response is still valid, with a reason for each ride.

## Risks

- Several edits in a row ask for several contexts. The 700 ms pause covers typing, not a traveler who drags stops for a
  minute. The per-user limit must allow that and stop a script.
- The page keeps old routes of a trip in its memory while it is open, so a cleared cache is not seen there at once.

## Follow-up work

- Measure real use against the quotas in [ADR 0002](0002-google-cloud-keys-and-quotas.md) and adjust the times and limits.
- The ride window shows only routes with status `ok`, so the API never sends `estimated`. The window has to change first.

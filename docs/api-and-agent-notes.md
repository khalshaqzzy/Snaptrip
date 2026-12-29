# Notes for the API and the agent

The web app is finished on a mock. The mock lives in `apps/web/src/lib/data/mock` and runs the real engine
from `packages/shared`. This page lists what the API and the real agent must do for the app to keep
working when they replace it. The types are in `packages/shared/src/endpoints.ts`, `sse.ts` and `social.ts`;
the behaviour is checked by `apps/web/test/contract`, which the API must pass too.

Related documents:

- [ADR 0003](adr/0003-edit-queue-and-replayable-runs.md): saving and streaming.
- [ADR 0004](adr/0004-http-boundary-between-web-and-api.md), [0005](adr/0005-run-lifecycle-and-persistence.md) and
  [0006](adr/0006-live-google-context.md), all accepted: requests and errors, runs, and live Google content.
- [What the web app depends on](web-and-api.md): the states and flows of each screen.

## 1. Use the shared functions
Do not write these rules again in the API.

| Function | File | What it decides |
| --- | --- | --- |
| `applyOps` | `apply.ts` | Every change to a trip, approvals and locks |
| `undo` | `undo.ts` | What an undo takes back and what it keeps |
| `moveOps`, `retimeOps` | `placement.ts` | The time a moved stop gets |
| `layoutDays`, `titleForDays`, `leaveFrom` | `document.ts`, `schedule.ts` | New dates, the title that follows them, when a stay can be left |
| `departures`, `lateLanding`, `ridesCost`, `rideFare` | `transport.ts` | When to leave, whether a landing leaves any of the day, what the rides cost |
| `diagnoseTrip` | `diagnose.ts` | What does not fit, and its fix |
| `buildReceipt`, `previewOps` | `receipt.ts` | What a turn changed |
| `chooseOfferOps`, `proofItems`, `proofConfirmOps`, `forkStory`, `buildStorySnapshot` | `flows.ts` | Choosing a fare, confirming a booking file, copying and publishing a trip |
| `countedBookings` | `money.ts` | Which prices count |
| `tripFromSetup`, `setupPrompt` | `flows.ts` | A new trip from the fields of the form, and the same as a message |
| `parseTripPrompt`, `wishesIn` | `understand.ts` | The facts in a sentence. The browser fills the form with them; the agent reads the message itself |

## 2. Behaviour behind the contract

### Editing

- `add_item` without `afterItemId` goes where its time puts it in the day.
- `moveOps` and `rippleDay` leave 10 minutes to spare when the ride is known and count every ride on the way.
  `moveOps` waits until a place is open, but never past midnight; then the finding says that it is closed.
- New dates take an open flight home, an open flight out and a stay for the whole trip along. Locked and
  booked ones stay. A booking for a day that no longer exists waits in Ideas.
- Rides nobody chose are derived. A late landing is carried through the stay to the next stops.
- `STILL_FLYING` is a day with more than two stops before the landing, and stands for all of them. `NIGHT_BEFORE_LANDING` is a warning on a stay
  that starts the day before you arrive, with its fix. `findings.ts` puts both into words for the agent.
- `HIGH_COMMUTE_LOAD` leaves out rides to and from an airport.
- `Diagnostic.onStop` is the short text next to the stop, `message` stands alone, and `quickFix` holds ready
  operations.

### Prices and bookings

- An unbooked price counts only when one of its stops has a day. What is paid or booked always counts.
- `upsert_booking.estimated` marks a price the traveler did not type, such as a compared stay.
- A drafted flight carries the `offerRef` of its fare, so the comparison knows which one is in the plan.
- A fare belongs to its dates and number of people. When either changes, the agent prices the same flight again; an
  offer that is still for the old ones is shown as outdated and cannot be counted on.
- `StayOption.placeId`: choosing a stay also moves it on the map and drops its old travel times.
- A confirmed or chosen flight moves the room of that night behind the landing (`checkInAfter`), unless it is booked or locked.
- A file about one half of a return fare takes the other half out of that booking (`coveredBooking`). What was booked together stays.
- A confirmed file renames a stay and clears its place when it names another hotel. A confirmed flight is
  placed by the clock.

### Receipts

A receipt is stored with the run. It must stay true when the plan changes again.

- `changes[].stop` is the stop right after the change, `changes[].was` the old name of a replaced stop.
- `changes[].value` is what a number or date was and is: budget, travelers, dates, a price, nights.
- `changes[].from` is the day and time a stop had before it was moved or got another time.
- `stopsPerDay` and `projectedIdr` are the shape and the total of the plan right after the changes.
- A stop added and removed in one turn is left out. A change of price alone is `priced`.
- Receipts hold no Google travel times. The browser adds the live part.

### New trips

- `trips.create` and the `plan_prompt` intent take `setup`: the fields of the form, or `null` when there is only a
  sentence. With `setup` the trip starts with those facts marked as stated, its days when the first day is known, and
  the run starts with `setupPrompt(setup)` as its message. A claimed intent does both in one transaction.
- What is left open stays assumed. The agent fills it in and may change it later without an approval.
- Children and infants in `setup` are kept, and the pace and interests decide how full the days are.

### Runs

- `plan` steps named “Day N” become the days of the route and of the plan. Other steps are named by what they do. Send
  the whole list at once and again whenever a step changes.
- A tool belongs to the step that is active when it starts. `label` says what it is doing and `summary` what came out
  of it, both in a few words without internal names.
- Text may come in pieces of any size. The browser sets the pace. The first text after the steps closes the route, so
  send no more steps after it.
- `runs.resume` goes on with a first draft: days that have stops stay as they are, and no stop is planned twice.
- A fact sent with `stopAndSend` while the first draft is under way changes that draft, and the rest of it is planned.
- When the first draft was stopped early and the next message asks for something else, that request is carried out and
  the days that are left are planned in the same run. The answer names both.
- “Check times and budget” is what the app sends when a draft was stopped after its last day.
- `Run.scope` and `runs.stopAndSend.scope` keep which stop or day a message was about.
- `Run.endedAt` is set when a run ends in any way. After a reload the page says from it how long the work took.
- `run.finished.message` is also a headline of two short lines on a phone, so it uses short amounts (“14 days drafted,
  Rp 3,1 jt over”). The answer itself has the exact ones.
- A trip of one day has no stay. Its stops go between the two flights, and nothing in the answer mentions a hotel.
- `run.error.retryable` decides if “Try again” is offered. It is false when the same message would be refused again, also when the model
  provider refuses every request (`ModelRefused`).
- A run that was stopped says what is there: “Everything already added is saved” only when a stop was added.
- `run.finished.version` is the version of the trip the answer is about. The page stops showing the headline above the plan once the
  trip has changed since.
- `run.finished.suggestions` has at most two entries. `questions` has one to three questions with two to four choices each. `ask_user` is only
  read for runs from before; nothing sends it any more.
- `answer.started` begins an answer with its headline and voids every `text.delta` before it in the run. With `headline: null` nothing follows for now: Koper went back to
  work. `run.finished.message` has the last word on the headline (ADR 0015).
- `commentary` is a whole piece of text, not a part of one. `references` comes before the text whose marks it explains.
- `steering` is sent twice for a message: `queued` when it arrives, `read` when Koper gets it. `runs.steer` answers with the run it joined, or with a new
  one when the old one had ended or waits for a yes.

### Stories, feed and copies

- `PublicStorySnapshot` has `photos` for the whole trip, a `title` per day and `onward`, the way to the next stop
  (a mode, never a duration). `suggestedMode` lets it leave out rides nobody chose when they are not known.
- `costSummary.basis` is `partial` when most prices are missing. A cost split is per person, like its total.
- The first and last flight never name the home airport.
- Photos in a publish preview have no public address yet, so each draft carries a `previewUrl` that only its owner
  can open.
- `photos.restore` undoes `photos.remove`, so a removed draft is kept for a short time. Removing the cover makes the
  oldest photo left the cover.
- A filtered feed returns whole trips only. Day and route cards appear only in the open feed. The mock sends 6 per
  page; the contract allows 12.
- `forkStory` keeps how long each stop takes; a story of before lengths were kept gets 60 min for a meal and 90 for the rest.
- `forkStory` keeps the original's way between two stops unless the traveler prefers another. The copy keeps its
  check-in; the run adds the flight first in day 1 and prices the stay.
- `remix.diff` returns `original` for the cost comparison, and an empty list for a trip that was not copied.

### Approvals in words

A newer proposal about the same stop or fact makes the older one `stale`.

A typed “yes” or “keep my plan” is answered in the browser with `approvals.approve` or `approvals.reject`, the same
calls as the buttons. The agent never approves anything itself.

## 3. How the agent must behave

The mock acts this way and the interface is written for it. The server enforces only the approvals, so the rest
belongs in the agent's instructions and its tests.

### Do what was asked

- Stay inside the message. A request about one stop or day changes only that.
- A question never changes the plan. Answer it in words, starting with the fact asked for, and offer the change as a
  button. A list of sources alone is no answer.
- Read times, costs and bookings off the plan when asked for them.
- Read budget, people and dates as facts about the trip before looking for a stop.
- Never report another change as if it were the one that was asked. Name the difference in the title: how many stops
  were added, which days are still empty, which city was left out.
- When a booking is asked about that the plan does not have, start with that: “Your plan has no flight”.
- When live fares cannot be checked, the headline says so and the answer says that the plan is unchanged.
- What could not be checked is named as not checked. “The map did not answer” is never “it fits” and never “there is no such place”.
- What is left is what is left now. The sum from before a change stands only next to the new one.
- A proposal is described by what it holds. The tool answers with that list, and the words follow it.
- Money that is left is named together with the rides that have no price yet.
- Say so when something cannot be done, and what can. The time of a flight, for example, changes only by choosing
  another flight.

### Ask when it is unclear

- Children and infants named in a sentence are their own numbers, not adults. One day with a length is a first and a
  last day; a day without a length is only roughly when.
- “Make it 3 days” keeps the first day and moves the last.
- When only a country is named, ask where in it, and keep the days, people and budget said before.
- Match a stop by name only when one fits clearly better. When several fit, show them and carry out the first
  request with the one chosen. When none fits, change nothing.
- Understand everyday Indonesian: “tambahin tempat kopi sore hari 1”, “pindahin”, “berapa harga hotelnya?”, “hari ke-2 ada
  apa aja”, “pesen hotel”, “hari 3 kosongin aja”. “Only 3 days please” and “3 hari saja” are the length of the trip.
- A question about a plan that is still empty gets an answer. It does not start one.
- Read hours by what they are for: “dinner at 8” and “makan malam jam 8” are at 20:00.
- A dish or place that was named goes in under that name.
- Carry out several requests in one message in order, facts about the trip first, and name each. When one needs an
  answer or an approval, stop there and say what still waits.
- “Extend to a week” is the length, “by a week” adds to it. Three nights are four days. “5 jt each” is per person.
- A trip has at most 14 days. When more are asked for, say so and plan 14.
- A place that is not known is planned under its own name. It never moves a trip that has a plan.
- Words for taking something out never add anything: “bisa hapus kopinya ga?”, “ga usah ngopi deh”, “get rid of the
  museum”. When the plan has no such stop, say that.
- “Dinner at 8” and “mundurin dinner sejam” change the dinner that is there. Only a day without one gets another.
- When a message holds two wishes and only one is carried out, name the other and offer it.
- Read days the way people say them: “hari ke-2”, “hari kedua”, “the 13th” and “tanggal 13” within the trip, and “next
  Saturday”, “mulai Jumat” or “first week of March” for a new one.
- “Undo that” is answered in the browser. It takes back the last change, by hand or by the agent, and never a whole
  plan: that takes the button under it.
- Nothing goes in on the first day before the landing.
- “Add a free day” is a question about the days, not a stop: ask which day becomes free, or whether the trip gets
  one more.
- A named day is part of the request. When the stop is on another day, say so instead of changing that one.
- Never say that food is halal, vegetarian or free of something, or that a place is accessible, unless a source says
  so. Say that it cannot be confirmed, and do not name it on a button either.

### Protect the traveler's work

- Dates and destination the traveler stated need an approval. That proposal carries the stay's new estimate.
- The estimate for a stay is within the nightly range the comparison gives for it.
- The nightly price of a stay changes only with the place, or when the traveler names one (`price_from_traveler`). A tight budget is no
  reason to lower an estimate: say how much the plan is over.
- Cities up to about four hours apart by land or sea share a trip. The first one is `destinations[0]`, where the flights go. The mock still
  plans one place per trip and says so.
- With other people, nights or days, recount only the agent's own estimates. Prices typed, quoted or paid stay.
- Never count people in a new place. `party.ts` knows who is there on a day (`peopleOn`, `payersOn`), who flies together (`flyersOf`), the rooms of a stay (`roomsOf`) and how
  many times a price is paid (`unitsOf`). `travelers.partly` holds who joins later or leaves earlier, and `booking.per` what a price is for.
- A tool result names what it removed or moved. Whatever a check did not look at is said in the same result (`CHECKED` in `toolbox.ts`).
- Move a stop that no longer fits before putting it in Ideas, and never one that is paid or locked.
- After a declined change, look for another way on the same day before giving up.

### Make plans that work

- During a first draft stops are only added. One that will not fit is never sent, because the traveler is watching.
- A first draft has no error findings. The first day starts after the landing, and the last one leaves time for the
  airport.
- A day that ends in the air, or starts with a landing at night, may stay empty (`travelDay`).
- Plan the days the agent adds itself.
- A moved stop that cannot work on the other day at any hour stays where it was, and the answer says why.
- Give an added stop a place that causes no new problem. If the day has none, use another day and say so.
- Never offer the same stop twice in a trip, and give stops hours that suit them.
- When a day is long because of its rides, shorten the rides. Fewer stops alone do not help.

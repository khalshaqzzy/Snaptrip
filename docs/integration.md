# Connecting the web app to the API

What Phase 7 changes, why, and what was looked at and left alone. Three advisors read both sides before the work
(architecture, screen by screen, robustness); what they found was checked in the code first.

## Goal

The web app on the real API behaves as it was designed on the mock. Where the API cannot behave like the mock, because
the real world is slower, fails or has limits, the page gets the state it was missing. No screen is simplified for it.

## Plan

| # | Work | Done when |
| --- | --- | --- |
| 1 | `loadDataProvider` returns the HTTP provider. The dev server passes `/api` on unbuffered and serves `/uploads` from the folder of the API, as Caddy will. `pnpm dev` starts both | Every page opens on the API; a stream arrives piece by piece |
| 2 | An ended session is a state of its own and never takes the page away | An edit, a message, a read and a stream that meet 401 each offer to sign in, and nothing typed is lost |
| 3 | Streams: silence counts as a lost connection, reconnect when the network or the tab is back, final errors are not "lost" | A half-open connection recovers by itself |
| 4 | Waiting times of the API are kept | A refused read is not repeated early |
| 5 | Files that are still being read are shown as such | A reload during a reading ends in a filled review |
| 6 | Publishing: a refusal about a stop names it, and an unfinished check says so | The traveler changes the right thing |
| 7 | A link with a request of another browser asks before it acts | One click in someone else's link starts nothing |
| 8 | Texts: errors joined to a sentence read as one, and no answer claims a check that was not made | Read through on every screen |
| 9 | Suggested choice and visible retry (7.3) | Contract suite on both providers |
| 10 | The journeys in Playwright against the API with replaced providers | Same specs as on the mock |
| 11 | Live runs with the real providers, timings, a scan of the database | Numbers in the handoff |

## Decisions

- **An ended session keeps the page.** Handoff gap 3 proposed to clear the session. The gate would then replace the trip
  with a sign-in page and hide the notice about unsaved edits, which was designed for this case. The cached traveler stays;
  a separate flag shows the notice.
- **The provider suite cannot prove this phase**, because it has no page. The journeys run on both providers.
- **Gaps 7 and 8 of the handoff need nothing.** The API sends no `estimated` route, and its feed cursor does not age.

## What the real services showed

Found by using the app with real keys. No test with replaced services had shown any of these.

| Found | Now |
| --- | --- |
| Every booking file ended in an error: the provider refused the answer schema | The reader works another way and is checked on the samples (ADR 0011) |
| “Rp 348.818 to spare” above a plan that had Rp 258.818 left | Amounts in an answer are checked against the plan before it is sent (ADR 0009) |
| The ride from the airport stood in the plan twice, as a stop and as the ride to it | The app adds it alone; Koper is told so when it tries |
| “Drive from Jakarta” took 15 minutes | A way from home needs a length that is possible |
| Of the stops of a copied trip only 3 of 7 were found on the map | Names are compared both ways, in Indonesian too, and a meal is placed in its area: 52 of 56 on five curated trips |
| Titles of web pages filled half of an answer | One line each, three at first |
| A free sight cost “Rp 0” | “Free” |

## Measured live on 29 December 2026

On one laptop with the API and its database beside the browser.

| Requirement | Measured |
| --- | --- |
| First event of a run ≤ 2 s | 9 to 14 ms after it starts, on the screen within 0.5 s |
| A draft within 45 to 60 s | 36 s for 3 days, 55 s for 4 days, with fares and a look at closures |
| Reads and edits ≤ 500 ms | 95% within 40 ms; live hours and routes within 400 ms the first time |
| No Google content stored | 0 matches in trips, edits, events, stories, proposals and the log |
| Copying a trip | 13 and 21 s |
| Booking file | 4.5 s |
| Check before publishing | 2.7 s with a photo |

## Reviews

Six rounds, three fresh reviewers in each, on the live environment. Every reviewer gets each of the three tasks twice: **A** the
traveler who plans, **B** the traveler who books, publishes and copies, **C** the connection itself under bad conditions.

### Round 1

**A, planning.** Changed:

- When Google refuses to look a place up, that is no longer read as “this place does not exist”. The stop goes in without a pin, the
  answer says that places and hours were not checked, and the search rests for a minute.
- A place found by its name has to be the place that was meant: the words that carry the name must agree, not only the town. The id of a
  name is kept for 180 days, so the same place is searched once (ADR 0006).
- A new name for the same place keeps its pin.
- For dates that were stated, Koper looks up closures and events once while it searches fares. Nyepi now leaves its day free, with the reason.
- A headline names an amount that is left only together with the rides that have no price yet, and the budget is not green while rides are unknown.
- Koper checks once whether a day of the first draft was left empty, answers and offers buttons in the language of the message, and promises
  nothing about what happens after an approval.
- A first draft takes 36 to 55 s instead of 92 s, because nothing is searched one by one before the first stops are in.

**B, booking, publishing and copying.** Changed:

- The room of the first night moves behind the landing when a fare is chosen or a flight file confirmed. Nobody drives from tonight's
  room to the airport at home any more, which had shown up as a ride of 19 hours.
- A file about one half of a return fare pays for that half only. The other half goes back to “to book”.
- A hotel file finds the stay in the plan by its nights, so it no longer adds a second one.
- A booking of other dates says so before anything is confirmed, with a button to the trip dates. Errors stand above the buttons, where a
  phone shows them.
- In a copy, a stop that ended up in Ideas needs attention instead of counting as kept.
- The check before publishing takes samples and demo tickets for personal documents too. A second refusal replaces the first.
- Explore finds “Jogja”, “Singapura” and other everyday names. Prices without flights say so.

**C, the connection.** Changed:

- A tab that comes back asks who is signed in, so signing in again elsewhere is noticed at once.
- Stop can be pressed again when the request was lost. A request that was finally refused is not repeated.
- A clash keeps “Not saved” on the page until it is settled. An address of a trip that cannot be opened has a way back to My trips.
- Beside a narrow page, the plan under Koper cannot be reached with the keyboard.
- An answer of Koper that is older than the last edit is not shown as if it described the plan (`run.finished.version`).

Declined: searching every place before the first edit (it made the first draft twice as slow), and raising the daily limit of Google
searches in Google Cloud, which is a matter of money and stays with the owner. At 300 a day it is enough for about a dozen new plans. (The
owner had it raised after round 3.)

### Round 2

**A, planning.** Changed:

- After a flight that lands the next day, the room waits for the landing. A day spent in the air says so and is not offered to be filled.
- A first draft always has a headline and a text. When Koper only sends a remark after repairing its plan, the headline comes from the
  plan. Sums that had to be left out of an answer are counted in the log.
- An answer to an Indonesian message has Indonesian buttons.
- Koper is told exactly what a proposal of it would do, so its words match the card.
- What was left of the budget before a change is not accepted as what is left after it, unless the answer names both.
- A budget from the message counts as stated, whatever Koper says about it.
- A flight whose fare is for other dates or another number of people says so on its card.
- Smaller: codes like “(o1)” no longer reach the traveler, headlines have short sums, a stop that only changed its hour is “Moved”.

**B, booking, publishing and copying.** Changed:

- A flight that was in the plan already moves to the place its hours give it, and the room behind it. A file for one half of a return
  no longer locks the other half.
- In a copy, a stop with another hour counts as adapted, and “Put back” restores the hour too.
- A title that was refused can be corrected and published. The message goes as soon as the title changes.
- The budget lists flights and stays without a price under “To book”, and says when a fare is for other facts.
- The comparison says when only one flight was found, names both airlines of a return, and shows what an update costs.
- Explore finds places with their kind (“Gunung Bromo”) and by province or country.
- When the ride to the airport is not known, the time to spare is still checked, as “at least”.

**C, the connection.** Changed:

- “Undo that” first looks whether another window has a newer answer. If so it shows that one and takes nothing back.
- A request that carries its own id is repeated by itself, twice, when no proper answer came (`persist`). A lost answer to an edit, an
  undo, a message, Stop or a decision about a proposal no longer shows as a failure, and nothing happens twice.
- A message sent before the conversation has loaded waits for it. A list that arrives late never replaces what was said meanwhile.
- A message that failed looks for the run it may have started and follows that.
- Back closes what lies over the page first: a sheet or dialog anywhere, and on a phone also Koper, the map and the budget.
- A clash shows both values, says when the stop was removed, counts the changes that wait for the choice, and survives a reload.
- Two windows side by side: the one that is used next catches up (`focus`, not only `visibilitychange`).
- No network is called that. A page that could not be fetched says so and opens by itself once the network is back.
- Messages about a session that ended, or about a run at work, go with their cause. A form is saved once however often it is pressed.
- “Keep my plan” on a proposal that was approved in another window says that it was.

Declined: a check-in that overlaps lunch as a finding. The check-in waits, which the plan says.

Checked live after the round: a draft in Indonesian with a child (53 s), five days in Tokyo with a landing at 01:00 (60 s), new dates as a
proposal (12 s), clearing a day and taking it back (2 to 4 s).

### Round 3

**A, planning.** Changed:

- The price of a stay for a night belongs to the place. Koper once lowered it from message to message until the plan met the budget. Now
  `set_stay` keeps it unless the place, the people or the nights change, or the traveler names a price. The same is asked of every
  other estimate.
- “Jogja 2 hari terus Solo 2 hari” is one trip with both cities, a stay in each and a transfer between them. Cities more than about four
  hours apart still need a trip each.
- The form reads more of how people write: “3 jutaan”, “800 ribu”, “500rb”, “bertiga”, “sama istri”, “tanggal 9 sampai 11 Januari”. Solo is
  the city after “ke” or “dan”, and one traveler in “Bali solo”.
- The line “You went on without an answer” is gone: a typed answer was called that too. An answer that was undone offers no next steps.
- The step before the days is called “Travel and stay”, because not every trip has a flight. A stay says how many rooms its price is for.
- When a change moves many prices, the card counts them.

**B, booking, publishing and copying.** Changed:

- A file with two bookings of which one was left out stays under the booking files, because the other one came from it.
- “Use these dates” opens the trip details with the dates of the file, ready to save. Before, it showed the old ones.
- Something planned hours before the flight there, or after the flight home, is a warning. What clashes with the flight home says that the
  flight leaves, not that it lands.
- “Check again” on a fare checks at once.
- The budget says that rides *between stops* are not included, because a train to the city is. On a public page a way there or home has a
  car, not a camera.

**C, the connection.** Changed:

- Every request has a time limit: 12 s, and 120 s for those that ask a provider. After that it counts as lost and is sent again.
- Publishing, confirming a file, saving a story, deleting and copying are repeated like edits. When the answer to “Publish” is lost, the page
  reads whether the trip is public before it says anything.
- Undoing an edit whose answer never came asks the server, which knows whether it arrived.
- A message is not sent while edits are not saved, so Koper never plans on an old trip. The words stay in the box.
- “Undo that” is refused when the last change was made by hand in another window.
- A trip opens although Koper could not start on it, with the reason and the message to send again.
- Back works on a page that was opened from a link, and closes menus and photos first.

Declined: a white band above the second photo of a story (it is the sky in that photo), and the typed words “undo that” as a message of
their own (the answer they take back says so).

Checked live after the round: Yogyakarta and Solo for three with “6 jutaan” (48 s, two stays, said to be over the budget), Bandung by train
“sama istri” (45 s), one person more (11 s, two rooms), a cheaper way than flying (16 s). A trip with two photos was published, opened as a
guest, found in Explore and taken down again: 410 for the page, 404 for its photos.

The daily limits of Google Maps were raised after this round (ADR 0002), so new plans have pins, rides and opening hours again. A train that
arrives after 14:00 now moves the check-in behind it, as a flight does. Of 56 stops of five curated trips, 47 are found by their name; the
others are descriptions such as “Grilled fish lunch by the sand”, which name no place.

### Round 4

**A, planning.** Changed:

- No ride by train or bus had a time in Singapore or Seoul. Google sends an empty fare there, which the check of its answer refused, and
  nothing was logged. The fare is optional now, and an answer in another form is logged by the names of its fields.
- A mode that Koper assumed gives way where a country has no such routes. Only what the traveler chose stays.
- The way of a transfer was counted a second time as a ride to or from it. That ride now says which transfer it is part of.
- Two names that each have a word the other lacks are never the same place, so a tea house in Insadong is not its branch in Bukchon.
- Without a flight in a plan that needs one, the money left is “before flights”.
- Lunch is not planned at 16:00. A first plan looks up two things at most, then plans. Why a day has no ride times is said once a day.
- A renamed stay renames its price. The name of a trip leaves out dates and people, which stand beside it.

**B, booking, publishing and copying.** Changed:

- A copy had no lengths for its stops, so nothing could say that it runs into the flight home. A story now keeps how long a stop takes, and a
  copy of an older one gets the usual length.
- A file for one half of a fare that is booked together with the other half said that it replaces the price. It becomes a booking of its own,
  and now says so, with the way not to count the price twice.
- Flights to another part of the world than the trip are pointed out, and “Use these dates” is not offered for them.
- A stop that only got a price or a pin no longer counts as changed.
- Check-in after a landing leaves time for bags, the border and the ride.
- The comparison says that prices were estimated again. The line “From Google Maps” without a name is gone. “1 stop moves to Ideas”.

**C, the connection.** Changed:

- After a reload the plan waited up to minutes for the conversation when its events could not be read. It waits three seconds at most, and
  events of a run that is over are asked for twice instead of six times.
- A clash that is not settled counts as not saved, so no message is sent before the traveler has chosen.
- Signed out on a wide screen, a refused message says so in Koper's panel as well.
- A guest who follows a link to a private trip gets a bar with ways out.
- A lost stream comes back when its window gets the focus, and Koper looks worried until then. “Skip to content” is not offered while Koper
  covers the page.

Declined: asking for the session before the trip when a page opens, which only saves guests a refused request and makes everyone else wait;
and giving Koper the prices of the original as fixed ones, because they belong to other dates and people. It has them for orientation.

Checked live after the round: Seoul by metro (57 s, 18 of 20 rides with a time, the others go to a place without a pin), a copy of the
Singapore trip (every ride between known places has a time), two days Malang and one Batu (75 s, the drive counted once), and a file with
flights to Bali on the Singapore trip. Kiwi did not answer in this hour, so these plans have no fares and say so.

### Round 5

**A, planning.** Changed:

- The budget page says “before flights” like the plan does, and is not green before the flights are counted. On a phone the money left and
  what it leaves out stand on two lines, so neither is cut off.
- Notes are not counted as stops in what Koper changed.
- What Koper said about a proposal that was declined stays under its answer. Koper names the buttons “Approve” and “Keep my plan” as they are.
- “Search flights again”, “Cek tiket pesawat lagi” and “pesan penginapan” open the comparison without a run.

Declined: “Day 15:00”, a slip of the model that nothing in the code writes.

**B, booking, publishing and copying.** Changed:

- A stop or a night before the landing is found. With more than two such stops the day says it once. A night before the landing is offered as
  “Start on 13 Feb”.
- A fare that saves 3% at most and takes six hours longer or more goes behind the others. Koper says so when the fare it chose costs over 5%
  more than the cheapest, or gets home after the last day.
- A file with a train or bus ticket becomes a ride with its times (`content/samples/sample-train.pdf`), and a hotel file brings its check-in time.
- A check-in after midnight says “after you land” with the day.
- A copy looks up two things at most, as a first plan does.

**C, the connection.** Changed:

- A button pressed without a connection was kept by the query library and ran once the connection was back, also after “Keep trip”. Now it
  fails at once and nothing runs later. While a deletion is on its way the dialog stays, because it cannot be called back.
- “Undo” in a message takes back the change that the message is about, or nothing. After a clash, the message is replaced by one that leads to the
  choice. Before, it took back an older change that was saved.
- Publishing waits for edits that are not saved, and says so.
- The page says that it is offline. Nothing turns without an end then: a ride that nobody looked up is “not checked yet”, and a search that
  cannot be asked for does not show the trips of the last one.
- “Not saved yet” in Koper's panel goes once the changes are saved.
- When the first sentence of an answer is too long for a headline and the plan was changed, the headline says that it was updated.
- Opening the budget from its card moves the focus to the total.

Checked live after the round: two days in Malang by train, asked in Indonesian (43 s), the sample train ticket on it (read in 5 s, matched
to the ride in the plan, which got its times, price and lock), an edit without a connection that was saved once it was back, and five days
in Seoul (65 s, rides by metro with their times). Kiwi did not answer again, so the new order of fares is covered by tests only.

### Round 6

**A, planning.** Changed:

- Places are looked for where the trip is. A city without an airport of its own is looked up first (“Nara city”, because “Nara” alone finds a
  coffee shop near the server), and every match has to lie within 200 km of a city of the trip. Before, lunch on Karimunjawa was pinned in
  Jakarta, and Kyoto got no pins in a trip that starts in Tokyo. A match that nobody could check is not kept for other trips.
- “Jakarta to Bali”, “Bandung ke Singapura” and “Surabaya - Bali” name the city to leave from first. The form took it for the destination.
- “Our toddler”, “my husband and son” and “sama istri dan anak” are counted. Children without a number (“with the kids”) stay in the note.
- A long first plan is continued as long as every answer fills some of the empty days, for up to 5 minutes instead of 3.5.
- The way to a port or station in another town is a transfer of its own, both ways.
- A stop that becomes another place needs a new price, also when the words look alike (“The Top” is in “Entopia”).
- Check-in is shown as “from 14:00”, because the group can arrive later. Notes are not counted beside stops. Ferries and the Shinkansen have
  their own pictures. A day without pins shows the nearest day that has some. A long name in the line of a ride wraps on a phone.

**B, booking, publishing and copying.** Changed:

- Booking files were read as empty in 5 of 12 tries, because the OCR now and then returns a page without its text. It is asked up to three
  times now; 16 of 16 tries worked afterwards. An answer in another shape than asked for is asked for once more.
- The budget page offers to look for flights when the plan has none, and leaves the prices of Ideas out of what a copy costs.
- A stay from a confirmed file stands in its place in the day. What Koper changed in a copy can be compared also while a question is open.
- Short messages that only ask for fares, stays or booking open the comparison without a run, with the place they name.

**C, the connection.** Changed:

- Publishing cannot be pressed without a connection. After an answer that got lost, the page looks again and says that the trip is private.
- Koper's page does not pull the traveler back when they went somewhere else while the trip was being made: a message leads there.
- Undo of a whole first plan asks first when something was changed after it. During a clash Undo leads to the choice.
- Saving and removing the same trip quickly run one after the other. A proposal that could not be answered says so in its card.

Declined: the first Back after closing a sheet with its X, on a page that was opened from a link. It needs one more press, and nothing is lost.

Checked live after the round: “Jakarta to Bali 4 days for 2” (35 s, flights from Jakarta, all days filled, pins in Bali), and the lookup of
places in Karimunjawa, Nara, Ella and Tokyo with Kyoto and Osaka. **Not checked live:** a whole plan of ten days, a plan with a ferry and the
booking file after the merge. The balance of DeepSeek was used up during the check (402). Koper then said that it is not available and left
the plan as it was.

### Round 7

Done without the real DeepSeek, whose balance was empty. The reviewers used the API with a replaced model, the mock, and the real API for
everything that needs no model (Google Maps, Explore, trips edited by hand). What Koper says and plans was therefore not reviewed again.

**A, planning.** Changed:

- The form and the first message count friends, couples, parents and other company, read “I live in Bandung”, and take the first of several
  cities (“Nara, Kyoto and Osaka”) as where the trip starts. Dates such as 25/12/2027 and “Feb 5th” are read.
- What the form cannot read stays in the note: “budget $2000”, “12 people in all”, a range of dates without a year.
- When the model fails on a new trip, the places, dates and people of the first sentence are kept, so the traveler can go on by hand.
- In a plan with several cities a place is looked up in the cities as they are after the same edit. Check-in follows the last ride of the way
  there, not only a flight. A place whose city has no known point counts only when its address names the city.

Declined: a warning for lunch at 19:00. It came from a run that was stopped halfway.

**B, booking, publishing and copying.** Changed:

- Check-in goes back to 14:00 when an earlier fare is chosen or the flight there is deleted. It used to stay at 23:30. An hour the traveler
  chose is kept.
- There is no ride any more from a dinner at the destination to the airport at home, on the day of the flight there. The page and the list
  of fares say that the dinner is before the landing instead.
- A hotel from a booking file gets its pin when Google knows it in one of the cities of the trip. The place of a stay can also be set by hand.
- A run that failed is told on the plan page. Its message was hidden, and with it “Compare with the original” of a copy.
- A stop that only got a pin is not listed as a change. Deleting one of two flights says that the other one keeps the price of both.
- A refusal of a caption names the caption, and goes once the caption or the plan has changed.
- Explore finds “liburan ke bali 3 hari”, “Bali, Indonesia” and “Indonesia”.
- “Compare stays with a pool” goes to Koper. Only the bare request opens the list.

Declined: a button to cancel the check before publishing. The case that never ended is solved below, and a check takes seconds otherwise.
Open: the booking sites open without a filled search until somebody has tried their links (`OTA_PREFILLED_LINKS`).

**C, the connection.** Changed:

- A refusal of the model that will not change by itself (no balance, a wrong key, a request it does not take) ends a check before publishing at
  once, instead of being tried for a day. For Koper it is an error without “Try again”.
- A trip saved by signing in shows up on Saved and Explore without a reload.

Checked live after the round, in a browser at 390 and 1440 px: a new trip while the model refuses, both flights and the hotel of a trip to
Seoul, the searches above. **Not checked live:** everything listed as such in round 6, and the pin of a hotel from a file.

# Snaptrip Design

How Snaptrip looks and behaves, and why. Product behaviour is in `.agents/PRD.md`. The living version
of this document is the kit page: run `pnpm --filter @snaptrip/web dev` and open `/kit.html`.

## 1. The idea

**A precise planning tool with the colours of a holiday.** Snaptrip is used for real decisions about
time and money, so it is compact, aligned and quiet. The warmth comes from two things only: a colour
for each day, and small lit objects that stand for what happens there.

Five rules follow from it.

1. **Compact, never cramped.** Body text is 14 px, controls are 32 or 38 px high, and a stop fits in one
   row. Phones get tighter layouts, not the desktop layout stacked in one column.
2. **Colour means a day.** Each day owns one colour, used on its panel, its stops, its map route and
   its markers. The day number is always shown too, so colour is never the only signal.
3. **Money sits on ink.** Trip cost has the one dark panel in the product. It cannot be confused with a
   day and it is easy to find again.
4. **Objects are accents.** One object per row or panel, 18 to 48 px. The home page plan may show one
   larger object that breaks the panel's edge. They never fill a screen.
5. **Show the product.** The home page opens with a working plan, not with a picture of one.

Two directions were tried and dropped: a grey three-column workspace, which felt like office software,
and large illustrations with a big mascot, which felt like a toy. New screens stay between them.

Avoid: uppercase labels, dots between facts, arrows after link text, one highlighted word in a title,
equal grey cards in a grid, decorative blobs, large empty areas, more than two tinted panels in view
unless each is a day.

## 2. Colour

Tokens live in `apps/web/src/styles/app.css` and `days.css`.

| Token | Value | Use |
| --- | --- | --- |
| `mist` | `#f6f7f9` | Page |
| `paper` | `#ffffff` | Cards, sheets, controls |
| `well` | `#eef0f3` | Controls on paper, hover, placeholders |
| `rule` | `#e4e7ec` | Hairlines between rows of one list |
| `ink` | `#16181d` | Text, main buttons, selected state, the money panel, focus ring |
| `slate` | `#5e6470` | Secondary text on mist and paper |
| `signal` | `#1d5fd8` | Links and neutral information |
| `ok`, `warn`, `stop` | each with a `-wash` | Status, always with words or an icon |

| Day | `tint` (panel) | `line` (route) | `deep` (text and pills) |
| --- | --- | --- | --- |
| 1 | `#b3d6ff` | `#2672dd` | `#0c2f60` |
| 2 | `#c0ec7d` | `#568f0e` | `#213b07` |
| 3 | `#ffc9e3` | `#d43a85` | `#62103c` |
| 4 | `#ffdd6e` | `#a07400` | `#453200` |
| 5 | `#aae8d5` | `#0b8a74` | `#073f35` |
| 6 | `#ffc8ab` | `#cf5518` | `#5c2307` |
| 7 | `#d6c9ff` | `#7850cf` | `#321968` |

Day 8 starts again at day 1. `day-0` is neutral, for parked stops. Put a `day-N` class on a container
and use `tinted` for its panel, `text-deep` and `bg-line` inside it. `tinted` is lit from the top left
and glides when the day changes. On a tint, text is `deep` or `ink`, never `slate`.

The feed follows the same rule: “One day in Seoul” has the colour of the day it shows. A trip without a
cover photo opens with its first day instead of a stand-in picture.

Money parts are lime for paid, yellow for booked and payable later, and blue for still to book. A cost
split by what it is for has a fixed colour per category: flights blue, stay violet, rides mint,
activities pink, food apricot. Both appear only on ink and always with their label.

The product has one light theme.

## 3. Type

**Instrument Sans** for everything. Titles and amounts use the `display` class: weight 600 and tight
tracking. Numbers are tabular.

| Size | Use |
| --- | --- |
| `5xl` 52 px | The home page headline from 1024 px |
| `4xl` 36 px, `3xl` 28 px | Page titles, trip total |
| `2xl` 22 px | Section and day titles |
| `xl` 18 px | Panel titles, dialogs |
| `lg` 16 px | The prompt, introductions on wide screens |
| `base` 14 px | Body, stop names, controls |
| `sm` 13 px | Details |
| `xs` 12 px | Tags, times on a tint |
| `2xs` 11 px | Weekdays, tab bar labels, stop numbers. Nothing smaller |

Sentence case everywhere.

## 4. Shape, space and depth

- Radii go from the outside in: `2xl` 24 px for hero panels, dialogs and sheets, `xl` 18 px for cards,
  `lg` 14 px inside cards, `md` 10 px for fields and object tiles, `sm` 8 px for small tiles, full for
  buttons and chips.
- White surfaces have a hairline edge and a contact shadow (`shadow-card`). `shadow-raised` is for the
  prompt and hovered cards. Menus and the tab bar use `shadow-float`, dialogs `shadow-lift`.
- A tinted panel has 8 to 14 px of padding and holds white rows with a 4 px gap. A card has 6 px around its
  photo.
- One content width: the `page` class, 1280 px, with 16 px margins on phones and 28 px from 768 px.
- Actions that stay at the bottom of a scrolling dialog stand on the `foot` utility, which fades what passes
  under them.
- Touch targets are at least 44 px. `hit` extends a smaller control without changing how it looks.

## 5. Signature parts

| Part | Where | What it says |
| --- | --- | --- |
| `DayStrip` | On a day panel | Every day with its date, and dots for stops when some days are fuller than others. The selection slides and the panel takes the day's colour |
| `EstimatePanel`, `EstimateStrip` | Home | The same ticks for a plan with nothing booked, one colour per kind of cost |
| `CostPanel` | Story, publish | The cost per person in the same ticks, and how far to trust it: paid, estimate, or at least |
| `TripBar` | Remix setup, trip lists on phones | A segment per day in its colour, as wide as the day is full |
| `DayBlocks` | Trip lists, stories without photos | Days as equal numbered blocks; dots say how full each one is |
| `MoneyPanel`, `MoneyStrip` | Trip, home | Ticks of equal value for paid, payable later, still to book and what is left. A line marks the budget when it is exceeded |
| `StopRow`, `RideRow` | Schedule | A stop is a row; the ride hangs on the line between two object tiles |

## 6. Objects

Drawn in `apps/web/src/ui/objects.tsx` on a 96 unit grid: simple shapes, round corners, three tones per
object, no outlines. One shared filter (`ObjectLight`, rendered once per page) lights all of them from
the top left, so they read as one set.

- `objectFor(label, type)` picks one from what the stop is called. When nothing matches it falls back
  to a camera, or a bowl for food. Objects are true to the place: a Balinese gate only for Balinese
  temples, a stone candi for Javanese ones, a torii for shrines, a pagoda, a mosque or a tumpeng where
  they belong. `apps/web/test/objects.spec.ts` keeps the wording rules honest.
- `objectForDay(stops, title)` picks the one in a day's corner: what its stops have most of. Meals, rides
  and beds only count when there is nothing else. The title decides when one of the stops agrees with it.
- A shoe is the way between two stops, or a hike. A walk through a street or market is a stop, so it gets
  what is there to see.
- They sit on a tile in the day's colour, or directly on a tinted panel.
- They are decoration for screen readers. The text next to them always says the same.
- Interface actions use Phosphor icons, never objects.

## 7. Koper

The suitcase (Indonesian: *koper*) is the brand mark and the face of the assistant: 28 px in the header,
24 to 32 px next to the assistant's messages, 64 px on an empty page. Its face is a status light.

| Mood | When |
| --- | --- |
| `ready` | Waiting for you, empty pages |
| `busy` | Planning. The only looping animation in the product |
| `happy` | A plan or change is finished |
| `asking` | You need to answer or approve |
| `worried` | Something failed or does not fit |

### The conversation

- Koper opens beside the plan from 1024 px. Plan, map and Koper stand side by side from 1440 px; below
  that the map becomes a view of its own while Koper is open. On tablets Koper lies over a dimmed page. Closed, its latest word waits in the
  attention slot, and a dot on its face says there is news.
- While it plans, its steps and what it looked up are listed as they happen, and the days it still has to
  fill say so on the plan itself.
- Each answer ends with what changed: stops first, a stop and its price as one line, one Undo for all of
  it. Undo says how much it took back and what it kept because the traveler edited it.
- An answer keeps showing what it changed at that moment. When the stop changed again, it says “Replaced since”
  or “Moved since”.
- Budget, people and dates can be changed in words. A changed fact is one line: what it was, what it is, Undo
  (“Budget Rp 8.500.000 → Rp 5.000.000”). The unit is written once: “3 → 4 nights”.
- New dates are a question with the old and new ones on top, then what moves along, then the bookings that stay
  on the old dates. When a booking would be left behind, “Keep my plan” is the main button. “Work around it” is
  not offered, because there is no other way to have new dates. A day that would come after the flight home is
  named before approving, and the answer offers to fill a day that was added.
- A proposal can be answered with its buttons or in words: “yes”, “no”, “keep my plan”, “work around it”. The page
  does what the button does; the words never go to Koper as a new request.
- While a proposal waits it is the only question: warnings and suggestions come back once it is answered.
- The card of a first draft keeps the days and stops it had then, up to five days in one row, more in two even
  ones.
- An answer starts with the fact that was asked for (“You land at 17:00”), and the text adds what the title
  does not say.
- What still does not fit after a turn stands under it, each with its fix. Koper only smiles when the
  days it touched work. The plan moves to the changed day and marks the new stops for a moment.
- An approval asks one question as its title (“Move your booked flight?”), then shows old and new. When
  the change breaks something, “Work around it” is the main button and approving is second.
- An open approval is never buried: a line above the message box names it once its card is out of view, and
  the attention slot shows it before anything newer. Many stops with one cause are named in one warning.
- “Undo that” in words is the Undo button of the last answer.
- An answer to a proposal reads as a fact (“Nusa Air stays at 07:50”), never as the question again.
- A request Koper cannot do is answered with what it can do, never with a report nobody asked for.
- A question comes with choices and can also be answered in words. A change that needs approval shows
  what would be different and why it asks.
- Stop is always in reach. Writing during a run turns the button into “Stop and send”.

### Choosing and booking

- Flights and stays are compared in a dialog of `ChoiceCard`s. The chosen one says what it changes in the
  budget and in the day before anything is saved.
- What a choice would break is repeated next to the button that makes it, and then a saving is not green.
- The comparison opens on what is in the plan, ready to book. An offer that would break the plan says so in the
  list, before it is chosen.
- A fare found for other dates or another number of people says so (“Fare for 2 travelers”) and offers
  “Check again”. Opening the comparison searches again by itself.
- “Search on” names a booking site that opens with the trip filled in; “Open” one that does not, with
  a button to copy the details. The dialog closes, so the question is there on the way back. Coming back asks once whether it was booked; nothing is
  marked paid without an answer.
- A booking file is checked next to its pages. A flight is one row: date, times and number, with only what
  differs in semibold and the plan's old value struck through below. Each row links to its page, and what
  matches stays quiet. Values that are hard
  to read are open fields.
- The stay in the plan is marked “In your plan”, has the plan's own price and is chosen when the comparison
  opens. For another place the travel times are said to be unknown, not that the day still fits.
- A copied trip lists what Koper changed first, each with “Put back”, then what stayed the same.

## 8. Motion

- Answers to an action take 150–280 ms on `ease-settle`.
- Every press shows its result at once and is corrected if the server refuses. Results that are being
  replaced stay in place, dimmed, until the new ones are here.
- The one staged moment is a plan arriving: its object lands, stops follow 80 ms apart, budget ticks
  change colour in a row and the total counts to its new value. It plays on the home page when an example is chosen.
  Nothing animates on scroll.
- Opening a trip grows its photo from the card into the cover with a view transition. The card also
  hands over the title, and pointing at it fetches the story, so the page never opens empty.
- A new trip shows the outline of its page, then the traveler's own sentence over the days being set up.
  Nothing says “Nothing planned yet” while planning is on its way.
- The outline of a page has the shape of the page, Koper's panel included, so nothing moves when it arrives.
- With reduced motion, everything appears at its end state.

## 9. Words

- Say what happened and what to do next. “Trips could not be loaded. Check your connection and try
  again.”
- Buttons name the result: “Plan this trip”, “Move 2 stops later”. The same verb returns in the toast.
- Money is always `Rp 1.250.000`, and says if it is for one person or for everyone.
- Every price says what it is: estimate, live fare with its age, your price, or paid. Cards that are
  compared at a glance shorten it: “Est. Rp 2,6 jt / person”.
- Facts are written out, not coded in icons: “By Snaptrip, 63 uses”.
- A public price says how sure it is: “Paid”, “Est.” or “From” when many stops have no price.
- A message stays five seconds, longer when it offers an action, and waits while it is pointed at. It
  leaves with the page it belongs to.
- Times are 24 hour. A range is “08:30 – 10:30”.

## 10. Layout

| Width | Browse pages | Trip |
| --- | --- | --- |
| under 640 px | Two columns of cards; day and route cards take both. Filters open in a sheet. Floating tab bar | One view at a time, tab bar for Plan, Map, Budget and Koper |
| 640–1023 px | Three columns | Plan with Map or Budget one tap away |
| from 1024 px | Four columns; search and filters in one row, interests below | Plan beside the map. Koper opens next to them |

Everything works at 360 px, with a keyboard and without dragging.

A story shows two days side by side from 1088 px, read left to right, and panels in a row are equally
high. The last of an odd number takes the whole row. On phones a strip with the days stays at the top
while reading. Without photos the days are the cover: one panel per day in its colour, with the object of that
day, up to seven. No stock picture stands in for a photo the traveler did not take. Photos open full screen on ink.

Feed cards of all kinds share one build: rows of about 44 px, then the price and who made it on the last
two lines. In a row with a taller card the photo grows, never the space around the words. Titles have at
most two lines on a card and 70 characters when published. Controls that stay on screen while scrolling get a hairline across the page once they are
pinned, and carry any filter that scrolled out of sight.

My trips opens with the next trip: the days to go stand on a photo of the destination. The other trips are
rows with a 48 px photo, and with their date where no photo exists. The room for a photo is kept while it
loads, so nothing jumps.

While a dialog is open, messages appear at the top of the screen, clear of its buttons, and their Undo works
without closing it. The check of a booking file shows the file and the details side by side from 768 px. Each
scrolls on its own and the buttons stay in view.

A dialog opens with focus on itself, or on its first field with a keyboard at hand. Closing it returns
focus to what opened it. A form that is refused moves to the first field to fix. When a row disappears,
focus goes to its neighbour, never to the top of the page.

Fields have a full `edge` border, so they are visible to everyone. One of a few answers is a
`ChoiceCard`: a round mark on the left and an ink border when chosen, so it never looks like a field or a
button. Anything that can be taken back offers Undo instead of asking first.

### The trip page

- One attention slot under the trip details shows the single thing that needs the traveler now: unsaved
  edits, a clash with another tab, Koper at work or asking, a booking to confirm, a file to check, travel
  times that could not be checked. Never two at once, in that order.
- A stop opens in place: time, price, place, lock, notes and every way to move it. Details that need a
  comparison (a ride, a price that counts for several nights) open in a dialog.
- A whole stop can be dragged, at once with a mouse and after a short hold with a finger. It can be
  dropped on another day in the strip; the card steps down there so the day stays in view. `Alt` with the
  arrow keys and the stop's menu do the same.
- A moved stop gets a time that fits its new neighbours. The message says the new time and offers Undo.
- Numbers on stops are the numbers on the map. Flights and stays have none. Pointing at one marks the other and never moves the map.
- The save state sits next to the trip's name. “Not saved” leads to the way out.
- The trip opens with a photo of its destination, taken from the curated trips. On wide screens it carries
  the trip's name in 28 px, which moves into the header once the photo has scrolled away. One line of facts
  under the name opens the details, where the photographer is credited. Only what is missing or assumed by
  Koper is a chip. The cost strip next to it is as wide as the map below; on phones the two are one card
  with 104 px of photo and the name in 22 px. The map view keeps only a thin strip, because it needs the
  height.
- When the rides may use up what is left of the budget, the strip says up to how much they may cost, in amber. On
  a phone that is the line below the bar. The amount left is never cut.
- From 1280 px on, the kinds of cost stand in two columns, so a long trip is not one long list. The “To book”
  filter has no count, because it holds estimates too, and says so in one line.
- The budget opens without the photo. Money is its subject. While Koper makes the plan, the cost strip says
  “Estimating”, never Rp 0.
- A finding next to a stop says only what is wrong (`onStop`); anywhere else it names the stop
  (`message`).
- An open stop starts with what you can do with it, then its times, price and note.
- The other days wait under the open one in their own colours: all of them on large screens, the next one on a
  phone. The days that follow come first, then the earlier ones under “Earlier”.
- After a landing the ride says when you are there (“There about 13:10”), not when to leave. Nobody waits at an
  airport for a check-in time.
- A cost in the budget has the name of its stop. The name on the booking follows when it is another one.
- A stop nobody knows the price of offers “Add price” in its row: always on touch, on hover with a mouse. The cost
  strip counts them at every width.
- A ride line says how long, when to leave and roughly what it costs, in that order and with only the first in
  semibold. The range is in the dialog.
- A price in the plan has a word under it only when something is settled: “Paid”, “Pay later”, “Same
  booking”. A total with nothing booked yet is called an estimate.
- The ticks of the cost strip always come with what their colours mean.
- Stops without a day live under “Ideas”, the last entry of the day strip. They cost nothing until they have
  a day, and the budget lists them apart.
- A day without stops is a white panel with a dashed edge in its colour, so a free day never looks planned.
- Messages about an action appear at the bottom, beside Koper and never over it.
- A stop that is opened scrolls until all of it is in view.
- Before a trip has a day, the page is one question or one invitation. It has no view switch, strip or
  Publish button until there is something behind them.
- A day with something to fix has a small orange mark in the strip (`warn-mark`). A finding comes with its
  fix: a ready change when code can make it, otherwise “Ask Koper to fix it”. Several clashes on one day share one
  button that fixes them together.
- While a stop is dragged over the days it shrinks to a tag and the list holds still, so there is one
  place it can land.
- Undo in the header covers every change, Koper's turns included, and its label names the change.
- Money left is said “before rides”, because rides are paid on the way and never part of the total. It turns
  yellow when the rides may use it up.
- What Koper changed looks like the plan: the stop's object on its day's colour with day and time. A whole
  new plan shows as its days. Each one leads to its place.
- “Ask Koper” leaves the header while the panel is open. The panel has its own Close button.

A row of chips or days that scrolls sideways fades at the side where more is waiting (`rail`).

## 11. Google Maps

- Google content is shown only with a Google map or with the Google Maps credit.
- Routes for walking, cycling and two-wheelers carry Google's beta notice.
- Public stories show objects and photos, never a map.

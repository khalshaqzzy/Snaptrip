# Snaptrip Design

How Snaptrip looks and behaves, and why. Product behaviour is in `.agents/PRD.md`. The living version
of this document is the kit page: run `pnpm --filter @snaptrip/web dev` and open `/kit.html`.

## 1. The idea

**Snaptrip packs your trip.** The assistant is a suitcase called Koper (Indonesian for suitcase), and
everything it packs is a drawn object: a split gate for temples, tumpeng for food, a scooter for the
ride between them. A plan reads as a row of things to look forward to, not as a table.

Four rules follow from it.

1. **Objects and Koper carry the personality.** Everything around them stays plain: flat white cards,
   one text colour, no gradients, no decoration without a job.
2. **Colour means a day.** Each day owns one colour, used on its panel, its stops, its map route and
   its markers. The day number is always shown too, so colour is never the only signal.
3. **Money sits on ink.** Trip cost has the one dark panel in the product. It cannot be confused with a
   day and it is easy to find again.
4. **One thing at a time.** A screen has one main subject. Secondary tools open when asked for.

Avoid: dashboards of equal panels, uppercase labels, small grey labels above titles, dots between
facts, arrows after link text, shadows under cards, photos behind text.

## 2. Colour

Tokens live in `apps/web/src/styles/app.css` and `days.css`.

| Token | Value | Use |
| --- | --- | --- |
| `mist` | `#f4f5f7` | Page |
| `paper` | `#ffffff` | Cards, sheets, controls on mist or on a day colour |
| `well` | `#eceef2` | Controls on paper, placeholders |
| `rule` | `#e3e6eb` | Hairlines, only between rows of one list |
| `ink` | `#17181c` | Text, main buttons, the money panel, focus ring |
| `slate` | `#5c616c` | Secondary text on mist and paper |
| `signal` | `#1d5fd8` | Links and neutral information |
| `koper` | `#ff7a4d` | Koper only. Never a button or a status |
| `ok`, `warn`, `stop` | each with a `-wash` | Status, always with words or an icon |

| Day | `tint` (panel) | `line` (route) | `deep` (text and pills) |
| --- | --- | --- | --- |
| 1 | `#a9d0ff` | `#2b78e4` | `#0b2f63` |
| 2 | `#b9ec6b` | `#5b980d` | `#233f05` |
| 3 | `#ffc4e2` | `#dd3f8a` | `#6a1040` |
| 4 | `#ffd95a` | `#a97a00` | `#4a3500` |
| 5 | `#9fe6d0` | `#0c8f78` | `#064237` |
| 6 | `#ffc09f` | `#d9591a` | `#632405` |
| 7 | `#d0c0ff` | `#7e57d6` | `#35186f` |

Day 8 starts again at day 1. `day-0` is neutral, for parked stops. Put a `day-N` class on a container
and use `bg-tint`, `text-deep` and `bg-line` inside it. On a tint, text is `deep` or `ink`, never
`slate`.

In places without days (the hero and the feed) the same seven colours are used for variety. Neighbours
never share one.

Money parts are lime for paid, yellow for booked and payable later, and blue for still to book. They
appear only on ink and always with their label.

The product has one light theme.

## 3. Type

- **Gabarito**, bold: titles, prices, times that matter. Class `display`.
- **Figtree**: everything else. Numbers are tabular.

| Size | Use |
| --- | --- |
| `5xl` 76 px | The question on the home page |
| `4xl` 48 px | Page titles on wide screens, trip total |
| `3xl` 36 px | Page titles on phones, day titles |
| `2xl` 28 px | Card titles on a colour, dialogs |
| `xl` 22 px | Card titles, facts |
| `lg` 17 px | Stop names, introductions |
| `base` 15 px | Body and controls |
| `sm` 13 px | Details |
| `xs` 12 px | Tags and map credits, nothing smaller |

Sentence case everywhere. Titles have no full stop.

## 4. Shape, space and depth

- Radii go from the outside in: `2xl` 40 px for the hero, dialogs and sheets, `xl` 28 px for cards,
  `lg` 20 px for things inside cards, `md` 14 px for object tiles and fields, full for buttons.
- A coloured panel holds white rows with 10 px around them and 6 px between them.
- Cards are flat. Only things that float over the page have a shadow (`shadow-float`, `shadow-lift`).
- Page margins are 16 px on phones and 32 px from 768 px. Coloured full-width panels go 8 px further out.
- Touch targets are at least 44 px. `hit` extends a smaller control without changing how it looks.

## 5. Objects

Drawn in `apps/web/src/ui/objects.tsx` on a 96 unit grid: flat shapes, round corners, three tones per
object, no outlines. `objectFor(label, type)` picks one from what the stop is called. When nothing
matches it falls back to a camera, or tumpeng for food.

- On a day colour or on a tile in the day's `tint`, from 28 px up.
- One object per stop or ride. In a summary, at most three.
- Objects are decoration for screen readers. The text next to them always says the same.
- Interface actions use Phosphor icons, never objects.

## 6. Koper

| Mood | When |
| --- | --- |
| `ready` | Waiting for you, empty pages |
| `busy` | Planning. The only looping animation in the product |
| `happy` | A plan or change is finished |
| `asking` | You need to answer or approve |
| `worried` | Something failed or does not fit |

Koper appears once per screen, next to what it is about. It never speaks in jokes, never apologises and
never covers content.

## 7. Motion

- Answers to an action take 150–280 ms on `ease-settle`.
- Objects land with `animate-drop` on `ease-spring`, 60–70 ms apart. Used when a plan or an example is
  packed, not on scroll.
- Opening a story keeps its photo in place with a view transition.
- With reduced motion, everything appears at its end state.

## 8. Words

- Say what happened and what to do next. “Trips could not be loaded. Check your connection and try
  again.”
- Buttons name the result: “Plan this trip”, “Move 2 stops later”. The same verb returns in the toast.
- Money is always `Rp 1.250.000`, and says if it is for one person or for everyone.
- Every price says what it is: estimate, live fare with its age, your price, or paid.
- Times are 24 hour. A range is “08:30 to 10:30”.

## 9. Layout

| Width | Browse pages | Trip |
| --- | --- | --- |
| under 640 px | One column, dark tab bar at the bottom | One view at a time, tab bar for Plan, Map, Budget and Koper |
| 640–1023 px | Two columns | Plan with Map or Budget one tap away |
| from 1024 px | Three columns | Plan beside the map. Koper opens next to them |

Everything works at 360 px, with a keyboard and without dragging.

## 10. Google Maps

- Google content is shown only with a Google map or with the Google Maps credit.
- Routes for walking, cycling and two-wheelers carry Google's beta notice.
- Public stories show objects and photos, never a map.

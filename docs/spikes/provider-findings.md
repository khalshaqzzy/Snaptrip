# Provider findings

Checked live on 27 December 2026 with the scripts in `scripts/spikes/`. Samples are small: they show
what works, not service levels. No Google Maps content was stored.

| Provider | Decision | Main risk |
| --- | --- | --- |
| DeepSeek | Go, for the agent, web research, booking files and the check before publishing | One provider for everything a model does |
| Vertex AI | No longer used (ADR 0011) | — |
| Kiwi MCP | Go, only with cache and fallback | Most calls failed |
| Google Maps | Go | Regional gaps, listed below |
| OTA links | Fallback until checked by hand | Scripts are blocked, so no template is verified |

## DeepSeek (`https://api.deepseek.com`)

Checked live on 28 and 29 December 2026 through the app itself. The numbers are in ADR 0011.

- The model id is `deepseek-flash`, served by DeepSeek-V4.1-Flash-1214. The dated release cannot be pinned. It takes text and pictures
  (JPEG, PNG, GIF, WebP; at most 1,024 tokens each). `deepseek-v4-pro` is the only other chat model, takes text only and costs three to
  four times as much. There is no model that makes pictures.
- With tools, `reasoning_content` of every earlier assistant message must be sent back, or the request fails with 400.
- In thinking mode `tool_choice` may only be `auto` or `none`, and `temperature` has no effect.
- `reasoning_effort` is `none`, `low`, `high` or `max`. The app uses `high`.
- Thoughts count towards `max_tokens`. A limit made for the answer alone cuts it off.
- `response_format: json_object` promises JSON, not its shape, and an answer can be empty.
- PDF files cannot go into a chat. `POST /v1/tools/ocr` returns their text by page in 2 to 3 s, keeps nothing, costs 0.225 US dollars per
  1,000 pages, answers 429 above 15 files at once, and can report a failure with status 200. Measured later: 429 comes already at three or
  four files at once, and 5 of 12 answers had a page without its text. Asking again helps.
- `POST /v1/tools/search` answers in about 0.4 s with summaries and a score; `lang:id,en` in the query sets the languages. 0.75 US
  dollars per 1,000 searches.
- Content it does not accept comes back as status 400 “Content Exists Risk”, or with `finish_reason: content_filter`.
- 402 means the balance is used up. It does not pass by itself, so it must not be retried.
- Prices double on weekdays from 01:00 to 04:00 and 06:00 to 10:00 UTC. The app always counts the higher price.

## Vertex AI (`global` endpoint, no longer used)

Kept for comparison. One more finding from the app: a schema with `maxItems: 50` on a list of objects is refused with 400.

`gemini-3.8-flash` was the main model until ADR 0007 replaced it. Its results stay here for comparison.

| Role | Model | Evidence |
| --- | --- | --- |
| main model, no longer used | `gemini-3.8-flash` | 3 parallel tool calls, thought signature kept across turns, grounding with Search Suggestions, PDF extraction |
| `VERTEX_MODEL_FAST` | `gemini-3.5-flash-lite` | Same checks; two-page PDF to correct JSON in about 1.5 s |
| `VERTEX_MODEL_IMAGE` | `gemini-3.1-flash-image` | PNG in about 9–10 s |

- `gemini-helium` and `gemini-4-carbon` answered 429 on every attempt in the new project.
  `gemini-4-neon` and `gemini-4-hydrogen` passed a few checks at first; their tool-call check always
  answered 429. Try them again before relying on them.
- **First streamed chunk from the main model took 2.3–13.9 s** over seven runs; `gemini-3.7-flash`
  was no steadier. The 2-second progress target cannot depend on model output: the server must send
  its own first progress event, and use the fast model for the initial brief.
- The sample PDF (one round trip over two pages) gave one booking, two segments, one total, correct
  source pages, and no passport number.

## Kiwi MCP (`https://mcp.kiwi.com`)

- The tool is named `search-flight`. `feedback-to-devs` must stay hidden from the model.
- **A failure looks like success:** HTTP 200, `isError: false`, `resultsCount: 0` and
  `error: "Something went wrong."`. Treat a non-null `error` as an outage, never as "no flights".
- Most searches failed. CGK–YIA and CGK–DPS each worked at least once, in 1.5–3.3 s, and the last
  four calls all failed.
  Failures came back in under a second, even with 5 s between calls. The cause is unknown; a rate
  limit is likely.
- Prices are decimals for the whole party (`3951717.999` for two), so round once and never multiply.
- One response is about 62 KB for 15 results. Compact it before it reaches the model.

## Google Maps Platform

One city-centre pair per city; "empty" means HTTP 200 without a route.

| City | Drive | Transit | Two-wheeler | Walk | Bicycle |
| --- | --- | --- | --- | --- | --- |
| Jakarta, Bali, Yogyakarta | yes | yes | yes | yes | **empty** |
| Singapore | yes | yes | yes | yes | yes |
| Tokyo | yes | **empty** | **empty** | yes | yes |
| Seoul | **empty** | yes | **empty** | **empty** | **empty** |
| Paris | yes | yes | **empty** | yes | yes |

- Bicycle needs an estimate or a custom duration in Indonesia. `REGION_MODES` in
  `packages/shared/src/transport.ts` holds this table.
- Singapore and Seoul answer transit rides with `transitFare: {}`, without a currency or an amount. Treat the fare as optional.
- Working field masks: `routes.duration`; `places.id,places.location`;
  `id,regularOpeningHours.periods,utcOffsetMinutes`.
- Key separation was tested: the browser key is refused by Places, and the server key by Geocoding.

## OTA links

Traveloka and tiket.com answered 403 to a script and Booking.com answered 202, including on their
plain home pages, so this says nothing about the templates. Until someone opens the URLs in
`scripts/spikes/ota.mjs` on desktop and mobile, link to each site's search page.

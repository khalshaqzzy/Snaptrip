# ADR 0011: One provider for conversation, web research and files

- **Status:** Superseded by [ADR 0012](0012-vertex-gemini-3-8-flash.md)
- **Date:** 29 December 2026

## Context

ADR 0007 moved the agent loop to DeepSeek and left three jobs with Gemini on Vertex AI: web research with Google Search, reading
booking files, and the check before publishing. Its reason was that DeepSeek accepts no files and cannot search. Both are no
longer true: `deepseek-flash` takes pictures, an OCR service returns the text of a PDF page by page, and a search service
returns pages with a summary and a score. Files in the code were also named after vendors, which made a change of provider look
bigger than it is.

## Decision

Snaptrip uses DeepSeek for everything a model does. Vertex AI, its package, its service account and its settings are gone.
Classes and files are named after their role.

| Role | Class | Service |
| --- | --- | --- |
| Conversation and tools | `ChatModel` (`ai/chat-model.ts`) | Chat Completions, `deepseek-flash` |
| Web research | `WebSearch` (`ai/web-search.ts`), `Research` (`agent/research.ts`) | Search, then one question to the model without tools |
| Booking files, check before publishing | `Reader`, `ModelReader` (`ai/reader.ts`) | Pictures go to the model; a PDF goes through OCR first |

`DEEPSEEK_REASONING_EFFORT` is `high` for all of them.

## Rationale

- One key, one bill, one daily limit and one privacy statement.
- The search returns pages, not an answer. Our own question decides what is used, and only pages that the answer names are shown
  as sources. No page has to show a widget of the search engine.
- The OCR service keeps no copy of a file. The Files API would, until it is deleted.
- Pages keep their numbers through OCR, so the review can still point to the page a price stands on.

## Measured on 29 December 2026

| What | Result |
| --- | --- |
| First plan | 3 days without fares: 39 s with effort `high`; 4 days with fares: 50 and 66 s with `low` |
| Change with research and places | 13 s; an answer with research 5 s; a question about the plan 3 s |
| Sample PDF with two bookings | 14 of 14 readings right, about 4.5 s |
| Photo of a boarding pass, large and as a small corner of a photo | refused 16 of 16 times |
| Curated photos | let through 8 of 8 times |
| Cost of a first plan | less than 0.03 US dollars |

## Alternatives considered

- **Keep Vertex AI for files:** it was faster (2 s), but it needs a second account, a key file on the server and a second provider in
  the privacy text. It had also refused our answer schema with a 400 that no test had seen.
- **Upload to the Files API and refer to it:** keeps files of travelers at the provider and needs a deletion that can fail.
- **Read the text layer of a PDF ourselves:** free, but scans and pictures inside a PDF have none.
- **The web search tool inside the chat:** cannot be combined with our own tools in one question.

## Implementation details

- The answer format guarantees JSON, not its shape. The schema is written into the instructions, the answer is checked with Zod, and
  an empty answer is asked for once more.
- What the model thinks counts towards the limit of tokens, so limits are several times the length of an answer.
- DeepSeek refuses some content itself, with status 400 or `content_filter`. This is not an outage: Koper asks for other words, a
  booking file counts as unreadable, and a story is not published.
- At most 15 files are recognized at the same time for one account. 429 and 503 are tried twice more.
- File names stay on our server, because they can hold the name of a person.

## Consequences

- Booking files and photos meant for publishing go to DeepSeek. The page says so where a file is added.
- There is no model that makes pictures. An illustrated cover for stories without photos needs another provider and a new decision.
- When DeepSeek is down, planning, files and publishing stop together. Everything done by hand keeps working.

## Validation plan

- Unit tests of `ModelReader` with a replaced service: pictures, pages, failures inside status 200, empty answers, refusals.
- Integration tests of files, stories and research use doubles of the same interfaces.
- Live: the samples in `content/samples`, a made-up boarding pass and the curated photos.

## Risks

- The public model name moves with releases, so readings can change without a deployment.
- The recognition of text was checked on made-up files only. Real confirmations of Indonesian sellers should be tried before a
  wider use.

## Follow-up work

- Try confirmations of real sellers, scans and screenshots.

# ADR 0007: DeepSeek for the agent loop

- **Status:** Accepted, not yet checked against the live service
- **Date:** 28 December 2026

## Context

The agent loop was planned on `gemini-3.8-flash` through Vertex AI. In the provider check its first streamed chunk took between
2.3 and 13.9 seconds, and newer models answered 429. The owner of the product chose DeepSeek-V4.1-Flash, release 1214, used
through the standard OpenAI Chat Completions format that DeepSeek documents.

## Decision

The loop that talks to the traveler and edits the trip runs on DeepSeek. Vertex AI keeps the three jobs DeepSeek cannot do or
that need Google: reading booking files (PDF), `web_research` with Google Search, and images. The check before publishing stays
there too, because it is a short call that uses the same reader.

| Setting | Value |
| --- | --- |
| `DEEPSEEK_API_KEY` | Secret, server only |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` |
| `DEEPSEEK_MODEL` | `deepseek-flash`, the public name of DeepSeek-V4.1-Flash-1214 |
| `DEEPSEEK_REASONING_EFFORT` | `low` |

`VERTEX_MODEL_MAIN` is gone. `VERTEX_MODEL_FAST` and `VERTEX_MODEL_IMAGE` stay.

## Rationale

- The format is the one most tools and test doubles speak, so the provider can change again by configuration.
- Parallel tool calls, streaming and a context of a million tokens cover what the loop needs.
- A low reasoning effort suits a conversation in which someone waits. The higher levels are one setting away.

## Alternatives considered

- **Stay on Gemini for everything:** rejected by the product owner.
- **DeepSeek for everything:** not possible. It does not accept PDF files, and its web search cannot be combined with tools.
- **An agent framework:** rejected. The rules of a trip are enforced by our own engine on every edit, and a framework would add a
  second place for limits, retries and history.
- **`deepseek-v4-pro`:** slower and dearer than a planner needs.

## Implementation details

- The `openai` package with another base URL, streaming, `stream_options.include_usage` and `reasoning_effort`.
- Within a run every assistant message goes back whole: text, `reasoning_content` and `tool_calls`. DeepSeek answers 400 when the
  reasoning is missing. It is held in memory for the run only, and never stored, logged or shown.
- While the model thinks, `tool_choice` may only be `auto` or `none`. Nothing relies on forcing a tool; the last round of a run is
  sent without tools.
- Arguments of a tool call arrive in pieces, matched by `index`. A call is run only after the answer ended with `tool_calls` and its
  arguments pass our schema. An answer cut off by `length` never runs its calls.
- 429, 500, 503 and lost connections are tried again a few times, and only before any text was shown. 400, 401, 402 and 422 are
  final. 402 means that the account is empty.
- `user_id` is a hash made for this purpose, never an account id, name or address.

## Consequences

- Messages of travelers and the content of their trips go to DeepSeek. The privacy text of the product has to name it.
- Google Maps content must not reach DeepSeek: no names, addresses, hours, durations or coordinates. The tools return only
  what the server worked out from them, such as “fits”, “tight” or “closed at that time”. The start time of a stop counts as such
  an outcome, also when the server moved it into the opening hours ([ADR 0009](0009-agent-loop.md)).
- The public name moves with DeepSeek's releases, so the behaviour can change without a deployment.
- Costs are counted from the reported tokens, against a daily limit of our own. One person can use 40% of it.

## Validation plan

- Tests run the loop against a replaced server that speaks the same format, with split arguments, parallel calls, cut answers,
  rate limits and lost connections.
- `scripts/spikes/deepseek.mjs` checks the live service once a key exists: parallel calls, reasoning sent back, timing and usage.

## Risks

- Nothing was measured yet. Speed and the quality of plans in Indonesian and English are unknown.
- One provider for the loop. When it is down, planning stops and everything done by hand keeps working.

## Follow-up work

Run the live check, record it in `docs/spikes/provider-findings.md`, and compare the efforts `low` and `high` on a first draft.

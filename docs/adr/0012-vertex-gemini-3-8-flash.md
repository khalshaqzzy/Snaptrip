# ADR 0012: Vertex AI Gemini 3.8 Flash (medium) with streamed reasoning summaries

- **Status:** Accepted, built, and smoke-checked against live Vertex AI (`gemini-3.8-flash`, `medium`)
- **Date:** 29 December 2026
- **Supersedes:** [ADR 0007](0007-deepseek-for-the-agent-loop.md) and [ADR 0011](0011-one-model-provider.md)

## Context

[ADR 0011](0011-one-model-provider.md) moved all model workloads to DeepSeek (`deepseek-flash`). In live use, four gaps surfaced:

1. **Balance exhaustion and separate billing:** DeepSeek ran on a separate prepaid balance that emptied on 29 December 2026, halting planning, booking extraction and publishing simultaneously.
2. **PDF OCR fragility:** DeepSeek chat does not accept PDFs, requiring `/v1/tools/ocr`, which hit 429 at 3–4 concurrent files and returned blank pages on 5 of 12 runs.
3. **Factual accuracy and native grounding:** In public benchmarks, `gemini-3.8-flash` leads on factual accuracy (AA-Omniscience ~50.5% vs ~38%) and multimodal document understanding (MMMU-Pro 85.6–89.1%, CharXiv 86.2%), and supports Google Search grounding natively.
4. **User-visible reasoning:** The product owner requested showing Koper's reasoning in a polished UI/UX while keeping opaque model signatures and raw internal payloads hidden.

## Decision

Snaptrip uses **Vertex AI `gemini-3.8-flash`** (`global` endpoint, `thinkingLevel: "medium"`) as the single model provider for every AI role, accessed over Vertex AI's native `v1` streaming REST endpoint (`streamGenerateContent?alt=sse`) through `Web.fetch` and `CloudAuth` (`google-auth-library`).

| Role | Class | Vertex AI capability |
| --- | --- | --- |
| Conversation, tools & live reasoning | `ChatModel` (`ai/chat-model.ts`) | `streamGenerateContent?alt=sse`, `parametersJsonSchema`, `thinkingLevel: "MEDIUM"`, `includeThoughts: true` |
| Stay comparison | `Stays` (`agent/stays.ts`) | Same model with `responseMimeType: "application/json"` and `responseJsonSchema` |
| Web research | `Research` (`agent/research.ts`) | Separate zero-custom-tools call with `tools: [{ googleSearch: {} }]` |
| Booking files & publish safety | `ModelReader` (`ai/reader.ts`) | Native `inlineData` for both JPEG images and PDFs + `responseJsonSchema`, no tools |

### Configuration

| Setting | Default | Purpose |
| --- | --- | --- |
| `GOOGLE_CLOUD_PROJECT` | *(empty = model disabled)* | Dedicated Snaptrip GCP project ([ADR 0002](0002-google-cloud-keys-and-quotas.md)) |
| `GOOGLE_CLOUD_LOCATION` | `global` | Uses `aiplatform.googleapis.com` for `global` and `{location}-aiplatform.googleapis.com` otherwise |
| `GOOGLE_APPLICATION_CREDENTIALS` | *(ADC)* | Local service account JSON; omitted on GCP VM when using an attached service account |
| `VERTEX_MODEL` | `gemini-3.8-flash` | Active Vertex AI model ID |
| `VERTEX_THINKING_LEVEL` | `medium` | `low` \| `medium` \| `high` (`minimal` is not supported on `gemini-3.8-flash`) |

## Rationale

- **Unified GCP billing and IAM:** Vertex AI shares the dedicated Snaptrip Google Cloud project and billing account with Google Maps Platform, and on the production GCP VM requires no static key file when using an attached service account.
- **Direct Vertex REST over `Web.fetch` + `CloudAuth`:** Removing the `openai` SDK and calling Vertex AI `v1` REST directly preserves byte-level streaming silence watchdogs (`SILENCE_MS = 30s`, `FIRST_WORD_MS = 75s`), exposes `thoughtSignature`, `part.thought`, `groundingMetadata` and `usageMetadata` without SDK translation gaps, and keeps every external HTTP call testable through `FakeWeb`.
- **Native PDF extraction:** Passing PDFs directly as `inlineData` (`application/pdf`) eliminates intermediate OCR services, blank-page retries, and per-account OCR concurrency limits.
- **Polished reasoning summaries:** `gemini-3.8-flash` with `includeThoughts: true` streams structured, human-readable thought summaries (`**Heading**\n\nExplanation`) early in the turn (first thought chunk ~2.9 s in live checks), reducing perceived wait time while keeping opaque `thoughtSignature` tokens strictly in memory.

## Alternatives considered

- **Stay on DeepSeek (`deepseek-flash`):** Lower per-token price, stronger on some agentic coding suites, but requires maintaining a second billing account, an OCR pipeline for PDFs, and lacks native Google Search grounding.
- **Gemini Developer API (`GEMINI_API_KEY`):** Simpler local auth with one key, but rejected in favor of Vertex AI so production deployments can use GCP IAM / attached VM service accounts and keep billing unified with Maps.
- **`@google/genai` SDK:** Does not accept an injectable per-client `fetch` transport cleanly, which would bypass `FakeWeb` and require separate test doubles for `ChatModel` and `ModelReader`.
- **OpenAI-compatible Gemini endpoint:** Does not cleanly expose native PDF `inlineData`, `groundingMetadata` (`searchEntryPoint.renderedContent`), `thoughtsTokenCount`, or standard `thoughtSignature` part handling.
- **Split thinking effort (`medium` for Koper, `low` for secondary calls):** Kept unified at `medium` via one setting (`VERTEX_THINKING_LEVEL`) for predictability; easy to split later if latency or cost requires it.

## Implementation details

- **Thought signatures vs. thought summaries:**
  - `ChatModel` keeps non-thought `parts` (including `functionCall` and opaque `thoughtSignature`) in memory on `AssistantMessage.parts` for the current run only, echoing them back verbatim on subsequent rounds so Vertex AI never returns HTTP 400. Signatures are never persisted, logged, or sent to the browser.
  - On interactive Koper runs (`onThought` provided), `ChatModel` sets `includeThoughts: true` and streams `part.thought === true` text through `ThoughtRelay` (`apps/api/src/agent/koper.ts`), which coalesces chunks (~400 ms / 180 chars / paragraph boundaries, capped at 12,000 chars per run) into `thought.delta` SSE events persisted in `run_events` for reload replay. Upstream retries emit `reset: true` to replace partial thoughts cleanly.
  - Secondary zero-tool calls (`ModelReader`, `Stays`, `Research`) omit `includeThoughts`.
- **Parallel tool calling & final round:** Consecutive `role: 'tool'` results are grouped into a single `role: 'user'` `contents` entry of `functionResponse` parts (carrying `name` and `id`). On the final round (`mayCall: false`), `tools` remain in the request prefix for implicit context caching while `toolConfig.functionCallingConfig.mode` switches to `'NONE'`.
- **Schema compatibility:** `functionDeclarations` use `parametersJsonSchema` and structured JSON calls use `responseJsonSchema`. A normalizer strips `$schema` and excessive `maxItems` (>40) while Zod remains the authoritative server-side validator.
- **Google Search Grounding & TOS compliance:** `Research.lookUp()` runs a standalone zero-custom-tools call with `tools: [{ googleSearch: {} }]`, returning grounded text, deduplicated `groundingChunks` citations, and `searchEntryPoint.renderedContent` as `searchSuggestionsHtml` on the `research_citations` SSE event. The web app renders `searchSuggestionsHtml` verbatim inside a sandboxed `<iframe>` (`sandbox="allow-popups allow-popups-to-escape-sandbox"`).
- **Cost accounting (`Spend`):** Counts prompt tokens (`$1.50/1M`), cached input tokens (`$0.15/1M`), output + `thoughtsTokenCount` (`$7.50/1M`), and grounded search queries (`$0.014/query`) against `AI_DAILY_LIMIT_USD` using conservative list rates.
- **Safety & errors:** `promptFeedback.blockReason` and safety `finishReason` values map to `finish: 'content_filter'` (`Refused` in `ModelReader`, validation message in `Koper`). `429`, `408`, `5xx`, and transient OAuth token refresh errors retry with backoff; `400`, `401`, `403`, `404`, `422`, and permanent credential/configuration auth errors raise non-retriable `ModelRefused`.

## Consequences

- DeepSeek (`openai` SDK, `WebSearch`, OCR pipeline, and `DEEPSEEK_*` env vars) is removed completely.
- Traveler messages, booking files, and draft story photos go to Google Cloud Vertex AI; the booking upload UI discloses Google Vertex AI as the processor.
- `run_events` stores structured `thought.delta` summaries (never `thoughtSignature` and never Google Maps content, which still never reaches the model).
- `research_citations` includes optional `searchSuggestionsHtml` so historical stored runs remain replay-compatible.

## Validation plan

- Live Vertex AI spike (`scripts/spikes/vertex.mjs`) verifying `gemini-3.8-flash` (`MEDIUM`) on parallel tool calls + `thoughtSignature` + `includeThoughts`, Google Search grounding + Search Suggestions widget, and native multi-booking PDF extraction with `responseJsonSchema`.
- Unit tests (`chat-model.spec.ts`, `reader.spec.ts`, `config.spec.ts`, `apps/web/test/koper.spec.ts`), PostgreSQL integration tests (`koper.spec.ts`, `social.spec.ts`, `contract.spec.ts`), and Playwright E2E journeys across desktop (`1440px`) and mobile (`390px`) with axe checks.

## Risks

- Vertex AI has no hard daily cap in GCP; `Spend` (`AI_DAILY_LIMIT_USD`) and `RUNS_PER_HOUR` remain the primary spending guardrails.
- `gemini-3.8-flash` output + thinking tokens cost more per token than DeepSeek, so `AI_DAILY_LIMIT_USD` should be monitored during heavy demo rehearsals.
- Because all AI roles share one provider, a Vertex AI outage pauses planning, booking file extraction, and publishing while manual editing keeps working.

## Follow-up work

- Run full live end-to-end verification in `pnpm dev` on multi-city 10-day trips, Karimunjawa ferry trips, live web research with Search Suggestions, and real Indonesian booking confirmations.
- Configure a production GCP VM attached service account (`roles/aiplatform.user`) during deployment provisioning so no static service account key file is deployed.

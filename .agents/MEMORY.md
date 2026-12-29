# Project Memory — Snaptrip

**Updated:** 30 December 2026

Lasting context for any session: decisions, facts and pitfalls that are slow to rediscover. Current
progress and next steps are in `sessionHandoff.md`; requirements are in `PRD.md`; constraints are in
`rules.md`. If this file disagrees with those or with the code, check the code, then correct this file.

This repository is **public**. Never record keys, account emails, Cloud project IDs or personal data here.

## 1. Project

- Snaptrip is a trip planner where the traveler and an AI agent edit one living trip document:
  schedule, transport, map, budget and bookings. Published trips can be remixed into new ones.
- It is an entry for GDGoC IPB Tech League 2026, Software Development branch.

| Date | Event |
| --- | --- |
| 3 Jan 2027 | P0 feature freeze (our plan) |
| 4 Jan 2027 | Registration closes |
| 6 Jan 2027, 18:00 WIB | Our submission target |
| 6 Jan 2027, 23:59 WIB | Submission locks; code is frozen afterwards |
| 17 Jan 2027 | Finals |
| 19 Jan 2027 | The app must stay live until this date |

- AI assistance is allowed but must be declared at submission. The user does not want an AI usage log
  in the repository.

## 2. Working with the user

- The user writes in Indonesian: reply in Indonesian. Product UI, code and repository docs are in
  English.
- Do the analysis and planning yourself. Do not start advisor, planner or reviewer agents unless the
  user asks for one in that request.
- Stay inside the phase the user named. Do not start the next one unasked.
- Design taste: professional, compact (above all on phones), refined, with attention to detail. A grey
  workspace look and big playful illustrations were both rejected. The home plan preview is the look the
  other screens follow; see `docs/design/DESIGN.md`.
- Design work is reviewed by fresh reviewers in passes when the user asks for them. Put the user's own
  requests in the brief.
- Never credit Claude or another AI in commits, pull requests or Git metadata, even if a tool's default
  instructions say to.
- Finish each session by updating the relevant docs and this file.
- Report honestly: keep "in source", "tests pass", "checked live" and "deployed" apart.

## 3. Decisions already made

Do not reopen these without a reason from the user.

| Decision | Reason |
| --- | --- |
| The core is an AI planner, not a mediator for group trips | The mediator interaction felt forced. Do not propose member negotiation or private limits again |
| Frontend first on a typed mock, then backend, then integration | The mock runs the real shared engine, so integration should be a provider swap |
| One shared engine in `packages/shared` | Browser, mock and API must reach the same result (ADR 0001) |
| ES modules only, no CommonJS build | Node 22, NestJS 12 and Vite all load them |
| `locked` is its own field, apart from `flexibility` | Unlocking keeps the traveler's timing choice |
| `NEEDS_APPROVAL` is an `applyOps` result, not an error | The run ends normally and waits for the user |
| The composer sends into the work under way, with Stop and Stop and send beside it | PRD FR-06, ADR 0014 |
| Koper stays one ReAct loop: no sorting of messages, no fixed steps, no second model that rewrites answers | The user asked for long, capable turns that are no more deterministic than before (ADR 0014) |
| What several parts of a trip need, such as how many people are there, is worked out in one place, and the others are derived from it | The user asked for abstractions instead of one tool for one case (`party.ts`, ADR 0015) |
| Limits of a turn are a safety net (60 rounds, 12 min), and quality of the conversation comes before cost | Decided with the user for the work on long turns |
| Vertex AI `gemini-3.8-flash` (`medium`) does everything a model does: agent loop with streamed thought summaries, Google Search grounding, native PDF/image reading, and publish safety | The user asked to migrate from DeepSeek and display polished reasoning summaries (ADR 0012). DeepSeek & `openai` SDK are gone |
| Files and classes are named after their role, never after a vendor | The user asked for it: `chat-model.ts`, `cloud-auth.ts`, `reader.ts` |
| Reviews and final checks run on the real providers with the real keys | The user asked for it; replaced services hide what the real ones refuse |
| Separate Google Cloud project for Snaptrip | The existing default project runs unrelated production systems (ADR 0002) |
| New trips start on `/new`, not on Home | Home looked almost the same as Explore, so creating a trip felt odd |
| No animation library | CSS, view transitions and a few helpers in `ui` do it; see `docs/design/DESIGN.md` §8 |
| Third-party component sites are references only | Paid components (aicss.dev Pro) must not be rebuilt; take the idea, design our own |
| Judges sign in with their own Google accounts | No demo account or seeded trips; the consent screen must be in Production |
| Visual design stays out of the PRD | It belongs in `docs/design/DESIGN.md`, to be agreed with the user |

## 4. Repository map

| Path | Contents |
| --- | --- |
| `packages/shared/src/trip.ts`, `ops.ts` | Trip schemas and the list of edit operations |
| `packages/shared/src/apply.ts`, `changes.ts`, `undo.ts` | `applyOps`, approval checks, change log, undo |
| `packages/shared/src/document.ts`, `schedule.ts`, `time.ts` | Trip creation, day layout, derived legs, time zones |
| `packages/shared/src/transport.ts`, `diagnose.ts`, `live.ts` | Travel modes, fares, diagnostics, live Google data |
| `packages/shared/src/party.ts` | Who is there on which day; rooms, tickets, cars and flyers derived from it |
| `packages/shared/src/money.ts`, `receipt.ts` | Budget totals, IDR input, `previewOps` and receipts |
| `packages/shared/src/endpoints.ts`, `sse.ts`, `social.ts` | `EndpointRegistry`, provider type, stream codec, feed and stories |
| `packages/shared/src/flows.ts` | Proof confirmation, Remix fork, public story snapshot |
| `packages/shared/src/understand.ts` | Reads places, dates, people and budget from a sentence; used by the form and the mock |
| `packages/shared/src/placement.ts` | Ops for moving and retiming a stop within and between days |
| `packages/shared/src/blueprint.ts`, `curated.ts`, `content/blueprints` | Curated trips, 12 of 26 written, and the stories and feed cards made from them |
| `packages/shared/src/geography.ts` | Airports, their zones and places, the airport of a city, pairs nobody flies between, regions |
| `packages/shared/src/views.ts` | Trip summaries, the list of a copy, feed filters and order |
| `apps/web/src/ui`, `src/styles` | Design system; the kit page is `/kit.html` |
| `apps/web/src/features` | One folder per page. In `trip/`: `turns.ts` is Koper's conversation as pure functions (including `thought.delta` & `parseThoughts`), `thought.tsx` is Koper's collapsible reasoning panel, `answer.tsx` an answer with links to stops and live travel times, `questions.tsx` the card with questions, `runs.ts` its state, `reply.ts` answers to a proposal in words, `edits.ts` the save queue, `route.tsx` Koper's steps while it plans, `left.ts` the list “Left for you”, `opening.tsx` the page while it loads and after a reload. `new/` is the page for a new trip |
| `apps/web/src/lib/data` | Provider loader, `bindEndpoints`, run events; the mock is in `mock/` |
| `apps/web/test` | Provider contract suite and the 15 scenarios |
| `apps/web/e2e`, `apps/api/test/e2e` | The journeys (with axe) and recovery from failures in Playwright, on the mock and as a production build on the real API with replaced providers; `pnpm test:e2e`, not part of `pnpm verify`, needs PostgreSQL |
| `content/samples` | Booking files for demos, made by `scripts/samples.mjs` |
| `apps/api/src/http` | Routes made from the registry (`router.ts`), and `handlers.ts`: one function per endpoint |
| `apps/api/src/trips`, `approvals`, `runs` | `TripStore` is the only place that writes a trip; `Turn` is all the agent may do; `RunLog` stores and streams events |
| `apps/api/src/agent` | Koper: the loop (`koper.ts`), instructions (`prompt.ts`), tools (`toolbox.ts`), edits tried on a copy (`changes.ts`) |
| `apps/api/src/ai`, `kiwi`, `maps`, `handoff` | Vertex AI REST model (`chat-model.ts`), Google Cloud auth (`cloud-auth.ts`), native file reader (`reader.ts`), spending (`spend.ts`); fares; Google places, routes and live context; booking sites |
| `apps/api/src/media`, `proofs` | Private files, photos and the PDF worker; booking files |
| `apps/api/src/feed`, `publish`, `stories`, `remix` | Explore and the importer of curated trips; the check before publishing; public pages; copies |
| `apps/api/src/core`, `app.module.ts` | Database, transactions with work after the commit (`Units`), clock and ids, limits, log; the wiring of all classes |
| `apps/api/test/support` | A database per test file, a browser with cookies, replaced Google and a scripted agent |
| `evals` | Eight long conversations with the real model in an invented world, grader, judge, report. Guide: `docs/evals/README.md`; results: `docs/evals/2026-12-29-old-and-new.md`, `docs/evals/2026-12-30-closing-the-gaps.md` |
| `scripts` | `verify.mjs`, database helpers, bundle and secret checks, `spikes/` for live providers |
| `AGENTS.md`, `CLAUDE.md` | Entry points for coding agents; they point to `.agents/` |
| `docs/adr`, `docs/spikes` | Decisions and provider findings. 0002 (Google Cloud keys, generation commands, restrictions & quotas), 0004 (HTTP boundary), 0005 (runs), 0006 (live Google content), 0008 (structure of the API), 0009 (agent loop), 0010 (public trips), 0014 (long turns, memory, trials, questions), 0015 (what the server tells Koper, `party.ts`, streamed answers), 0012 (Vertex AI `gemini-3.8-flash` `medium` + reasoning summaries), and 0013 (production containers, Caddy edge isolation & CI/CD) are built |
| `deploy`, `.github/workflows` | Non-root `api` & `edge` Dockerfiles, Caddy 2 config, remote Compose stack, VM bootstrap/deploy/rollback/smoke/env-validation scripts, `verify-local-stack.sh`, and GitHub Actions `ci.yml` + `deploy.yml` (auto-deploy on green CI for `main`) |
| `docs/api-and-agent-notes.md`, `docs/web-and-api.md` | What the API and the real agent must do so the web app keeps working; the second goes screen by screen |
| `docs/integration.md` | How the web app was connected to the API, what was measured live, and what the reviews changed or declined |
| `docs/backend-reviews.md` | What two reviewers per part of the backend changed, and what was declined |
| `docs/design` | The design (`DESIGN.md`) and what the reviews changed or declined (`reviews.md`) |

`deploy/` and `.github/workflows/` are implemented and verified locally (`verify-local-stack.sh`).

### 4.1 Production Infrastructure, API Keys & Permissions (ADR 0002 & 0013)

- **Domain & Hosting:** `snaptrip.site` (with `www.snaptrip.site` 301 → apex) on a single GCP Compute Engine VM (`e2-standard-2`, 2 vCPU, 8 GB RAM, 80 GB `pd-balanced` SSD, 2 GB swap, Ubuntu 22.04 LTS, `asia-southeast2-a`) with a reserved static external IP and firewall allowing only `80/tcp`, `443/tcp`, and SSH.
- **API Keys Generation & Restrictions (reproducible via `gcloud services api-keys create`):**
  - `snaptrip-prod-browser-maps`: restricted to `maps-backend.googleapis.com` + HTTP referrers `https://snaptrip.site/*`, `https://www.snaptrip.site/*`. Passed at `edge` Docker image build time (`VITE_GOOGLE_MAPS_BROWSER_API_KEY`).
  - `snaptrip-prod-server-maps`: restricted to `places.googleapis.com` + `routes.googleapis.com` + server IP restriction (`--allowed-ips=<STATIC_VM_IP>`). Passed to `api` container at runtime only (`GOOGLE_MAPS_SERVER_API_KEY`).
  - Dev keys (`snaptrip-dev-browser-maps`, `snaptrip-dev-server-maps`) stay separate for localhost development.
- **Vertex AI Auth on Production VM:** Dedicated least-privilege Service Account (`snaptrip-api-prod`) with `roles/aiplatform.user` ONLY, attached directly to the VM (`--scopes=cloud-platform`, IAM enforces least privilege). `google-auth-library` uses GCE ADC metadata automatically — no static SA JSON key file on disk or in GitHub Secrets.
- **Google OAuth 2.0 Web Client:** Cannot be created via `gcloud` CLI; managed in Cloud Console (*Credentials* + *OAuth consent screen* published to Production) with `https://snaptrip.site` as Authorized JS Origin and `https://snaptrip.site/api/auth/google/callback` as Authorized Redirect URI.
- **Secrets Storage:** GitHub Environment `production` holds all runtime secrets (`POSTGRES_PASSWORD`, `SESSION_SECRET`, `GOOGLE_MAPS_SERVER_API_KEY`, `VITE_GOOGLE_MAPS_BROWSER_API_KEY`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `VM_SSH_PRIVATE_KEY`) and non-secret variables (`VM_HOST`, `VM_USER`, `VM_SSH_KNOWN_HOSTS`, `APP_ORIGIN`, `SITE_ADDRESS`, `WWW_SITE_ADDRESS`, `PRIMARY_HOST`, `GOOGLE_CLOUD_PROJECT`, `VERTEX_MODEL`, `VITE_GOOGLE_MAPS_MAP_ID`, etc.). Local backup lives strictly in gitignored `.secrets/production/` (`chmod 0700`/`0600`).

## 5. Engine rules that are easy to break

- `applyOps` is the only way to change a trip. A batch applies fully or not at all.
- Stamps are per field group: `money`, `time`, `position`, `text`. User edits beat newer agent edits;
  only two user edits can conflict.
- Send one mutation at a time per trip and rebase on each response. Otherwise a tab conflicts with
  itself (ADR 0003 describes the edit queue and run events the API must support).
- `Booking` alone owns prices. Totals count each booking once, as whole-party integer rupiah.
- Undo needs the `changes` returned by `applyOps`, so the API must store them in its op log.
- Travel legs are derived from the schedule. Only overrides are stored, under the id `from--to`.
- Google durations, opening hours and diagnostics live only in the live context, never in the trip.
- New business rules go in `packages/shared`, never in the mock or in one app.
- A new timed stop lands where its time puts it. Name `afterItemId` only when the traveler chose the place.
- The mock's first draft must have no error findings; `scenarios.spec.ts` checks five cities.
- Questions to Koper never edit the plan. Budget, people and dates are facts of the trip, not stops
  (`mock/requests.ts` reads the message, `mock/scenarios.ts` acts on it).
- A question has 2 to 4 choices (`questions` holds 1 to 3 of them; `ask_user` is only for old runs) and `run.finished.suggestions` at most 2 entries. Anything else fails the
  event schema and leaves the conversation hanging.
- In the mock, `requestsIn` splits a message, `plainRequest` strips what makes it polite and `unwantedIn` reads what should
  go. A message with something unwanted never reaches the code that adds stops.
- A typed “undo that” (`toUndo` in `runs.ts`) takes back the last change, by hand too, and never a whole plan.
- A typed answer to an open proposal (`reply.ts`) calls the approval endpoints; it never starts a new run.
- A fare belongs to its dates and people. After either changes it is outdated until it is priced again.
- Receipts are stored as they were. Never compute an old answer from the plan of today.
- `TripSetup` is what the traveler chose in the form. Its facts are `stated`; whatever is left open stays `assumed`.
- To add an endpoint: change `EndpointRegistry`, the mock handler and the contract suite together. The
  provider methods are generated from the registry.
- `EndpointRegistry` decides paths and methods. Another document that names a different path is wrong.
- The API answers a refused edit with `status: error`. An HTTP error keeps it in the queue and blocks every later edit.
- In the API, “could not look” and “not found” are different answers for a place (`FoundId`, `MAP_IS_DOWN`). A first draft must work without Google.
- A stay that starts today comes after the flight of that day. `chooseOfferOps` and `proofConfirmOps` see to it, `deriveLegs` never drives from it to that flight.
- Every ended run needs one stored terminal event, or a reloaded trip page waits over a minute for it.
- All flight offers of one search share one `capturedAt`; the comparison shows only the newest search. `put_offers` drops fares
  that nobody chose once they are 30 minutes old.
- `runs.start`, `runs.stopAndSend` and `remix.start` carry a `clientRequestId`; a repeat answers with the first run.
- In the API, lock the trip before a run or proposal of it, and never ask a provider or model inside a transaction.
- Anything that starts because of a change goes through `unit.onCommit`, never right after the statement.
- Writes from the browser go through `persist` (`lib/data/client.ts`), which repeats them with the same id. A new write needs an id the API knows, or it can happen twice.
- Whatever lies over a page registers with `useClosedByBack` (`ui/back.ts`). React Router allows one blocker, and `BackCloses` in the shell is it.
- Every amount in an answer of Koper must follow from the plan or from what it read (`agent/amounts.ts`). The page shows its own totals beside it.
- A tool of Koper returns `text` for the model and `did` for later turns. What follows from opening hours or travel times belongs in `text` only, because
  `did` is stored (`runs/transcript.ts`).
- Never count people or rooms anywhere but in `party.ts`. `travelers.partly` is who is there on some days only, `booking.per` is what an estimate is for. Both are optional.
- `answer.started` voids the text of the answer so far. Whoever adds up `text.delta` has to handle it (`turns.ts`, `history.ts`, `evals/run.ts`).
- When the server takes work from Koper, its result has to say what is still open. After the automatic count of people Koper stopped looking at the days themselves.
- Word limits in `prompt.ts` must explicitly apply to the written answer and not the tool exploration before it; tightening prose limits alone cut tool calls by a third and weakened ideas.
- `[[s4|words]]` in an answer is intended: the server checks it, and `StopLink` in `trip/answer.tsx` draws it as a link. Seen as raw text, the tab runs an
  older build than the API. `app/version.ts` compares the script of the page with the one that `/` names now and offers to reload.
- Koper never writes minutes of a ride. It copies marks such as `[[r1]]` from `check_rides`, and the page asks for the time (`runs.rideTime`).
- Short names (`s3`) mean the same stop for the life of a trip. A stop that is gone is still named from the earlier plans (`goneStop`).
- Trials (`t1`) are kept as requests and run again when they are used, never as results.
- What Koper says on the way comes from the field `say` of its calls. Text beside calls almost never comes from Gemini.
- A new kind of event is safe for open pages; a new field in a known event breaks them.
- Koper hears outcomes only. Anything new it is told about a place or ride goes through `findings.ts`, never as Google's own figures.
- `LiveContexts.of(doc)` without `for` asks nobody and uses what is in memory. With it, calls count against that person.
- `publications.pending` holds what was agreed to. Never build a public page from the trip as it is later.
- Mutations run with `networkMode: 'always'`. The default of TanStack Query keeps a button pressed offline and runs it later, even after
  the traveler changed their mind.
- The Undo of a message comes from `undoLast` (`edits.ts`), taken when the message is made. A bare `undo` takes back whatever is last by then.
- Every request has a time limit (`LONG` in `lib/data/http.ts` lists those that wait for a provider). Put a new slow endpoint there, or it is cut off after 12 s.
- A trip can have several cities. `destinations[0]` is where the flights and the map start; show all of them with `join`.
- A story keeps the lengths of its stops (`durationMin`). Without a length nothing can be checked against the next stop or the flight home.
- An unsettled clash counts as not saved (`notSaved` in `edits.ts`), like an edit in the queue.
- Solo is a city and a way to travel. `SOLO_CITY` in `understand.ts` tells them apart by the words around it.
- A day is free when it has nothing but a bed (`freeDays`). The mock has the same rule.
- `ModelRefused` is a refusal that does not pass by itself. Never retry it: Koper ends without “Try again”, a check before publishing ends at once.
- A stay waits for the landing by changing its check-in. `ownCheckIn` (`flows.ts`) finds the usual hour again; delete a stop in the page with
  `removeOps`, not with a bare `remove_item`.
- `placement.ts` may import `flows.ts`, never the other way: `diagnose.ts` stands between them, and its constants would still be undefined.
- Error messages reach the traveler word for word.
- `parseOrigin` reads “A to B” as origin and destination, but only for cities people live in (`HOMES`, `ROUTE` in `understand.ts`).
- Prices of stops in Ideas are not counted (`countedBookings`), and airport rides do not count towards the
  commute warning.
- Thresholds: offers go stale after 30 min; replacing more than 40% of items needs approval; commute
  warns from 2.5 h and is critical above 3.5 h, or above 2.5 h when it exceeds 30% of the active day.

## 6. Providers

Full results: `docs/spikes/provider-findings.md`.

- **Vertex AI (`gemini-3.8-flash`, `medium`)**: echo non-thought model `parts` verbatim (`functionCall` + opaque `thoughtSignature`) on subsequent turns, or Vertex answers 400. Keep `functionCall.id` / `functionResponse.id` symmetric (only send `functionResponse.id` when the model sent `functionCall.id`). Never mix `functionResponse` and plain `text` in the same `role: 'user'` turn (Vertex answers 400; keep consecutive tool answers in their own `user` turn and any following prompt in a separate `user` turn). Never persist, log, or send `thoughtSignature` to the browser. Structured thought summaries (`includeThoughts: true` on Koper runs only) stream as coalesced `thought.delta` SSE events (sliced without splitting UTF-16 surrogate pairs so Postgres `jsonb` never rejects them). `thinkingLevel` supports `low`, `medium`, `high` (`minimal` is rejected). Arm the 30 s silence timer only after the first response byte arrives, because non-thought multimodal PDF calls routinely think >30 s before streaming. `googleSearch` grounding cannot mix with custom function declarations, often returns `webSearchQueries` + `searchEntryPoint.renderedContent` with `groundingChunks: []`, returns `vertexaisearch.cloud.google.com` redirect URLs (hide that proxy host in UI), and requires rendering `searchEntryPoint.renderedContent` (`searchSuggestionsHtml`) verbatim in a sandboxed iframe. PDFs and images go natively as `inlineData` with `responseJsonSchema`. Strip `maxItems > 40` from JSON schemas. `thoughtsTokenCount` is billed at output rate.
- **Kiwi MCP** reports failures inside HTTP 200 with `isError: false`. Check `error`, not the result
  count. Most calls failed, so cache, back off and fall back to OTA links. Prices are decimals for the
  whole party.
- **Google Routes** has no bicycle routes in Indonesia, only transit in Seoul, no transit or
  two-wheeler in Tokyo, and no two-wheeler in Paris. Fares of trains come as `{}` in Singapore and Seoul.
- **Google Text Search** has our own cap of 2,000 a day for the whole project (ADR 0002), about 80 new plans, and 10,000 a month
  (`core/usage.ts`). The owner accepts costs above the free part. The day ends at 15:00 WIB. Afterwards plans go on without pins.
  `place_names` remembers the id of a name.
- **Google Text Search** leans towards where the server is. Give it a point or a frame, and check the distance (`Places.around`). A town is
  only trusted when its type says so (`isArea`).
- **OTA links** are not verified. The sites block scripts, so check them by hand in a browser.

## 7. Local environment

- Node 22, pnpm 11.8, Docker (OrbStack on the user's Mac) and `gitleaks`.
- `pnpm verify` is the main gate and takes a few seconds. Database tests are separate; the commands are
  in `README.md`. PostgreSQL listens on `127.0.0.1:54329`, the web dev server on port 5173.
- `pnpm db:down` keeps the data volume. Do not add `-v`.
- `.env` holds the development values. `gcloud` cannot create the Google OAuth web client: that needs Cloud Console.
- Maps has daily quotas. Vertex AI has no hard daily cap here; our own limit is `AI_DAILY_LIMIT_USD`. Long turns need about 25 a day in production; the default of 3 ends after a few conversations.

## 8. Pitfalls

- Keep TypeScript on 6.0 until `typescript-eslint` supports 7.
- Production web builds fail unless `VITE_DATA_PROVIDER=http`. `pnpm dev` starts the web app and the API together with the values of `.env`;
  `pnpm dev:mock` starts the web app alone on the mock.
- Vitest writes no decorator metadata, so NestJS cannot guess dependencies: use `provide(Class, ...dependencies)`.
- Integration tests copy the migrated `snaptrip_test` database. After changing a migration run `pnpm db:test:reset` and
  `pnpm db:test:migrate`, or they use the old tables.
- A unit test measures speed (`diagnose.spec.ts`, 300 ms). It fails when the browser tests run beside it, so run those apart.
- Never run `tsc` without `--noEmit` in `apps/api`: it puts `.js` files next to the sources, and tests then use those.
- Vertex AI, Kiwi and Google Maps are reached through `core/web.ts`, which tests replace (`test/support/web.ts`). Vertex auth (`ai/cloud-auth.ts`), the reader of files (`test/support/reader.ts`) and the sign-in have doubles of their own.
- Build `packages/shared` before starting an app, because apps import its compiled output.
- The lint rule against mock imports does not see dynamic `import()`. The bundle check covers that case.
- A figure in `Rolling` is read from its hidden copy; tests find that text, not the digits on screen.
- An `aria-label` must contain the words on screen, or axe fails (`label-content-name-mismatch`). Prefer `sr-only` text.
- The Maps key accepts `localhost:5173` only. On another port the map falls back to its list of rides.
- Vite allows one dev server per folder. A second one needs `--bypass-lock` and a cache of its own, as in `playwright.config.ts`.
- `pnpm typecheck` and `pnpm verify` build `packages/shared`, which reloads every page of a running dev server. Never run them beside the browser tests.
- Anything that waits for Koper to finish must stay mounted while it works, or it forgets what was there before.
- The contract suite runs on the mock and, in `apps/api/test/integration/contract.spec.ts`, over HTTP. Its messages in brackets choose scripts
  (`test/support/scripts.ts`). A change of the contract has to pass both.
- Fixtures must be written by hand. Never save real Google responses.
- Evals run the built `dist` of the API: run `pnpm build:api` first, and do not build while they run. More than about 8 conversations at once use up the
  connections of PostgreSQL. A laptop that sleeps ruins the runs under way: use `caffeinate -i` and a charger.
- Eval scenarios 4 and 7 were held out until 29 December and have been read since. A new claim about Koper in general needs new scenarios that nobody has read.
- Two eval results say something about each other only when they were graded with the same checks: grade all versions again after a check changes.
- The secret scan and `git diff` cannot tell whether an email or project ID is private. Check for them
  before pushing.
- In Docker `api`, always set `HOST=0.0.0.0` (default in `config.ts` is `127.0.0.1`), and use 3-stage `pnpm install --frozen-lockfile --prod --filter @snaptrip/api...` rather than `pnpm prune --prod` (which strips workspace `apps/api/node_modules` in pnpm 11). Symlink `/app/apps/api/node_modules/pg` → `/app/node_modules/pg` so ESM `scripts/db.mjs` resolves `pg` cleanly during one-shot `migrate`.
- `VITE_GOOGLE_MAPS_BROWSER_API_KEY` and `VITE_GOOGLE_MAPS_MAP_ID` are baked into the Vite bundle at `edge` Docker build time via `ARG`, not runtime env vars.
- Google Maps JS API v3 Vector Maps (`mapId`) requires Caddy CSP to allow `https://*.googleapis.com`, `https://*.gstatic.com`, `https://*.google.com`, `data:`, `blob:`, `worker-src 'self' blob:`, `child-src 'self' blob:`, and `'unsafe-eval' 'wasm-unsafe-eval'` — restricting `img-src`/`connect-src` to only `maps.googleapis.com` leaves the map canvas blank with polylines/markers floating over empty tiles. Hidden/resized `<TripMap>` containers must also trigger `google.maps.event.trigger(map, 'resize')` and re-frame via `ResizeObserver` to avoid partial-tile rendering.
- In Caddy 2, `/uploads/*` must never fall through to SPA `try_files`; `/uploads/seed/*` uses `immutable`, `/uploads/stories/*` uses `no-store`, and `/api/*` disables compression with `flush_interval -1` for SSE.

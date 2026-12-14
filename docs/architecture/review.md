# Architecture review (fantasy-timeline)

Written 2026-12-08 for the architecture review-and-fix project ([proposal](https://claude.ai/artifact/XX6aBHd5b8e2hD9J9BoZkN)).
The review is read-only and runs area by area, in this order: schema and content → worker → `src/core` → `src/view` + `src/ui` →
`src/edit` → `src/api` + `src/main.ts` → build and deploy → the seam with world-globe-embed. Each area was read against
nine checks:

1. File and function size
2. Import direction
3. Who owns each piece of state
4. Duplicated logic
5. Names that hide what a thing does
6. Dead code
7. Where errors end up
8. What has no test
9. Where docs disagree with code

**How to read the table.**
- **Sev** is how much the finding costs a reader or a user: H(igh), M(edium) or L(ow).
- **Size** is S, M or L.
- **Call** is the decision:
  - **Fix**: fixed in this project. Structural, no visible change.
  - **Later**: a real issue, but it changes behaviour or adds tests and features outside this project's scope.
  - **Leave**: fine as it is, with the reason given.
- Line numbers are from `master` at `c8904f3`.

The diagrams that go with this review are indexed in [README.md](README.md).

## First-look findings: confirmed or dropped

| ID | First look | Verdict |
|---|---|---|
| T1 | `TimelineView` in `src/view/timeline.ts` is about 1,000 lines with 41 methods | **Confirmed.** It is 1,088 lines, with the class running from 92 to 1,088. It mixes viewport, layout (`pack` is 133 lines, 412-544), painting, hit-testing and input (`bindInput`, 926-1044). |
| T2 | `src/main.ts` is 710 lines, with 19 imports and 12 module-level `let`s | **Confirmed.** It has 19 imports (6-24) and 12 `let`s (122-137 and 586). They cover loading, document and draft, theme, saving and sign-in. |
| T3 | No test imports `src/view/` or `src/edit/` | **Confirmed.** `tests/` covers only core, filter, session, theme (the `ui/embed-theme.ts` colour helpers), validators and the worker. |
| T4 | `view/timeline.ts` imports `ui/embed-theme.ts`, and five `ui/` files import `view/dom.ts` | **Confirmed.** The colour import is `view/timeline.ts:10`. The `h` imports are `ui/{dialog:4, filter:6, legend:6, people:6, snackbar:3}`. `edit/editor.ts:8` also imports `view/dom`, which is allowed, because edit sits above view. |
| S1 | `worker/src/crypto.ts`, `worker/src/ratelimit.ts` and `src/ui/embed-theme.ts` are hand-kept copies of world-globe-embed files | **Confirmed.** None of them has drifted in logic (see "The seam"), but none of them names its source. The copies are bigger than first listed: `returnAllowed`, `corsHeaders`, `authCallback` and `refreshSession` in `worker/src/handler.ts` are copies too. |
| S2 | The contract between the sites exists only as prose | **Confirmed.** It is documented below and in diagram 2, which the globe repo owns. |
| S3 | The date models differ, and the conversion lives in `globeUrl` | **Confirmed.** See `src/view/links.ts:69-88`. Without an explicit `year`, the event's start day is read in `integrations.globe.year.calendar` (or the default calendar). The result is `n` after the epoch, `-n` before it, or `1-n` when `year.before` is `"astronomical"` (line 84). **Decided (S3): leave it as documented** in diagram 2; only the year crosses, and a "set year" message is not supported (S4). |
| Open | The wiki's theme script answers only frames at editor.garmeley.com | **Confirmed.** In the globe repo's `docs/obsidian-theme.md`, line 20 sets `EMBED = "https://editor.garmeley.com"`, line 41 sends only to frames under `EMBED`, and line 48 answers only `e.origin === EMBED`. A timeline frame on the wiki never receives `wge-theme`. Its `wge-theme-request` (`src/main.ts:702`) goes unanswered. This is a fix in the globe repo's docs. It is not made here (see Questions). **Superseded:** the wiki moved from Obsidian Publish to Quartz (the public repository `LoopSimon/Garmeley`, which we only read) and runs no theme script, so `publish.js` and its snippet are gone. Instead the embed's default colours are generated from the wiki's `quartz/styles/custom.scss` (`scripts/sync-wiki-theme.mjs`, a daily pull request from `wiki-theme.yml`; ported from globe #373). The one gap: a reader who flips Quartz's own light/dark toggle against their system setting sees the embedded timeline in the other mode. |
| Keep | `src/core/` imports nothing outside itself, and the worker reuses it | **Confirmed.** `src/core` imports only `./types` and `./calendar` and has no `document` or `window`. `worker/` imports only `src/core/{access,model,types}`. |

## Ranked findings

| # | ID | Sev | Check | Evidence | Finding | Proposed fix | Size | Risk | Call |
|---|---|---|---|---|---|---|---|---|---|
| 1 | V1 (T1) | H | 1 | `src/view/timeline.ts:92-1088` | One class holds state, viewport, layout, painting, hit-testing and input. | A move-only split into `view/types.ts`, `layout.ts`, `draw.ts`, `hit.ts` and `input.ts`. The moved functions take `this: TimelineView`, so their bodies stay unchanged, and the class keeps one-line methods. | M | Low | **Fixed in #19** |
| 2 | M1 (T2) | H | 1, 3 | `src/main.ts:122-137, 586` | 12 module `let`s are shared by about 15 functions across five concerns. `doc`, `base` and `dirty` are written from several places, and none of it can be tested without a DOM. | Named state objects in `src/page/`: `session` (`api`, `me`, `who`, `renewTimer`) and `document` (`doc`, `pageId`, `base`, `baseId`, `dirty`, `saving`, `missingShown`). Each object sits beside the functions that change it and gets a unit test. | L | Med | **Fixed in #23 and #24** |
| 3 | V2 (T3) | H | 8 | `tests/` | Nothing tests `src/view` or `src/edit`. A blank or crashing built page passes CI. | A permanent headless browser check in CI (decision 6) that covers reading and edit mode. | M | Low | **Fixed in #18** |
| 4 | M2 (T2) | M | 1 | `src/main.ts:1-710` | 710 lines, and the top-level `await` (102) blocks importing it in tests. | Move-only: pure helpers, drafts, theme and corner buttons go to `src/page/`. `main.ts` keeps boot and wiring. | M | Low | **Fixed in #20** |
| 5 | V3 (T4) | M | 2 | `view/timeline.ts:10`; `ui/*.ts` imports of `view/dom` | Imports run against the folder layering. | Add a neutral `src/shared/` with `dom.ts` (moved from `view/`) and `colour.ts` (the colour helpers from `ui/embed-theme.ts`). A layer-rules test enforces diagram 4. | S | Low | **Fixed in #22** |
| 6 | S1, W12 | L | 9 | `worker/src/crypto.ts:1`, `worker/src/ratelimit.ts:1`, `src/ui/embed-theme.ts:1`, `worker/src/handler.ts:107,131,389,418` | The copies don't say they are copies. `ratelimit.ts` `GENERAL` was 300 here and 900 in the globe. **Decided: drift, matched to 900** (#27, stacked on #21). | Add a header naming the source file in world-globe-embed. Note the intended differences. | S | None | **Fixed in #21** (900/min: #27) |
| 7 | E3 | M | 3 | `main.ts:467-471, 499-513, 526`; `edit/editor.ts:99-103` | Online "Discard my changes" swaps `doc`, but the undo history is cleared only when `openLatest` succeeds. After an early return, Undo brings the discarded work back. | Add one `replaceDoc(next)` that resets the editor and `dirty` together. | S | Low | **Fixed in #39** |
| 8 | E1 | M | 3, 7 | `edit/editor.ts:266-271`; `view/timeline.ts:997` | A resize drag with no valid date (or a pointer-cancel) calls `setDoc(base, false)`. That marks the page "Unsaved" although nothing changed. | Call `setDoc(base, true)` instead. | S | Low | **Fixed in #32** |
| 9 | E2 | M | 1, 3 | `main.ts:188-193, 240-247`; `edit/editor.ts:310-321` | Every pointer-move during a drag rebuilds the whole inspector form, which is DOM work on every frame. | On transient changes, refresh only the hints. | S | Low | **Fixed in #32** |
| 10 | E4 | M | 7 | `edit/editor.ts:346-348, 418, 535` | Clearing the required Name field deletes `name`. That invalid draft is saved and fails later as a server error. | Block it, or show an inline error like `dateField`. | S | Low | **Fixed in #32** (decided: inline error, Save blocked) |
| 11 | Seam-1 | M | 7 | globe `docs/obsidian-theme.md:20,41,48`; `src/main.ts:702` | The timeline gets no theme on the wiki (see the open question above). | Let the wiki script also allow `https://timeline.garmeley.com`. The change belongs in the globe repo. | S | Low | Decided at first: the wiki script answers `https://timeline.garmeley.com` too (globe #310). **Superseded:** the wiki moved from Obsidian Publish to Quartz (the public repository `LoopSimon/Garmeley`, which we only read) and runs no theme script, so `publish.js` and its snippet are gone. Instead the embed's default colours are generated from the wiki's `quartz/styles/custom.scss` (`scripts/sync-wiki-theme.mjs`, a daily pull request from `wiki-theme.yml`; ported from globe #373). The one gap: a reader who flips Quartz's own light/dark toggle against their system setting sees the embedded timeline in the other mode. |
| 12 | W2 | M | 7 | `worker/src/handler.ts:625-628` | Unexpected errors become a bare 500 and are never logged. | Call `console.error(name, message, stack)`, never the request. | S | Low | **Fixed in #41** |
| 13 | W3 | M | 7 | `worker/src/handler.ts:398-407` | A network failure during the sign-in callback leaves the tab on a raw JSON 500 instead of `#signin-error=`. | Wrap the call in try/catch and redirect with `back("signin-error=…")`. | S | Low | **Fixed in #41** |
| 14 | SC8 | M | 9 | `schema/timeline.schema.json:5,249`; `src/core/model.ts:129-131,164-168`; `src/view/links.ts:82` | The schema promises reference and no-overlap checks that `model.ts` never makes: `infoBox.calendars`, `eraStrip.bands`, `globe.year.calendar`, era overlap in a band, and `parent` loops. | Add `Issue`s with tests. | M | Med (the API would refuse more saves) | **Fixed in #33** (decided: warnings, Save allowed) |
| 15 | SC7 | M | 6, 9 | `schema/timeline.schema.json:275,293,316,377,425,431`; `README.md:9` | Six schema fields are never read by code: `category.icon`, `event.tags`, `event.image`, `globe.followCursor`, `infoBox.position` and `view.minImportance`. | Build them, or mark them "reserved". | M | Med | **Fixed in #37** (decided: marked Reserved) |
| 16 | C7 | M | 7, 9 | `src/core/model.ts:3, 67`; `src/core/calendar.ts:349-436` | The header says `resolveDoc` "never throws", but `buildCalendars` throws `DateError` when no calendar is usable. | Fix the comment now. Returning an empty timeline instead is a behaviour change. | S | Low | **Fixed in #33** (decided: empty timeline with an issue) |
| 17 | V8 | L | 7, 9 | `src/view/links.ts:33` | In the host check `/^[a-z0-9.-]+(:d+)?$/i`, `:d+` matches a literal "d". A host with a port (`host:8080`) never loads an excerpt. | Change it to `(:\d+)?` and add a `links.test.ts`. | S | Low | **Fixed in #34** |
| 18 | SC1, SC9, C8, E8, M3, W4, W5 | M | 8 | `scripts/validate.mjs:45-48`; `tests/calendar.test.ts:192-204`; `edit/editor.ts:59-103`; `api/client.ts:74-108`; `worker/src/crypto.ts:77-84` | Several gaps have no unit test: model rules on every file in `content/` (only `inara` is checked), most model rules, `uniqueId`, `formatDuration`, the undo history, `shiftDate`, the API client's error mapping, the PKCS#1 key path (the one production uses) and the general rate limit. | Add targeted tests. Each is small and safe. | S-M | None | **Fixed:** SC1, SC9 in #38; C8 in #33; E8 in #32; M3 in #35; W4, W5 in #43 |
| 19 | SC2 | M | 8, 9 | `src/core/types.ts:1`; `src/core/access.ts:4-5,31,34` | `types.ts`, `PERMISSIONS`, `MAX_USERS` and `SLUG` are kept in step with the schemas by hand. They match today. | Add a parity test. | S-M | Low | **Fixed in #38** |
| 20 | B1 | M | 7 | `.github/workflows/api.yml:30-41` | The readiness gate checks 3 of the 7 secrets and vars it names. A deploy without `SESSION_KEY` goes green and breaks sign-in. | Gate on all 7. | S | Low | **Fixed in #36** |
| 21 | B2 | M | 7 | `api.yml:36`; `deploy.yml:34-41` | A skipped deploy is a green run with a notice. | Fail on master once the deploy is live, behind a repo variable. | S | Low | **Fixed in #36** (decided: fail on master behind `API_DEPLOY_REQUIRED` / `PAGES_DEPLOY_REQUIRED`) |
| 22 | M4 | M | 4 | `main.ts:82-98, 206-219, 389-399, 416-420, 482-485`; `api/session.ts` `tryStorage` | The localStorage try/catch is written out about 8 times. | Share one `tryStorage`. | S | Low | **Fixed in #47** |
| 23 | M5 | M | 7 | `main.ts:511, 558, 644`; `ui/people.ts` | The "401 means signed out" rule is written three times, and errors land in three places (banner, chip, snackbar). | Add one `handleApiError`. | S | Low | **Fixed in #35** |
| 24 | C3, C4 | M | 4 | `core/calendar.ts:505-527, 560`; `view/infobox.ts:18-23`; `view/timeline.ts:340-341`; `edit/editor.ts:31-47` | The "2.8M" number rule exists three times. Average month length and year differences are recomputed outside core. | Have `toDateString` call `bigNumber`. Add `CalendarRt.avgMonthDays` and a core `formatYearSpan`. | S-M | Low | **Fixed in #45** |
| 25 | C1 | M | 1 | `core/calendar.ts:349-436`; `core/model.ts:65-172` | `buildCalendars` (88 lines) and `resolveDoc` (108 lines) are each over the ~80-line limit. | Extract `settleCalendar` and `checkRefs` within their files. | M | Low | **Fixed in #45** |
| 26 | E5 | L | 3, 7 | `edit/editor.ts:165-233`; `view/timeline.ts:955-961` | A pinch during a drag drops the gesture without reverting, so the half-finished drag ends up in the next undo entry. | Add a `Gesture.cancel()`. | M | Low | **Fixed in #32** |
| 27 | V4 | L | 6 | `view/timeline.ts:124, 256, 268` | `onViewChange` is never assigned. It is a dead hook. | Delete it. | S | Low | **Fixed in #46** |
| 28 | V5, E7, W6, C6 | L | 6 | `view/timeline.ts` (`hitTest`, `dayToX`, `panBy`, `visibleDays`, `focusTrack`); `edit/editor.ts` (`addEvent`, `addEra`, `deleteSelected`); `worker/src/check.ts:9-17`; `core/access.ts:31` | Public members and exports have no outside user. | Narrow them. | S | Low | **Fixed:** V5, E7 in #46; W6 in #44; C6 in #45 |
| 29 | V6, V7, E7, M6, W9, C5, C9 | L | 4, 5 | See the area notes | Some names hide what they do: `readTheme` also writes, `said`, `enter`, `save` vs `publish`, `session()` throws 401, `CalendarRt.resolved` means "placed". Small snippets repeat (`selId` ×5). | Rename them and add small helpers. | S | Low | **Fixed:** V6, V7, E7 in #46; M6 in #47; W9 in #44; C5, C9 in #45 |
| 30 | B4, B7, B8 | L | 7 | `api.yml:9-15, 56-59`; `ci.yml` | The Worker deploy ignores `package.json`, the lockfile and the validator generator. `wrangler` is unpinned. There is no PR cancel-in-progress, no `timeout-minutes` in `ci.yml`, and no typecheck in `api.yml`. | Small workflow fixes. | XS-S | Low | **Fixed in #36** |
| 31 | SC3, SC4, SC5, SC6, SC12 | L | 4, 5, 6 | `scripts/build-worker-validators.mjs:5,50-60`; `core/access.ts:29-43`; `worker/src/check.ts:37-51` | The `--check` branch is never run. Slug and path helpers live in `access.ts`. `validate.mjs` re-implements two model rules. The leap-cycle maths is written twice, with caps of 10k and 1M. | Tidy up after SC1. | S | Low | **Fixed in #48** |
| 32 | W7, W8 | L | 4 | `worker/src/handler.ts:223-250, 400-405, 474, 492, 528` | GitHub headers are built 4 times (`/user` lacks the API version). The `base` check is written 3 times, and `/access` accepts any string. | Add `ghHeaders()` and `baseOf()`. | S | Low | **Fixed in #43** |
| 33 | W10 | L | 9 | `.claude/agents/worker.md:18`; `worker/src/handler.ts:575` | The playbook says "never list KV per request", but `GET /waiting` lists KV each time People opens. | Reword the rule, or change the code (see Questions). | S | None | **Fixed in #49** (decided: fine on the free plan; playbook reworded) |
| 34 | Seam-2 | L | 6 | `src/main.ts:332` | `ft-select` is posted to any parent (`"*"`), but nothing in either repo listens. | Keep it as a documented outbound hook, or drop it. | S | Low | **Fixed in #49** (decided: a documented outbound hook) |
| 35 | Seam-3 | L | 7 | `src/view/links.ts:84-86`; globe `src/shared/timeline.ts:59-60` | The globe accepts years in ±1,000,000. A deep-past event (for example ~2.8M BA) gives a `year` the globe silently ignores. | Clamp the year or leave it out, and document it in diagram 2. | S | Low | **Fixed in #34** |
| 36 | M7 | L | 6, 9 | `src/main.ts:710` | `window.__ft` ships in production, and its comment says "the demo". The browser check uses it. | Guard it, or keep it as a documented test hook. | S | Low | **Fixed in #49** (decided: kept as a documented test hook) |
| 37 | W1 | M | 1 | `worker/src/handler.ts:1-629` | 629 lines: HTTP plumbing, GitHub, sign-in, access cache, timelines and people in one file. No function is over 80 lines. | **Decided: split it** (question 1). Move-only, mirroring the module names of the globe's split (world-globe-embed#297): `types`, `http`, `github`, `session`, `auth`, `account`, plus `timelines` and `people` for the timeline-only routes. `handler.ts` keeps the router (76 lines) and re-exports what the tests import; the copied functions sit in same-named files on both sides (#30, stacked on #27). | M | Low | **Fixed in #30** |
| 38 | C2 | L | 1 | `src/core/calendar.ts` (584 lines) | Large but readable: one concept, with section banners. A split would expose `CalendarRt` internals. | Leave it. If it passes about 650 lines, move the formatting block (503-584) to `format.ts`. | – | – | **Fixed in #45** (split: formatting to `core/format.ts`) |
| 39 | E6 | L | 1 | `src/edit/editor.ts` (579 lines; `eventForm` 410-523) | Large but readable. | Leave it. If E8 extracts the history and patch logic, move the form to `edit/form.ts` with it. | – | – | **Fixed in #46** (split: the form to `edit/form.ts`) |
| 40 | W13 | L | 7 | `worker/src/handler.ts:375, 392, 602-603` | `/auth/login` and `/auth/callback` are full-page visits. A refused return address, an expired `state` or a 429 there shows a bare text or JSON page instead of the site's `#signin-error=`. Found while drawing diagram 6. | Redirect those refusals with `back("signin-error=…")` wherever the return address is known. | S | Low | **Fixed in #41** |
| 41 | W14 | L | 3, 9 | `worker/src/handler.ts:289, 476-479`; `src/main.ts:533-541` | The 409 carries `current`, which the page ignores. "Replace theirs" re-reads the newest sha and overwrites it without merging. Validation (422) runs before the conflict check, and a 409 or 422 from GitHub itself turns into a 409 with no `current`. Found while drawing diagram 7. | Document the conflict case in diagram 7 (done). Whether "Replace theirs" should merge is a product question. | – | – | **Fixed in #40** (decided: show what would be lost) |
| 42 | M11 | L | 3, 7 | `src/main.ts:589, 644, 511, 558` | Tab-only sessions are never renewed (`keepFresh` returns early). An expired session is cleared silently in `enter`, but `openLatest` and `publish` show a "signed out" banner. | Fold this into M5 (`handleApiError`). | S | Low | **Fixed:** page side in #35, Worker side in #42 |
| 43 | V9, SC11, W11, B6 | L | 9 | `README.md:11,20`; `docs/backend.md:18-20,57`; `vite.config.ts:3-4`; `.github/workflows/ci.yml:3` | Docs and comments are stale. `src/ui` holds more than dialogs. `validate` checks every content file, not "the sample". The first Save no longer creates `inara`. `/auth` errors are text. "A static demo, no backend". | Fix the wording. | XS | None | **Fixed in #17 and #18** |

### Files over about 600 lines that stay whole

| File | Lines | Why it stays whole |
|---|---|---|
| `content/timelines/inara.timeline.json` | 12,537 | Content data, synced from the wiki. Nobody reads it end to end, and changing content is a non-goal. |
| `worker/src/generated/validators.js` | 3,898 | Generated by `npm run worker:validators`. Never edited by hand, and `tests/validators.test.ts` checks that it is fresh. |
| `package-lock.json` | 1,603 | Generated. |
| `worker/src/handler.ts` | 629 | W1 (#37): split in #30 (question 1). It is now the 76-line router; the largest new piece is `http.ts` at 122 lines. |

## What already works and must stay

- `src/core/` is pure: no DOM and no imports from outside it. The page and the Worker share it, including one set of
  permission rules (`checkAccessChange`). `resolveDoc` reports bad content as `issues` instead of throwing (except C7).
- The view and editor seam is clean. `Delegate`, `Gesture` and `Hit` (`view/timeline.ts:13-37`) mean the view never changes
  a document, and the editor is the one place that does. Documents are immutable, and the host's
  `setDoc(doc, transient)` contract is the pattern the new state objects follow.
- `handle(req, env, up)` takes GitHub's fetch as an argument, and `tests/mock-github.ts` stands in for it, so the real
  handler is tested in Node. The generated validators have a freshness test.
- Text from a timeline or the wiki reaches the page only as text: `webUrl` allows http(s) only, and `firstParagraph`
  parses into an inert document.
- CI pins every action to a SHA and uses least-privilege `permissions:`. The deploy concurrency is one running and one
  waiting, never cancelled.

## The seam with world-globe-embed

Drawn in [diagram 2](02-embed-contract.md) (owned by world-globe-embed, mirrored here from `1ab47fc`, globe #376); this section is the timeline side with line numbers. The globe thread checked the same facts independently against `c8904f3` (`ft-select` at `src/main.ts:332`, `wge-theme-request` at `:702`, `globeUrl` at `src/view/links.ts:69`, the sandboxed iframe at `src/view/infobox.ts:156`) and logged the wiki theme gap as a question on its side too.

**Who embeds whom.** The timeline puts the globe in its info box as an iframe (`src/view/infobox.ts:149-157`, sandbox
`allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox`). The README (`README.md:120`) expects
the wiki to embed the timeline. The globe never embeds the timeline.

**URL parameters.** `globeUrl` (`src/view/links.ts:69-88`) builds the address in this order: `integrations.globe.baseUrl`,
then `integrations.globe.params` (Inara: `timeline=0&controls=0&label=0&dim=1`), then the event's `globe` keys, then `year`.

| Param | Sent at | Read by the globe at | Note |
|---|---|---|---|
| `timeline`, `controls`, `label`, `dim` | `links.ts:75` (integration `params`) | `src/viewer/timeline.ts:80`, `src/shared/params.ts:66`, `src/viewer/boot.ts:162, 307` | |
| `region` / `regions` | `links.ts:76-79` | `boot.ts:113-114` | `regions` wins over `region`. |
| `pins`, `routes` | `links.ts:78` | `src/viewer/features.ts:20`, `params.ts:101, 105` | |
| `lat`, `lon`, `zoom`, `view` | `links.ts:78` | `params.ts:63, 69-71` | The globe clamps `zoom` to 0.467-2.24. The timeline schema has no upper bound. |
| `year` | `links.ts:80-86` | `boot.ts:107` → `src/shared/timeline.ts:204-223` | A signed whole year. Outside ±1,000,000 the globe ignores it silently (Seam-3). |

The globe reads every parameter the timeline sends.

**Messages.**

| Type | From → to | Sent at | Handled at | Origin checks |
|---|---|---|---|---|
| `wge-theme` `{theme?, panel?, text?, accent?}` | embedding page → timeline or globe | wiki `publish.js` (globe `docs/obsidian-theme.md:39-43`) | timeline `src/main.ts:690-701` (parsed by `src/ui/embed-theme.ts:98-108`); globe `src/viewer/boot.ts:41-52` | The receivers check `e.source === window.parent` only. Every field is validated, so any origin is accepted on purpose. |
| `wge-theme-request` | timeline or globe → parent | timeline `src/main.ts:702` (`"*"`); globe `boot.ts:55` (`"*"`) | wiki `obsidian-theme.md:47-49` | Before globe #310 the wiki answered only `https://editor.garmeley.com` (Seam-1). Decided: it now answers `https://timeline.garmeley.com` too. The timeline does not answer the globe's request either, so the globe in the info box keeps its own default theme. Since the wiki moved to Quartz it neither sends `wge-theme` nor answers the request (the `publish.js` snippet is no longer deployed); any other host page may. |
| `ft-select` `{event: id \| null}` | timeline → parent | `src/main.ts:332` (`"*"`, embedded only) | nothing, in either repo | – (Seam-2) |

The globe's `wge-preview`, `wge-region`, `wge-pins` and `wge-pins-wanted` messages stay inside the globe (its admin
preview) and never reach the timeline.

**Wiki excerpts.** `wikiExcerpt` (`src/view/links.ts:31-50`) fetches
`https://{contentHost}/access/{siteId}/{path}.md` (Obsidian Publish, `publish-01.obsidian.md`) and keeps only text.
Since #66 the wiki is a Quartz site: the info box reads the opening paragraph from the page's own `<article>`, as text only.

**Hand-kept copies** (decision 2: they stay copies, and each gets a header naming its source):

| Here | world-globe-embed | Last globe commit | Intended difference |
|---|---|---|---|
| `worker/src/crypto.ts` | `worker/src/crypto.ts` | `1327f7b` | Header wording only. |
| `worker/src/ratelimit.ts` | `worker/src/ratelimit.ts` | `03ce325` | Comments only. `GENERAL` was 300 per minute here and 900 there. **Decided: drift, matched to 900** (question 12). |
| `worker/src/handler.ts`: `returnAllowed` (107), `corsHeaders` (131), `authCallback` (389), `refreshSession` (418). After the split: `worker/src/http.ts` (`returnAllowed` 18, `corsHeaders` 43) and `worker/src/auth.ts` (`authCallback` 36, `refreshSession` 66) | `worker/src/handler.ts` (128, 152, 386, 415). After globe #297: `worker/src/http.ts` and `worker/src/auth.ts` | `03ce325`; after the split `0e1ae53` (#297) | User-Agent, wording, the `text()` helper. |
| `src/ui/embed-theme.ts` (108 lines) | `src/shared/embed-theme.ts` (133 lines) | `6a1d967` | Lines 1-108 are the same code. The globe's `DARK`, `LIGHT` and `THEME_CSS` base-token block is not copied, because `src/css/tokens.css` carries those values. |

## Plan for the fixes

Each fix is its own PR, in this order. The order decides which PRs stack (see the handoff).

1. **Browser check** (V2, B6): Playwright smoke tests of reading and edit mode against the demo build, as a new
   `e2e` job in `ci.yml`.
2. **Split `view/timeline.ts`** (V1): move-only, stacked on 1.
3. **Split `main.ts`** (M2): move-only. The state-free parts (page helpers, drafts, theme, corner buttons) go to `src/page/`.
4. **State ownership** (M1): `session` and `document` state objects in `src/page/`, each with a unit test.
5. **Import direction** (V3): `src/shared/dom.ts` and `src/shared/colour.ts`, plus a layer-rules test (stage 4).
6. **Copy headers** (S1).
7. **Rate limit** (question 12): `GENERAL` and the `RATE_LIMITER` binding back to the globe's 900 a minute, stacked on 6.
8. **Split `worker/src/handler.ts`** (W1, question 1): move-only, with the globe's module names, stacked on 7.

The PRs, with the order they merge in (each one is retargeted to `master` once its base has merged):

| Fix | PR | Base |
|---|---|---|
| Review and diagrams | #17 | `master` |
| 1. Browser check | #18 | `master` |
| 2. Split `view/timeline.ts` | #19 | #18 |
| 3. Split `main.ts` | #20 | #19 (merged in; the split doesn't depend on it, but fix 5 needs both splits) |
| 4a. `Session` state | #23 | #20 |
| 4b. `DocumentState` state | #24 | #23 |
| 5. Import direction and layer test | #22 | #20 |
| 6. Copy headers | #21 | `master` |
| 7. Rate limit 900 | #27 | #21 |
| 8. Split `handler.ts` | #30 | #27 |
| Close-out (diagrams 4 and 10 as built, the before and after table, the AGENTS.md and playbook lines) | this branch, `arch/closeout` | #24, with #22, #17, #21, #27 and #30 merged in |

### Round 2: Marko's picks

Marko chose a fix for every open finding (the "Open findings: pick a fix" doc). Each PR names the IDs it closes.

| PR | Closes | Base |
|---|---|---|
| #31 | folder rename (question 11) | `master` |
| #32 | E1, E5, E2, E4, E8 | #31 |
| #33 | SC8, C7, C8 | #31 |
| #34 | V8, Seam-3, theme forwarding to the info-box globe, diagram 1/2 mirror (globe `d4423a3`, #316) | #31 |
| #35 | M5, M11 (page), M3 | #31 |
| #39 | E3 | #35 (with #32 merged in) |
| #40 | W14 | #39 |
| #45 | C3, C4, C1, C5, C9, C6, C2 split | #40 (with #33, #34 merged in) |
| #46 | V4, V5, E7, V6, V7, E6 split | #45 |
| #47 | M4, M6 | #46 |
| #36 | B1, B2, B4, B7, B8, e2e skip on docs-only PRs | `master` |
| #37 | SC7 | `master` |
| #38 | SC1, SC9, SC2 | `master` |
| #41 | W2, W3, W13 | `master` |
| #42 | M11 (Worker) | #41 |
| #43 | W7, W8, W4, W5 | #42 |
| #44 | W6, W9 | #43 |
| #48 | SC3, SC4, SC5, SC6, SC12 | #47 (with #44, #38 merged in) |
| #49 | W10, M7, Seam-2, S4, S3, this table, diagrams after round 2, diagram 1/2 mirror refreshed (globe `e99550a`, #337) | #48 |

## Questions for Marko

Every question is now decided; each answer names the PR that carries it out.

1. **`worker/src/handler.ts` (629 lines): split it or keep it whole?** **Decided: split it.** Marko finds many small
   modules easier to read. The split is move-only and mirrors the module names of the globe's split
   (world-globe-embed#297), so the copied functions sit in same-named files on both sides (`arch/handler-split`).
2. **Wiki theme for the timeline.** Decided at first: the wiki script answers `https://timeline.garmeley.com` too
   (globe #310). **Superseded:** the wiki moved to Quartz, which runs no theme script. The embed's default colours now
   come from the wiki's `quartz/styles/custom.scss`, kept in step by a daily sync pull request (ported from globe #373;
   `docs/wiki-theme.md`).
3. **`ft-select`.** **Decided:** keep it as a documented outbound hook (#49; globe #316 notes it in diagram 2).
4. **Unused schema fields** (`icon`, `tags`, `image`, `minImportance`, `infoBox.position`, `followCursor`): **Decided:** marked "Reserved" in the schema (#37).
5. **Missing model checks** (SC8): **Decided:** warnings in the editor, Save still allowed (#33).
6. **A timeline with no usable calendar** (C7): **Decided:** show an empty timeline with an issue (#33).
7. **Empty names** (E4): **Decided:** an inline error, and Save is blocked until the name is filled (#32).
8. **`window.__ft`** (M7): **Decided:** keep it as a documented test hook (#49).
9. **KV listing** (W10): **Decided:** fine on the free plan; the worker playbook rule is reworded (#49).
10. **Deploys that skip quietly** (B2): **Decided:** fail on `master` behind a repository variable (#36).
11. **New folders**: `src/shared/` (neutral DOM and colour helpers) and `src/page/` (page state and wiring below `main.ts`)
    are introduced by fixes 3-5. **Decided: rename them** to `src/shared/` (the name the globe uses for its shared
    helpers) and `src/page/`. Done move-only in #31; the rest of this review uses the new names.
12. **Rate limit, 300 vs 900 a minute.** **Decided: drift, matched to 900.** The globe has allowed 900 a minute since
    its first rate-limit commit (`fd13066`, 2026-11-15). The timeline's copy took 300 when it was made (`ad23712`,
    2026-12-07). `GENERAL` and the `RATE_LIMITER` binding are now 900 on `arch/ratelimit-900`. The auth limit stays at 20.

## Before and after

The "After" column was measured on `arch/closeout`, which merges every fix PR (#18-#24, #27 and #30) with this review (#17).

| Measure | Before (`c8904f3`) | After |
|---|---|---|
| Largest hand-written file | `src/view/timeline.ts`, 1,088 lines | `src/core/calendar.ts`, 584 lines (Leave), then `edit/editor.ts` 579 (Leave), `main.ts` 513 and `view/timeline.ts` 431. `worker/src/handler.ts` is split (W1): the router is 76 lines and the largest Worker file is `http.ts`, 122. |
| Hand-written files over 600 lines | 3 (`view/timeline.ts` 1,088, `main.ts` 710, `worker/src/handler.ts` 629) | 0 |
| Imports against the layering (diagram 4) | 6 (`view/timeline.ts:10`, plus five `ui/*` → `view/dom`) | 0, enforced by `tests/layers.test.ts` |
| Module-level `let`s in `main.ts` | 12 | 0. They are now `Session` (`src/page/session.ts`) and `DocumentState` (`src/page/document.ts`), each with a unit test. |
| Checks that exercise `src/view` and `src/edit` | none | The Playwright browser check (`e2e/`: reading, the timeline's tracks, lists, search and embed pill, the phone layout, edit mode, motion and the colour theme) in CI's `e2e` job. **Done since:** unit tests of the view's maths (`tests/view-*.test.ts`: scales, axis ticks, lane packing and labels, hit-testing, zoom, pan, fit, reveal, stepping, snapping, filters, info-box dates) and of edit mode (`tests/edit-*.test.ts`: adding, moving, deleting, shortcuts, form patches, on top of the gestures, history and Save blocker tests). Drawing, the info box and form markup and the pointer wiring are DOM-bound and stay with the browser check. |
| Failed deploys on `master` (`deploy.yml`, `api.yml`) | a red run, nothing else | An issue ("Deploy failed" / "Timeline API deploy failed") opened or commented on by the `report` job (#52), and closed by the next run that goes through (B6, the globe's step from world-globe-embed#360; `tests/failure-issue.test.ts` keeps it the same in both workflows). |
| Unit tests | 74 | 101 at close-out; 389 after round 2, the view and edit unit tests and the failure-issue test (plus 13 browser tests) |

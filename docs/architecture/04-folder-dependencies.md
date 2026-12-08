# 4 · Folder dependencies

**How to read this.** Each box is a folder, and an arrow means "imports from". The layers are drawn from wiring at the
top to pure logic at the bottom, so every import points **down**. The rules are enforced:
[`tests/layers.test.ts`](../../tests/layers.test.ts) reads every import in `src/` and `worker/src/` and fails the build
when one crosses a boundary this diagram forbids. `tests/` and `e2e/` may import anything and are left out. This
diagram is drawn as built after the architecture fixes. Today there are no exceptions. A PR that moves a boundary updates
this diagram and the test's `ALLOWED` table in the same change.

```mermaid
flowchart TB
  main["src/main.ts<br/>boot and wiring"]
  page["src/page/<br/>env, page, draft, theme, corner<br/>Session, DocumentState"]
  ui["src/ui/<br/>dialog, menu, snackbar, filter, legend, people, icons"]
  api["src/api/<br/>client, session"]
  edit["src/edit/<br/>editor"]
  view["src/view/<br/>timeline, layout, draw, hit, input, infobox, links, ticks, scale"]
  shared["src/shared/<br/>dom, embed-theme"]
  core["src/core/<br/>types, calendar, model, filter, access"]
  worker["worker/src/<br/>handler, auth, account, timelines, people,<br/>session, github, http, types, check, crypto, ratelimit"]
  gen["worker/src/generated/<br/>validators.js"]
  schema[("schema/*.schema.json")]
  content[("content/timelines/*.json")]

  main --> page
  main --> ui
  main --> api
  main --> edit
  main --> view
  main --> core
  main --> content
  page --> ui
  page --> view
  page --> shared
  page --> core
  ui --> api
  ui --> shared
  ui --> core
  edit --> view
  edit --> shared
  edit --> core
  view --> shared
  view --> core
  api --> core
  worker --> core
  worker --> gen
  gen -. "generated from" .-> schema
```

Not every allowed edge is drawn. `page` may also import `edit` and `api`, and `main.ts` may import `shared`. The table is
complete.

## Rules

| Folder | May import |
|---|---|
| `src/core/` | nothing outside itself, and no DOM: it also runs in the Worker |
| `src/shared/` | nothing outside itself. It holds small neutral helpers: the `h()` element builder, and the theme and colour helpers copied from world-globe-embed |
| `src/view/` | `core`, `shared` |
| `src/edit/` | `core`, `shared`, `view` |
| `src/api/` | `core` |
| `src/ui/` | `core`, `shared`, `api` |
| `src/page/` | `core`, `shared`, `view`, `edit`, `api`, `ui` |
| `src/main.ts` | everything in `src/`, and the bundled `content/` sample |
| `worker/src/` | `src/core/` and its own `generated/` |

## What changed

| Before (`c8904f3`) | After |
|---|---|
| `src/view/timeline.ts:10` imported the colour helpers from `src/ui/embed-theme.ts` | `embed-theme.ts` moved whole to `src/shared/`, because it is a hand-kept copy and stays one file |
| `src/ui/{dialog,filter,legend,people,snackbar}.ts` imported `h` from `src/view/dom.ts` | `dom.ts` moved to `src/shared/` |
| no check | `tests/layers.test.ts`, which runs in CI through `npm run check` |
| `src/main.ts` held everything above `ui` | `src/page/` holds the page's constants, helpers and state objects, and `main.ts` wires them |

## Files

- [src/core/](../../src/core), [src/shared/](../../src/shared), [src/view/](../../src/view), [src/edit/](../../src/edit), [src/api/](../../src/api), [src/ui/](../../src/ui), [src/page/](../../src/page), [src/main.ts](../../src/main.ts)
- [worker/src/](../../worker/src), [scripts/build-worker-validators.mjs](../../scripts/build-worker-validators.mjs)
- [tests/layers.test.ts](../../tests/layers.test.ts)

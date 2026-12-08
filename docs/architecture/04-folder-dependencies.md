# 4 · Folder dependencies

**How to read this.** Each box is a folder; an arrow means "imports from". Layers are drawn top (wiring) to bottom
(pure logic): an import may only point **down**. Grey arrows are allowed; red arrows are imports that run against the
layering today and are listed as exceptions below. `tests/` may import anything and is left out. Drawn as of `master`
at `c8904f3`; it is redrawn when the fixes land, and a PR that moves a boundary updates this diagram in the same change.

```mermaid
flowchart TB
  main["src/main.ts<br/>boot and wiring"]
  ui["src/ui/<br/>dialog, menu, snackbar, filter, legend, people, icons, embed-theme"]
  api["src/api/<br/>client, session"]
  edit["src/edit/<br/>editor"]
  view["src/view/<br/>timeline, infobox, links, ticks, scale, dom"]
  core["src/core/<br/>types, calendar, model, filter, access"]
  worker["worker/src/<br/>handler, check, crypto, ratelimit"]
  gen["worker/src/generated/<br/>validators.js"]
  schema[("schema/*.schema.json")]
  content[("content/timelines/*.json")]

  main --> ui
  main --> api
  main --> edit
  main --> view
  main --> core
  main --> content
  ui --> api
  ui --> core
  edit --> view
  edit --> core
  view --> core
  api --> core
  worker --> core
  worker --> gen
  gen -. "generated from" .-> schema

  view -- "timeline.ts:10 colour helpers" --> ui
  ui -- "dialog, filter, legend, people, snackbar → dom.ts h()" --> view

  linkStyle 15,16 stroke:#d32f2f,stroke-width:2px
```

## Rules

| Folder | May import |
|---|---|
| `src/core/` | nothing outside itself; no DOM (it also runs in the Worker) |
| `src/view/` | `core` |
| `src/edit/` | `core`, `view` |
| `src/api/` | `core` |
| `src/ui/` | `core`, `api` |
| `src/main.ts` | everything in `src/`, and the bundled `content/` sample |
| `worker/src/` | `src/core/`, its own `generated/` |

## Exceptions today

| Import | Where | Why it is wrong | Planned fix |
|---|---|---|---|
| `view` → `ui` | [src/view/timeline.ts:10](../../src/view/timeline.ts) imports `onColour`, `parseColour` from `ui/embed-theme` | the canvas depends on a UI file for pure colour maths | move the colour helpers to a neutral `src/lib/colour.ts` |
| `ui` → `view` | [src/ui/dialog.ts:4](../../src/ui/dialog.ts), [filter.ts:6](../../src/ui/filter.ts), [legend.ts:6](../../src/ui/legend.ts), [people.ts:6](../../src/ui/people.ts), [snackbar.ts:3](../../src/ui/snackbar.ts) import `h` from `view/dom` | widgets depend on the canvas folder for a generic element helper | move `dom.ts` to `src/lib/dom.ts` |

`src/edit/editor.ts:8` also imports `view/dom`; that is allowed (edit sits above view) but moves with `dom.ts`.

## Files

- [src/core/](../../src/core), [src/view/](../../src/view), [src/edit/](../../src/edit), [src/api/](../../src/api), [src/ui/](../../src/ui), [src/main.ts](../../src/main.ts)
- [worker/src/](../../worker/src), [scripts/build-worker-validators.mjs](../../scripts/build-worker-validators.mjs)

# 4 · Folder dependencies

**How to read this.** Each box is a folder, and an arrow means "imports from". The layers are drawn from wiring at the
top to pure logic at the bottom, so every import points **down**. The rules are enforced:
[`tests/layers.test.ts`](../../tests/layers.test.ts) reads every import in `src/` and `worker/src/` and fails the build
when one crosses a boundary this diagram forbids. `tests/` and `e2e/` may import anything and are left out. This
diagram is drawn as built after the round-2 fixes. Today there are no exceptions. A PR that moves a boundary updates
this diagram and the test's `ALLOWED` table in the same change.

```mermaid
flowchart TB
  main["src/main.ts<br/>boot and wiring"]
  page["src/page/<br/>env, page, draft, theme, accent, corner, reader, chronicle,<br/>renew, swap, conflict, save-chip<br/>Session, DocumentState"]
  ui["src/ui/<br/>dialog, menu, snackbar, filter, lists, search, jump,<br/>chronicle, about, popover, people, icons"]
  api["src/api/<br/>client, errors, session"]
  edit["src/edit/<br/>editor, form, history, shift, names"]
  view["src/view/<br/>timeline, layout, draw, overlay, hit, input,<br/>infobox, links, ticks, scale, metrics"]
  shared["src/shared/<br/>dom, embed-theme, theme-forward, accent, hct, issues"]
  core["src/core/<br/>types, calendar, format, model, filter,<br/>access, paths, storage"]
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
| `src/core/` | nothing outside itself, and no DOM: it also runs in the Worker. `storage.ts` (`tryStorage`) takes the storage call as a function, so it touches no browser object and the API client may use it; `paths.ts` holds the slug and file-path helpers the page and the Worker share |
| `src/shared/` | nothing outside itself. It holds small neutral helpers: the `h()` element builder, the theme and colour helpers copied from world-globe-embed, and `issues.ts` (what is wrong with a timeline, in words, with no DOM), which both the details in `view` and About in `ui` use |
| `src/view/` | `core`, `shared`. The view never opens a panel: `overlay.ts` puts the track headings and "+N events" buttons over the canvas, and a press is handed to the page as plain data (`onGroup`, `onPeriods`) |
| `src/edit/` | `core`, `shared`, `view`. `form.ts` (the event and era forms), `history.ts` (undo and redo), `shift.ts` (moving a date) and `names.ts` (the blank-name check) are split out of `editor.ts`; the last three have no DOM |
| `src/api/` | `core`. `errors.ts` (`handleApiError`) lives here, not in `ui`, so `ui` and `page` can both use it |
| `src/ui/` | `core`, `shared`, `api`. Never `view`: the lists (`lists.ts`), Search events (`search.ts`), Jump to year (`jump.ts`), the Chronicle (`chronicle.ts`) and About (`about.ts`) take plain data and callbacks |
| `src/page/` | `core`, `shared`, `view`, `edit`, `api`, `ui`. Holds `renew.ts` (keeps the session fresh), `swap.ts` (`replaceDoc`, the one way to swap the whole document) and `conflict.ts` (the "what Replace theirs would overwrite" lines) beside the state objects, and `reader.ts`, which joins the view to the reading panels of `ui` (what the view says was pressed goes to a panel; what the reader chose goes back to the view), with `chronicle.ts`, which shows the Chronicle of `ui` in place of the timeline and fills its open row with the view's `renderInfo` |
| `src/main.ts` | everything in `src/`, and the bundled `content/` sample |
| `worker/src/` | `src/core/` and its own `generated/` |

## What changed

| Before (`c8904f3`) | After |
|---|---|
| `src/view/timeline.ts:10` imported the colour helpers from `src/ui/embed-theme.ts` | `embed-theme.ts` moved whole to `src/shared/`, because it is a hand-kept copy and stays one file |
| `src/ui/{dialog,filter,legend,people,snackbar}.ts` imported `h` from `src/view/dom.ts` | `dom.ts` moved to `src/shared/` |
| no check | `tests/layers.test.ts`, which runs in CI through `npm run check` |
| `src/main.ts` held everything above `ui` | `src/page/` holds the page's constants, helpers and state objects, and `main.ts` wires them |
| `src/core/calendar.ts` held the date formatting; `access.ts` held the slug and path helpers; `main.ts` wrapped each storage call in its own try/catch | `format.ts`, `paths.ts` and `storage.ts` (`tryStorage`) in `core` |
| each call in `main.ts` checked for a 401 on its own | `handleApiError` in `src/api/errors.ts`, so every caller treats a 401 the same way |
| `src/edit/editor.ts` held the forms, the undo stacks and the date shifting | `form.ts`, `history.ts`, `shift.ts` and `names.ts` |
| the whole-document swaps (Discard, open newest, load draft, Reset) each did their own steps | one `replaceDoc` in `src/page/swap.ts` |
| `src/ui/legend.ts` drew the colour legend; the info box listed what could not be placed | no legend (the Filter panel shows each category's colour); `src/shared/issues.ts` words the issues for the edit dock's overview and for About |

## Files

- [src/core/](../../src/core), [src/shared/](../../src/shared), [src/view/](../../src/view), [src/edit/](../../src/edit), [src/api/](../../src/api), [src/ui/](../../src/ui), [src/page/](../../src/page), [src/main.ts](../../src/main.ts)
- [worker/src/](../../worker/src), [scripts/build-worker-validators.mjs](../../scripts/build-worker-validators.mjs)
- [tests/layers.test.ts](../../tests/layers.test.ts)

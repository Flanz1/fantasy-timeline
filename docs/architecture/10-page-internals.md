# Timeline page internals

## How to read this

This diagram shows how one timeline page is put together: where the `TimelineDoc` comes from, how it is resolved into a model, how the canvas view and info box consume that model, and how edit mode sits on top. It is drawn as of the architecture fixes, branch arch/closeout; a PR that moves a boundary updates this diagram in the same change. Solid edges are the read path (always present); dashed edges are edit mode only, wired when `setEditing(true)` sets `view.delegate = editor`. Node labels name the file and the function or class. `TimelineView` is a thin class in `timeline.ts`; the pack, draw, hit-test and input code lives in sibling files as functions bound to the view. `main.ts` wires the state objects in `src/page` (`Session`, `DocumentState`) to the view and editor. Note that `resolveDoc` is called by `TimelineView.setDoc`; `main.ts` also calls it, but only to validate a loaded doc (it throws on a bad one).

```mermaid
flowchart LR
  subgraph SRC["document sources"]
    PUB["timelines/ID.json<br/>published copy"]
    SAMPLE["bundled sample"]
    DEMO["localStorage demo<br/>fantasy-timeline:demo"]
    DRAFT["localStorage draft<br/>online, on top of base"]
  end

  subgraph MAIN["main.ts (wiring)"]
    LOAD["loadDoc"]
    SAVE["save"]
    PANEL["renderPanel"]
    SETEDIT["setEditing"]
  end

  subgraph PAGEDIR["src/page"]
    DOCST["document.ts<br/>DocumentState: doc, editing,<br/>pageId, base, baseId,<br/>dirty, saving, missingShown"]
    SESS["session.ts<br/>Session: api, me, who,<br/>renew timer"]
    PAGE["page.ts<br/>pageTimelineId, published"]
    DRAFTF["draft.ts<br/>readDraft, clearDraft"]
    THEME["theme.ts<br/>setupTheme"]
  end

  subgraph SHARED["src/shared"]
    DOM["dom.ts<br/>h"]
    ETHEME["embed-theme.ts<br/>parseTheme, themeVars"]
  end

  subgraph CORE["src/core (no DOM)"]
    TYPES["types.ts<br/>TimelineDoc"]
    CAL["calendar.ts<br/>buildCalendars"]
    RESOLVE["model.ts<br/>resolveDoc"]
    RES["model.ts<br/>Resolved: events, eras,<br/>set, bands, issues"]
    FCORE["filter.ts<br/>Filter, matcher, prune,<br/>legendEntries"]
  end

  subgraph VIEW["src/view"]
    TV["timeline.ts<br/>TimelineView.setDoc"]
    VTYPES["types.ts<br/>Hit, Gesture, Delegate"]
    PACK["layout.ts<br/>pack, placed lanes"]
    DRAW["draw.ts<br/>draw, drawEvents, drawEras"]
    HIT["hit.ts<br/>hitTest"]
    INPUT["input.ts<br/>bindInput"]
    SCALE["scale.ts + ticks.ts<br/>makeScale, makeTicks"]
    INFO["infobox.ts<br/>renderInfo"]
    LINKS["links.ts<br/>wikiUrl, globeUrl"]
  end

  subgraph UI["src/ui"]
    FUI["filter.ts + legend.ts<br/>wireFilter, wireLegend"]
  end

  subgraph EDIT["edit mode (on top)"]
    ED["editor.ts<br/>Editor implements Delegate"]
    HIST["editor.ts<br/>undoStack, redoStack"]
  end

  PUB --> PAGE
  PAGE --> LOAD
  SAMPLE --> LOAD
  DEMO --> LOAD
  DRAFT -.-> DRAFTF
  DRAFTF -.-> LOAD
  LOAD --> DOCST
  TYPES --- DOCST
  DOCST -->|"view.setDoc"| TV
  SESS --> SAVE
  TV -->|"resolveDoc"| RESOLVE
  RESOLVE --> CAL
  CAL --> RESOLVE
  RESOLVE --> RES
  RES --> PACK
  TV --> SCALE
  SCALE --> DRAW
  PACK --> DRAW
  INPUT --> HIT
  HIT -->|"Hit"| TV
  INPUT -->|"onSelect"| PANEL
  PANEL -->|"view.resolved, selection"| INFO
  INFO --> LINKS
  INFO --> DOM
  ETHEME --> THEME
  ETHEME --> DRAW


  DOCST --> FCORE
  FCORE --> FUI
  FUI -->|"view.setFilter"| TV
  TV -->|"onFilterChange"| FUI

  SETEDIT -.->|"view.delegate"| ED
  INPUT -.->|"down, key, dblclick"| ED
  VTYPES -.- ED
  ED -.->|"Gesture"| INPUT
  ED -.-> HIST
  ED -.->|"getDoc"| DOCST
  ED -.->|"setDoc doc, transient"| DOCST
  DOCST -.->|"re-resolve, redraw"| TV
  DOCST -.->|"if not transient"| SAVE
  SAVE -.-> DRAFT
  SAVE -.-> DEMO
  DOCST -.-> PANEL
```

## State owners

| State | Owner | file:line |
| --- | --- | --- |
| `doc` (current `TimelineDoc`, source of truth for the page) | `DocumentState` | [src/page/document.ts:8](../../src/page/document.ts) |
| `editing` | `DocumentState` | [src/page/document.ts:9](../../src/page/document.ts) |
| `pageId`, `base`, `baseId` (saved version the draft builds on) | `DocumentState` | [src/page/document.ts:10](../../src/page/document.ts) |
| `dirty`, `saving`, `missingShown` | `DocumentState` | [src/page/document.ts:13](../../src/page/document.ts) |
| `api`, `me`, `who` (sign-in) and the renew timer | `Session` | [src/page/session.ts:17](../../src/page/session.ts) |
| `resolved` (`Resolved` model, rebuilt on every `setDoc`) | `TimelineView` | [src/view/timeline.ts:33](../../src/view/timeline.ts) |
| viewport (`u0`, `u1`) and `scale` | `TimelineView` | [src/view/timeline.ts:37](../../src/view/timeline.ts) |
| `selection` | `TimelineView` | [src/view/timeline.ts:60](../../src/view/timeline.ts) |
| `filter` | `TimelineView` | [src/view/timeline.ts:68](../../src/view/timeline.ts) |
| `delegate` (set to the editor while editing) | `TimelineView` | [src/view/timeline.ts:61](../../src/view/timeline.ts) |
| pack cache (`lanes`, `placed`, `packKey`) | `TimelineView` | [src/view/timeline.ts:40](../../src/view/timeline.ts) |
| undo and redo history | `Editor` | [src/edit/editor.ts:59](../../src/edit/editor.ts) |

## Files

- [src/main.ts](../../src/main.ts): wiring; loads the doc, creates `Session` and `DocumentState`, connects view, editor, filter, legend, panel
- [src/page/document.ts](../../src/page/document.ts): `DocumentState` (doc, editing, ids, dirty and saving flags)
- [src/page/session.ts](../../src/page/session.ts): `Session` (api, me, who, renew timer)
- [src/page/page.ts](../../src/page/page.ts): `pageTimelineId`, `published`, `SaveState`
- [src/page/draft.ts](../../src/page/draft.ts): draft and demo storage keys, `readDraft`, `clearDraft`
- [src/page/env.ts](../../src/page/env.ts): page environment (`params`, `embedded`, `online`, `API_URL`)
- [src/page/theme.ts](../../src/page/theme.ts): `setupTheme`
- [src/page/corner.ts](../../src/page/corner.ts): `wireCorner`
- [src/shared/dom.ts](../../src/shared/dom.ts): `h` element helper
- [src/shared/embed-theme.ts](../../src/shared/embed-theme.ts): embed theme and colour parsing
- [src/core/types.ts](../../src/core/types.ts): `TimelineDoc` data types
- [src/core/model.ts](../../src/core/model.ts): `resolveDoc`, `Resolved`, `REvent`, `REra`, `Issue`
- [src/core/calendar.ts](../../src/core/calendar.ts): `buildCalendars`, `parseDate`, formatting
- [src/core/filter.ts](../../src/core/filter.ts): `Filter`, `matcher`, `prune`, `legendEntries`
- [src/view/timeline.ts](../../src/view/timeline.ts): `TimelineView` class; viewport, selection, filter
- [src/view/types.ts](../../src/view/types.ts): `Hit`, `Gesture`, `Delegate`, `Lane`, `Placed`, `Theme`
- [src/view/metrics.ts](../../src/view/metrics.ts): layout constants and fonts
- [src/view/layout.ts](../../src/view/layout.ts): `pack`, text measuring
- [src/view/draw.ts](../../src/view/draw.ts): `draw`, `drawEvents`, `drawEras`, `drawAxis`
- [src/view/hit.ts](../../src/view/hit.ts): `hitTest`, `trackAt`
- [src/view/input.ts](../../src/view/input.ts): `bindInput`, `step`, `hover`
- [src/view/scale.ts](../../src/view/scale.ts): `makeScale` (linear or log)
- [src/view/ticks.ts](../../src/view/ticks.ts): `makeTicks` for the axis
- [src/view/infobox.ts](../../src/view/infobox.ts): `renderInfo`
- [src/view/links.ts](../../src/view/links.ts): `wikiUrl`, `wikiExcerpt`, `globeUrl`
- [src/ui/filter.ts](../../src/ui/filter.ts): `wireFilter`
- [src/ui/legend.ts](../../src/ui/legend.ts): `wireLegend`
- [src/edit/editor.ts](../../src/edit/editor.ts): `Editor`, host callbacks `getDoc` and `setDoc(doc, transient)`

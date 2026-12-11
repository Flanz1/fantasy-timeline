# Timeline page internals

## How to read this

This diagram shows how one timeline page is put together: where the `TimelineDoc` comes from, how it is resolved into a model, how the canvas view and info box consume that model, and how edit mode sits on top. It is drawn after the round-2 fixes; a PR that moves a boundary updates this diagram in the same change. Solid edges are the read path (always present); dashed edges are edit mode only, wired when `setEditing(true)` sets `view.delegate = editor`. Node labels name the file and the function or class. `TimelineView` is a thin class in `timeline.ts`; the pack, draw, hit-test and input code lives in sibling files as functions bound to the view. `main.ts` wires the state objects in `src/page` (`Session`, `DocumentState`) to the view and editor; every whole-document swap (Discard, opening the newest saved copy, loading a draft, Reset) goes through `replaceDoc` in `src/page/swap.ts`, which also clears the undo history. The info box lists a document's warnings (odd but harmless; they never block a save) under its errors, and a document with no usable calendar resolves to an empty timeline with one issue instead of throwing. Note that `resolveDoc` is called by `TimelineView.setDoc`; `main.ts` also calls it, but only to validate a loaded doc (it throws on a bad one).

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
    SAVE["storeInBrowser"]
    SITE["saveToSite"]
    OPEN["openLatest, Discard, Reset"]
    PANEL["renderPanel"]
    SETEDIT["setEditing"]
  end

  subgraph PAGEDIR["src/page"]
    DOCST["document.ts<br/>DocumentState: doc, editing,<br/>pageId, base, baseId,<br/>dirty, saving, missingShown"]
    SESS["session.ts<br/>Session: api, me, who,<br/>renew timer"]
    PAGE["page.ts<br/>pageTimelineId, published"]
    DRAFTF["draft.ts<br/>readDraft, clearDraft"]
    THEME["theme.ts<br/>setupTheme, tellGlobes"]
    ACCENT["accent.ts<br/>createAccent: colour menu"]
    SWAP["swap.ts<br/>replaceDoc"]
    CONF["conflict.ts<br/>conflictDetails"]
    RENEW["renew.ts<br/>keepFresh"]
  end

  subgraph SHARED["src/shared"]
    DOM["dom.ts<br/>h"]
    ETHEME["embed-theme.ts<br/>parseTheme, themeVars"]
    TFWD["theme-forward.ts<br/>themeMessage, frameOrigin"]
    ACC["accent.ts<br/>PRESETS, accentVars"]
    HCT["hct.ts<br/>schemeFromSeed"]
  end

  subgraph CORE["src/core (no DOM)"]
    TYPES["types.ts<br/>TimelineDoc"]
    CAL["calendar.ts<br/>buildCalendars"]
    FMT["format.ts<br/>formatDay, formatRange,<br/>toDateString"]
    RESOLVE["model.ts<br/>resolveDoc"]
    RES["model.ts<br/>Resolved: events, eras, set, bands,<br/>issues (error or warning), usable"]
    STORE["storage.ts<br/>tryStorage"]
    FCORE["filter.ts<br/>Filter, matcher, prune,<br/>legendEntries"]
  end

  subgraph VIEW["src/view"]
    TV["timeline.ts<br/>TimelineView.setDoc"]
    VTYPES["types.ts<br/>Hit, Gesture, Delegate"]
    PACK["layout.ts<br/>pack, placed lanes"]
    DRAW["draw.ts<br/>draw, drawEvents, drawEras,<br/>refreshTheme"]
    HIT["hit.ts<br/>hitTest"]
    INPUT["input.ts<br/>bindInput"]
    SCALE["scale.ts + ticks.ts<br/>makeScale, makeTicks"]
    INFO["infobox.ts<br/>renderInfo: errors, warnings, globe iframe"]
    LINKS["links.ts<br/>wikiUrl, globeUrl"]
  end

  subgraph UI["src/ui"]
    FUI["filter.ts + legend.ts<br/>wireFilter, wireLegend"]
  end

  subgraph EDIT["edit mode (on top)"]
    ED["editor.ts<br/>Editor implements Delegate"]
    FORM["form.ts<br/>eventForm, eraForm"]
    HIST["history.ts<br/>History: undo, redo"]
    SHIFT["shift.ts<br/>shiftDate"]
    NAMES["names.ts<br/>unnamed"]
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
  SITE -->|"api"| SESS
  RENEW -->|"cancelRenew, scheduleRenew"| SESS
  SITE -->|"409"| CONF
  OPEN --> SWAP
  SWAP -->|"replace doc, markSaved or markUnsaved"| DOCST
  SWAP -->|"reset"| HIST
  SWAP -->|"setDoc, select null"| TV
  STORE --> DRAFTF
  STORE --> THEME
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
  INFO --> FMT
  DRAW --> FMT
  STORE --> SAVE
  ETHEME --> THEME
  ETHEME --> DRAW
  TFWD --> THEME
  ACCENT --> THEME
  ACC --> ACCENT
  ACC --> THEME
  HCT --> ACC
  STORE --> ACCENT
  THEME -->|"refreshTheme"| DRAW
  THEME -.->|"wge-theme to the globe's own origin"| INFO


  DOCST --> FCORE
  FCORE --> FUI
  FUI -->|"view.setFilter"| TV
  TV -->|"onFilterChange"| FUI

  SETEDIT -.->|"view.delegate"| ED
  INPUT -.->|"down, key, dblclick"| ED
  VTYPES -.- ED
  ED -.->|"Gesture"| INPUT
  ED -.-> HIST
  ED -.-> FORM
  ED -.-> SHIFT
  ED -.-> NAMES
  SHIFT -.-> FMT
  ED -.->|"blocker: an empty name disables Save"| SITE
  VTYPES -.->|"Gesture.cancel"| INPUT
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
| `pageId`, `base`, `baseId` (saved version the draft builds on) | `DocumentState` | [src/page/document.ts:10-12](../../src/page/document.ts) |
| `dirty`, `saving`, `missingShown`, and `started` (the version the changes began from, for the conflict preview) | `DocumentState` | [src/page/document.ts:13-16](../../src/page/document.ts) |
| `api`, `me`, `who` (sign-in) and the renew timer | `Session` | [src/page/session.ts:16](../../src/page/session.ts) |
| `resolved` (`Resolved` model, rebuilt on every `setDoc`) | `TimelineView` | [src/view/timeline.ts:34](../../src/view/timeline.ts) |
| viewport (`u0`, `u1`) and `scale` | `TimelineView` | [src/view/timeline.ts:38](../../src/view/timeline.ts) |
| `selection` | `TimelineView` | [src/view/timeline.ts:61](../../src/view/timeline.ts) |
| `filter` | `TimelineView` | [src/view/timeline.ts:68](../../src/view/timeline.ts) |
| `delegate` (set to the editor while editing) | `TimelineView` | [src/view/timeline.ts:62](../../src/view/timeline.ts) |
| pack cache (`lanes`, `placed`, `packKey`) | `TimelineView` | [src/view/timeline.ts:41](../../src/view/timeline.ts) |
| undo and redo history | `History`, held by `Editor` | [src/edit/history.ts:6](../../src/edit/history.ts) |

## Files

- [src/main.ts](../../src/main.ts): wiring; loads the doc, creates `Session` and `DocumentState`, connects view, editor, filter, legend, panel; `storeInBrowser` (every change), `saveToSite` (Save), `startSession` (sign-in check). `window.__ft` is a test hook for `e2e/`
- [src/page/document.ts](../../src/page/document.ts): `DocumentState` (doc, editing, ids, dirty and saving flags)
- [src/page/session.ts](../../src/page/session.ts): `Session` (api, me, who, renew timer)
- [src/page/page.ts](../../src/page/page.ts): `pageTimelineId`, `published`, `SaveState`
- [src/page/draft.ts](../../src/page/draft.ts): draft and demo storage keys, `readDraft`, `clearDraft`
- [src/page/env.ts](../../src/page/env.ts): page environment (`params`, `embedded`, `online`, `API_URL`)
- [src/page/theme.ts](../../src/page/theme.ts): `setupTheme`; tells the info-box globe the page's theme (`tellGlobes`)
- [src/page/accent.ts](../../src/page/accent.ts): `createAccent`, the colour theme menu (accent and Light / Dark / System), kept in this browser ([docs/colour-theme.md](../colour-theme.md))
- [src/page/swap.ts](../../src/page/swap.ts): `replaceDoc`, the one whole-document swap (clears undo, sets the unsaved flag)
- [src/page/conflict.ts](../../src/page/conflict.ts): `conflictDetails`, `lossLines`: what **Replace theirs** would overwrite
- [src/page/renew.ts](../../src/page/renew.ts): `keepFresh`, session renewal (tab-only sessions too)
- [src/page/corner.ts](../../src/page/corner.ts): `wireCorner`
- [src/shared/dom.ts](../../src/shared/dom.ts): `h` element helper
- [src/shared/embed-theme.ts](../../src/shared/embed-theme.ts): embed theme and colour parsing
- [src/shared/theme-forward.ts](../../src/shared/theme-forward.ts): `themeMessage`, `frameOrigin` (the message for the info-box globe, and the one origin it may be sent to)
- [src/shared/accent.ts](../../src/shared/accent.ts): `PRESETS`, `accentVars`, the kept accent and its checks, `accentEmbedColours`
- [src/shared/hct.ts](../../src/shared/hct.ts): HCT colour maths and `schemeFromSeed` (hand-kept copy of the globe's)
- [src/core/types.ts](../../src/core/types.ts): `TimelineDoc` data types
- [src/core/model.ts](../../src/core/model.ts): `resolveDoc`, `Resolved` (`usable`), `REvent`, `REra`, `Issue` (`severity`: error or warning)
- [src/core/calendar.ts](../../src/core/calendar.ts): `buildCalendars`, `parseDate`
- [src/core/format.ts](../../src/core/format.ts): `formatDay`, `formatRange`, `toDateString`, `formatDuration`
- [src/core/storage.ts](../../src/core/storage.ts): `tryStorage`
- [src/core/filter.ts](../../src/core/filter.ts): `Filter`, `matcher`, `prune`, `legendEntries`
- [src/view/timeline.ts](../../src/view/timeline.ts): `TimelineView` class; viewport, selection, filter
- [src/view/types.ts](../../src/view/types.ts): `Hit`, `Gesture` (`cancel`), `Delegate`, `Lane`, `Placed`, `Theme`
- [src/view/metrics.ts](../../src/view/metrics.ts): layout constants and fonts
- [src/view/layout.ts](../../src/view/layout.ts): `pack`, text measuring
- [src/view/draw.ts](../../src/view/draw.ts): `draw`, `drawEvents`, `drawEras`, `drawAxis`, `refreshTheme`
- [src/view/hit.ts](../../src/view/hit.ts): `hitTest`, `trackAt`
- [src/view/input.ts](../../src/view/input.ts): `bindInput`, `step`, `hover`
- [src/view/scale.ts](../../src/view/scale.ts): `makeScale` (linear or log)
- [src/view/ticks.ts](../../src/view/ticks.ts): `makeTicks` for the axis
- [src/view/infobox.ts](../../src/view/infobox.ts): `renderInfo` (errors and warnings in the overview, the globe iframe)
- [src/view/links.ts](../../src/view/links.ts): `wikiUrl`, `wikiExcerpt`, `globeUrl` (leaves `year` out beyond ±1,000,000)
- [src/ui/filter.ts](../../src/ui/filter.ts): `wireFilter`
- [src/ui/legend.ts](../../src/ui/legend.ts): `wireLegend`
- [src/edit/editor.ts](../../src/edit/editor.ts): `Editor`, host callbacks `getDoc` and `setDoc(doc, transient)`, `blocker`
- [src/edit/form.ts](../../src/edit/form.ts): `eventForm`, `eraForm`
- [src/edit/history.ts](../../src/edit/history.ts): `History` (undo and redo)
- [src/edit/shift.ts](../../src/edit/shift.ts): `shiftDate`
- [src/edit/names.ts](../../src/edit/names.ts): `unnamed`

# Timeline page internals

## How to read this

This diagram shows how one timeline page is put together: where the `TimelineDoc` comes from, how it is resolved into a model, how the canvas view, the details and the reading panels consume that model, and how edit mode sits on top. It is drawn after the round-2 fixes; a PR that moves a boundary updates this diagram in the same change. Solid edges are the read path (always present); dashed edges are edit mode only, wired when `setEditing(true)` sets `view.delegate = editor`. Node labels name the file and the function or class. `TimelineView` is a thin class in `timeline.ts`; the pack, draw, hit-test, input and overlay code lives in sibling files as functions bound to the view. The view owns one canvas inside a scroll container: the era strip and the date axis are pinned at the top of it and the tracks scroll under them (`scrollY`). What must be pressable or read out on a track (its heading and the "+N events" buttons) is real elements laid over the canvas by `overlay.ts`. The view never opens a panel itself: it tells the page what was pressed (`onGroup`, `onPeriods`, `onRepack`) with plain data (`GroupInfo`, `PeriodsInfo`), and `src/page/reader.ts` opens the panels of `src/ui` and sends the reader's choice back (`select`, `reveal`, `showDay`, `setFilter`). `src/ui` never imports `src/view`. `main.ts` wires the state objects in `src/page` (`Session`, `DocumentState`) to the view and editor; every whole-document swap (Discard, opening the newest saved copy, loading a draft, Reset) goes through `replaceDoc` in `src/page/swap.ts`, which also clears the undo history. The details are closed until an event or era is selected (`renderPanel` hides `#dock`; while editing the dock is always there). About and the edit dock's overview list a document's warnings (odd but harmless; they never block a save) under its errors, through `src/shared/issues.ts`, and a document with no usable calendar resolves to an empty timeline with one issue instead of throwing. Note that `resolveDoc` is called by `TimelineView.setDoc`; `main.ts` also calls it, but only to validate a loaded doc (it throws on a bad one).

```mermaid
flowchart LR
  subgraph SRC["document sources"]
    PUB["timelines/ID.json<br/>published copy"]
    SAMPLE["bundled sample<br/>a chunk of its own, fetched only<br/>without a published copy"]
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
    READER["reader.ts<br/>wireReader: details, lists,<br/>search, jump, About"]
    MODE["chronicle.ts<br/>wireViewMode: Timeline or<br/>Chronicle, and what they share"]
    CORNER["corner.ts<br/>wireCorner: view bar,<br/>the embed's pill"]
  end

  subgraph SHARED["src/shared"]
    DOM["dom.ts<br/>h"]
    ETHEME["embed-theme.ts<br/>parseTheme, themeVars"]
    TFWD["theme-forward.ts<br/>themeMessage, frameOrigin"]
    ACC["accent.ts<br/>PRESETS, accentVars"]
    HCT["hct.ts<br/>schemeFromSeed"]
    ISSUES["issues.ts<br/>errorSummary, warningSummary"]
  end

  subgraph CORE["src/core (no DOM)"]
    TYPES["types.ts<br/>TimelineDoc"]
    CAL["calendar.ts<br/>buildCalendars"]
    FMT["format.ts<br/>formatDay, formatRange,<br/>toDateString"]
    RESOLVE["model.ts<br/>resolveDoc"]
    RES["model.ts<br/>Resolved: events, eras, set, bands,<br/>issues (error or warning), usable"]
    STORE["storage.ts<br/>tryStorage"]
    FCORE["filter.ts<br/>Filter, matcher, prune,<br/>filterCounts"]
  end

  subgraph VIEW["src/view"]
    TV["timeline.ts<br/>TimelineView.setDoc"]
    VTYPES["types.ts<br/>Hit, Gesture, Delegate,<br/>GroupInfo, PeriodsInfo, Placement"]
    PACK["layout.ts<br/>pack: lanes, rows, groups,<br/>undrawn periods"]
    OVER["overlay.ts<br/>syncOverlay: track headings,<br/>+N events buttons"]
    DRAW["draw.ts<br/>draw, drawEvents, drawEras,<br/>refreshTheme"]
    HIT["hit.ts<br/>hitTest"]
    INPUT["input.ts<br/>bindInput"]
    SCALE["scale.ts + ticks.ts<br/>makeScale, makeTicks"]
    INFO["infobox.ts<br/>renderInfo: errors, warnings, globe iframe"]
    LINKS["links.ts<br/>wikiUrl, globeUrl"]
  end

  subgraph UI["src/ui"]
    FUI["filter.ts<br/>wireFilter"]
    LISTS["lists.ts<br/>groupList, periodList,<br/>wireListPanel"]
    FIND["search.ts + jump.ts<br/>wireSearch, wireJump"]
    CHRON["chronicle.ts<br/>chronicleOf, underWay,<br/>wireChronicle: the list"]
    ABOUT["about.ts<br/>aboutDialog"]
    POP["popover.ts<br/>placeBy, isPhone"]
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

  PACK --> OVER
  PACK --> HIT
  INPUT -->|"wheel, drag: scrollY"| TV
  OVER -->|"onGroup, onPeriods: GroupInfo, PeriodsInfo"| READER
  PACK -->|"onRepack"| READER
  READER -->|"select, reveal, showDay, groupAt, setFilter"| TV
  READER --> LISTS
  READER --> FIND
  READER --> ABOUT
  ISSUES --> ABOUT
  ISSUES --> INFO
  LISTS --> POP
  FUI --> POP
  LISTS --> FMT
  FCORE --> FIND
  PANEL -->|"sync"| READER
  READER -->|"sync; a choice made in a panel"| MODE
  MODE -->|"redraw: the details open or close"| PANEL
  MODE -->|"shownEvents, select, reveal, showDay"| TV
  MODE -->|"chronicleOf, underWayList; the open row"| CHRON
  MODE -->|"renderInfo, bare"| INFO
  MODE --> LISTS
  STORE --> MODE
  CHRON --> FMT
  CORNER -->|"zoomBy, fit, setScale, bottomPad"| TV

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
| `resolved` (`Resolved` model, rebuilt on every `setDoc`) | `TimelineView` | [src/view/timeline.ts](../../src/view/timeline.ts) (`resolved`) |
| viewport (`u0`, `u1`) and `scale` | `TimelineView` | [src/view/timeline.ts](../../src/view/timeline.ts) (`u0`, `u1`, `scale`) |
| how far the tracks are scrolled (`scrollY`; the scroll container mirrors it) | `TimelineView` | [src/view/timeline.ts](../../src/view/timeline.ts) (`scrollTo`, `scrollBy`) |
| which tracks are collapsed or have more rows (never saved) | `TimelineView` | [src/view/timeline.ts](../../src/view/timeline.ts) (`collapsedLanes`, `moreRowLanes`) |
| `selection` | `TimelineView` | [src/view/timeline.ts](../../src/view/timeline.ts) (`selection`, `select`) |
| `filter` | `TimelineView` | [src/view/timeline.ts](../../src/view/timeline.ts) (`filter`, `setFilter`) |
| `delegate` (set to the editor while editing) | `TimelineView` | [src/view/timeline.ts](../../src/view/timeline.ts) (`delegate`) |
| pack cache (`lanes`, `placed`, `where`, `packKey`, `zoomKey`) | `TimelineView` | [src/view/timeline.ts](../../src/view/timeline.ts) |
| whether the details are open (`#dock[hidden]`: closed unless something is selected or the page is in edit mode) | `renderPanel` | [src/main.ts](../../src/main.ts) |
| the open list and the way back to it from the details at phone width (`back`) | `wireReader` | [src/page/reader.ts](../../src/page/reader.ts) |
| Timeline or Chronicle (`chosen`, kept in this browser under `fantasy-timeline:view`; what shows is `on`, never the Chronicle in an embed or while editing) | `wireViewMode` | [src/page/chronicle.ts](../../src/page/chronicle.ts) |
| which row of the Chronicle is open: none of its own, it is the view's `selection` | `TimelineView` | [src/ui/chronicle.ts](../../src/ui/chronicle.ts) (`sync`) |
| undo and redo history | `History`, held by `Editor` | [src/edit/history.ts:6](../../src/edit/history.ts) |

## Files

- [src/main.ts](../../src/main.ts): wiring; loads the doc, creates `Session` and `DocumentState`, connects view, editor, filter, reader (`wireReader`), view bar (`wireCorner`) and panel (`renderPanel`, which opens and closes the details); `storeInBrowser` (every change), `saveToSite` (Save), `startSession` (sign-in check). `window.__ft` is a test hook for `e2e/`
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
- [src/page/corner.ts](../../src/page/corner.ts): `wireCorner`: the view bar (zoom, Fit everything, Log scale, Full screen) and the arrow that makes the details taller; in an embed it moves the bar, with Filter…, into the corner of the timeline and sets `view.bottomPad`
- [src/page/reader.ts](../../src/page/reader.ts): `wireReader`: Close details, Previous and Next, the lists behind "+N events" and "+N periods…", Search events, Jump to year, About. With the Chronicle showing, what was chosen in a panel goes to its list instead of the timeline
- [src/page/chronicle.ts](../../src/page/chronicle.ts): `wireViewMode`: the Timeline / Chronicle switch, what a page opens as (`?view=`, the reader's kept choice, a phone's default), going from one to the other at the same place in time, and "N periods under way…". It gives the list of [src/ui/chronicle.ts](../../src/ui/chronicle.ts) the view's events, filter and selection, and the details through `renderInfo`
- [src/shared/dom.ts](../../src/shared/dom.ts): `h` element helper
- [src/shared/embed-theme.ts](../../src/shared/embed-theme.ts): embed theme and colour parsing
- [src/shared/theme-forward.ts](../../src/shared/theme-forward.ts): `themeMessage`, `frameOrigin` (the message for the info-box globe, and the one origin it may be sent to)
- [src/shared/accent.ts](../../src/shared/accent.ts): `PRESETS`, `accentVars`, the kept accent and its checks, `accentEmbedColours`
- [src/shared/hct.ts](../../src/shared/hct.ts): HCT colour maths and `schemeFromSeed` (hand-kept copy of the globe's)
- [src/shared/issues.ts](../../src/shared/issues.ts): `errorSummary`, `warningSummary`, `countOf`: what is wrong with a timeline, in words (no DOM)
- [src/core/types.ts](../../src/core/types.ts): `TimelineDoc` data types
- [src/core/model.ts](../../src/core/model.ts): `resolveDoc`, `Resolved` (`usable`), `REvent`, `REra`, `Issue` (`severity`: error or warning)
- [src/core/calendar.ts](../../src/core/calendar.ts): `buildCalendars`, `parseDate`
- [src/core/format.ts](../../src/core/format.ts): `formatDay`, `formatRange`, `toDateString`, `formatDuration`, and the short forms the timeline writes (`formatYearCompact`, `formatYearsCompact`, `formatSpanCompact`)
- [src/core/storage.ts](../../src/core/storage.ts): `tryStorage`
- [src/core/filter.ts](../../src/core/filter.ts): `Filter`, `matcher`, `prune`, `filterKeys`, `filterCounts`, `toggleOnly`
- [src/view/timeline.ts](../../src/view/timeline.ts): `TimelineView` class; viewport, vertical scroll, lane state, selection, filter, `reveal`, and what the page asks it (`placementOf`, `groupOf`, `groupAt`, `periodsInView`)
- [src/view/types.ts](../../src/view/types.ts): `Hit`, `Gesture` (`cancel`), `Delegate`, `Lane`, `Placed`, `Group`, `GroupInfo`, `PeriodsInfo`, `Placement`, `Theme`
- [src/view/metrics.ts](../../src/view/metrics.ts): layout constants and fonts (`ROWS`, `ROWS_COARSE`, `openingWindow`)
- [src/view/layout.ts](../../src/view/layout.ts): `pack` (periods and events into rows, the rest into groups and the lane's list of periods; pan-independent), lane heights for the window in view, text measuring
- [src/view/overlay.ts](../../src/view/overlay.ts): `syncOverlay`: the track headings and "+N events" buttons as real elements over the canvas, moved by transform in the frame the canvas is drawn
- [src/view/draw.ts](../../src/view/draw.ts): `draw`, `drawEvents`, `drawEras`, `drawAxis`, `refreshTheme`
- [src/view/hit.ts](../../src/view/hit.ts): `hitTest`, `trackAt` (both allow for how far the tracks are scrolled)
- [src/view/input.ts](../../src/view/input.ts): `bindInput` (the wheel scrolls the tracks, with Ctrl or Cmd it zooms, with Shift or sideways it moves through time), `step`, `hover`
- [src/view/scale.ts](../../src/view/scale.ts): `makeScale` (linear or log)
- [src/view/ticks.ts](../../src/view/ticks.ts): `makeTicks` for the axis
- [src/view/infobox.ts](../../src/view/infobox.ts): `renderInfo`: the details of the selected event or era (the wiki excerpt, the globe iframe), and the edit dock's overview with its errors and warnings
- [src/view/links.ts](../../src/view/links.ts): `wikiUrl`, `wikiExcerpt`, `globeUrl` (leaves `year` out beyond ±1,000,000)
- [src/ui/filter.ts](../../src/ui/filter.ts): `wireFilter` (tracks and categories, and each category's colour)
- [src/ui/lists.ts](../../src/ui/lists.ts): `groupList`, `periodList`, `eventRow` (plain data from the model) and `wireListPanel` (the floating list)
- [src/ui/search.ts](../../src/ui/search.ts): `searchEvents`, `wireSearch`
- [src/ui/jump.ts](../../src/ui/jump.ts): `parseYear`, `wireJump`
- [src/ui/chronicle.ts](../../src/ui/chronicle.ts): `chronicleOf`, `underWay`, `underWayList` (plain data from the model: the years, their rows, the era headings, the periods under way) and `wireChronicle` (the list: one row open, the year at the top, the keys)
- [src/ui/about.ts](../../src/ui/about.ts): `aboutDialog`, `aboutLabel`
- [src/ui/popover.ts](../../src/ui/popover.ts): `placeBy`, `isPhone` (700 px, the same number as the stylesheet's)
- [src/edit/editor.ts](../../src/edit/editor.ts): `Editor`, host callbacks `getDoc` and `setDoc(doc, transient)`, `blocker`
- [src/edit/form.ts](../../src/edit/form.ts): `eventForm`, `eraForm`
- [src/edit/history.ts](../../src/edit/history.ts): `History` (undo and redo)
- [src/edit/shift.ts](../../src/edit/shift.ts): `shiftDate`
- [src/edit/names.ts](../../src/edit/names.ts): `unnamed`

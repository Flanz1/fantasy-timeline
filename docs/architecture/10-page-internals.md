# Timeline page internals

## How to read this

This diagram shows how one timeline page is put together: where the `TimelineDoc` comes from, how it is resolved into a model, how the canvas view and info box consume that model, and how edit mode sits on top. It is drawn as of master c8904f3 and will be redrawn after the fixes. Solid edges are the read path (always present); dashed edges are edit mode only, wired when `setEditing(true)` sets `view.delegate = editor`. Node labels name the file and the function or class. Note that `resolveDoc` is called by `TimelineView.setDoc`; `main.ts` also calls it, but only to validate a loaded doc (it throws on a bad one).

```mermaid
flowchart LR
  subgraph SRC["document sources"]
    PUB["timelines/ID.json<br/>published copy"]
    SAMPLE["bundled sample"]
    DEMO["localStorage demo<br/>fantasy-timeline:demo"]
    DRAFT["localStorage draft<br/>online, on top of base"]
  end

  subgraph MAIN["main.ts (host)"]
    PUBFN["published()"]
    LOAD["loadDoc()"]
    DOC["let doc<br/>TimelineDoc"]
    SAVE["save()"]
    PANEL["renderPanel()"]
    SETEDIT["setEditing()"]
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
    SCALE["scale.ts<br/>makeScale"]
    TICKS["ticks.ts<br/>makeTicks"]
    PACK["timeline.ts<br/>pack, placed lanes"]
    DRAW["timeline.ts<br/>draw, drawEvents, drawEras"]
    HIT["timeline.ts<br/>hitTest, bindInput"]
    INFO["infobox.ts<br/>renderInfo"]
    LINKS["links.ts<br/>wikiUrl, globeUrl"]
  end

  subgraph UI["src/ui"]
    FUI["filter.ts<br/>wireFilter"]
    LEG["legend.ts<br/>wireLegend"]
  end

  subgraph EDIT["edit mode (on top)"]
    ED["editor.ts<br/>Editor implements Delegate"]
    HIST["editor.ts<br/>undoStack, redoStack"]
  end

  PUB --> PUBFN
  PUBFN --> LOAD
  SAMPLE --> LOAD
  DEMO --> LOAD
  DRAFT -.-> LOAD
  LOAD --> DOC
  TYPES --- DOC
  DOC -->|"view.setDoc"| TV
  TV -->|"resolveDoc"| RESOLVE
  RESOLVE --> CAL
  CAL --> RESOLVE
  RESOLVE --> RES
  RES --> PACK
  TV --> SCALE
  SCALE --> DRAW
  RES --> TICKS
  TICKS --> DRAW
  PACK --> DRAW
  HIT -->|"Hit"| TV
  HIT -->|"onSelect"| PANEL
  PANEL -->|"view.resolved, selection"| INFO
  INFO --> LINKS

  DOC --> FCORE
  FCORE --> FUI
  FCORE --> LEG
  FUI -->|"view.setFilter"| TV
  LEG -->|"view.setFilter"| TV
  TV -->|"onFilterChange"| FUI
  TV -->|"onFilterChange"| LEG

  SETEDIT -.->|"view.delegate"| ED
  HIT -.->|"down, key, dblclick"| ED
  ED -.->|"Gesture"| HIT
  ED -.-> HIST
  ED -.->|"getDoc"| DOC
  ED -.->|"setDoc doc, transient"| DOC
  DOC -.->|"re-resolve, redraw"| TV
  DOC -.->|"if not transient"| SAVE
  SAVE -.-> DRAFT
  SAVE -.-> DEMO
  DOC -.-> PANEL
```

## State owners

| State | Owner | file:line |
| --- | --- | --- |
| `doc` (current `TimelineDoc`, source of truth for the page) | main.ts module `let` | [src/main.ts:122](../../src/main.ts) |
| `editing` | main.ts module `let` | [src/main.ts:123](../../src/main.ts) |
| `api`, `me`, `who` (sign-in) | main.ts module `let`s | [src/main.ts:126](../../src/main.ts) |
| `pageId`, `base`, `baseId` (saved version the draft builds on) | main.ts module `let`s | [src/main.ts:131](../../src/main.ts) |
| `dirty`, `saving`, `missingShown` | main.ts module `let`s | [src/main.ts:135](../../src/main.ts) |
| `resolved` (`Resolved` model, rebuilt on every `setDoc`) | `TimelineView` | [src/view/timeline.ts:100](../../src/view/timeline.ts) |
| viewport (`u0`, `u1`) and `scale` | `TimelineView` | [src/view/timeline.ts:101](../../src/view/timeline.ts) |
| `selection` | `TimelineView` | [src/view/timeline.ts:118](../../src/view/timeline.ts) |
| `filter` | `TimelineView` | [src/view/timeline.ts:126](../../src/view/timeline.ts) |
| `delegate` (set to the editor while editing) | `TimelineView` | [src/view/timeline.ts:119](../../src/view/timeline.ts) |
| pack cache (`lanes`, `placed`, `packKey`) | `TimelineView` | [src/view/timeline.ts:105](../../src/view/timeline.ts) |
| undo and redo history | `Editor` | [src/edit/editor.ts:59](../../src/edit/editor.ts) |

## Files

- [src/main.ts](../../src/main.ts): host; loads the doc, owns page state, wires view, editor, filter, legend, panel
- [src/core/types.ts](../../src/core/types.ts): `TimelineDoc` data types
- [src/core/model.ts](../../src/core/model.ts): `resolveDoc`, `Resolved`, `REvent`, `REra`, `Issue`
- [src/core/calendar.ts](../../src/core/calendar.ts): `buildCalendars`, `parseDate`, formatting
- [src/core/filter.ts](../../src/core/filter.ts): `Filter`, `matcher`, `prune`, `legendEntries`
- [src/view/timeline.ts](../../src/view/timeline.ts): `TimelineView`, `Hit`, `Gesture`, `Delegate`; viewport, pack, draw, hit-test and input all live here
- [src/view/scale.ts](../../src/view/scale.ts): `makeScale` (linear or log)
- [src/view/ticks.ts](../../src/view/ticks.ts): `makeTicks` for the axis
- [src/view/infobox.ts](../../src/view/infobox.ts): `renderInfo`
- [src/view/links.ts](../../src/view/links.ts): `wikiUrl`, `wikiExcerpt`, `globeUrl`
- [src/ui/filter.ts](../../src/ui/filter.ts): `wireFilter`
- [src/ui/legend.ts](../../src/ui/legend.ts): `wireLegend`
- [src/edit/editor.ts](../../src/edit/editor.ts): `Editor`, host callbacks `getDoc` and `setDoc(doc, transient)`

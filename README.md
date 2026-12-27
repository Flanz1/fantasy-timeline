<img src="assets/icon.svg" width="64" height="64" alt="">

# fantasy-timeline

A web timeline for invented worlds: custom calendars, eras, events, and links to a wiki and a globe.

The site is static files on GitHub Pages (target: timeline.garmeley.com) plus a small Cloudflare Worker for GitHub sign-in and saving. Run locally, it is a demo with no server.

| Where | What |
| --- | --- |
| [`schema/timeline.schema.json`](schema/timeline.schema.json) | data format (JSON Schema 2020-12), every field described. "Reserved" fields are valid but unused: `category.icon`, `event.tags`, `event.image`, `integrations.globe.followCursor`, `view.infoBox.position`, `view.minImportance` |
| [`content/timelines/inara.timeline.json`](content/timelines/inara.timeline.json) | the Inara timeline, kept in step with wiki.garmeley.com; shown on the site and in the demo |
| `content/` | saved timelines and the access list |
| `worker/` | timeline API: sign-in, permissions, saving ([`docs/backend.md`](docs/backend.md): how it works, routes, setup) |
| `src/core` | calendar engine |
| `src/view` | timeline and details |
| `src/edit` | edit mode |
| `src/ui` | widgets: dialogs, menu, snackbar, filter, lists, search, Jump to year, About, People, icons |
| `src/page` | page state and wiring |
| `src/api` | the page's side of the API |
| `src/shared`, `src/css` | small shared helpers, styles |
| [`docs/architecture/`](docs/architecture/README.md) | diagrams and the architecture review |
| [`docs/design-guide.md`](docs/design-guide.md) | look and behaviour (Material You, shared with editor.garmeley.com) |
| [`AGENTS.md`](AGENTS.md) | how to work on this repository |

## Running the demo

```
npm install
npm run dev      # then open the address it prints
npm run validate # every timeline in content/ and the access list against the schemas (works before npm ci)
npm run check    # types, ESLint (eslint.config.js, the globe's rules) and tests (the rules a schema can't state,
                 # such as id = file name, are in tests/model-rules.test.ts)
npm run test:e2e # the browser check: builds, then reading, the phone layout and edit mode in headless Chromium
                 # (once: npx playwright install chromium)
npm run build    # static files in dist/, servable from any folder
```

The browser check (`e2e/`) drives the page through `window.__ft` (view, editor, `getDoc()`), a test hook that ships in production on purpose.

## Using it

**Moving around**

- Scroll: move up and down the tracks. Ctrl/Cmd + wheel: zoom. Shift + wheel or drag: move through time.
- Events are dots, periods are bars.
- Crowded track: **+N events** lists the rest, **+N periods…** lists periods not drawn, **More rows** adds room. The arrow by a track's name collapses it.
- Click an event or era for details. **Close details** or Esc closes them. `[` and `]` step through events.

**Find bar and view bar**

- **Chronicle** / **Timeline**: the same events as a list (oldest first, by year) or on a time axis. Phones open on Chronicle; your choice is remembered.
  - A row opens its details; **Show on timeline** jumps there.
  - **N periods under way…**: earlier periods still running in the top year.
- **Search events**: by name. **Jump to year**: e.g. "904" or "12 BA".
- Zoom, fit everything, full screen.
- **Log scale**: shrinks the distant past so 2.8 million years and the last decade fit on one screen. On unless the timeline or `?scale=linear` turns it off.
- **Filter…**: show or hide tracks and categories, and see category colours. **Only**, or clicking a track's name, shows one alone. In the address: `?tracks=ilrakhan&categories=war,realm`.
- **About**: what the timeline is and how big.
- Round swatch: accent colour and Light / Dark / System (default). Saved in this browser ([`docs/colour-theme.md`](docs/colour-theme.md)).

**Editing**: press **Edit**, then:

| To | Do |
| --- | --- |
| move an event or era | drag it (up or down changes an event's track) |
| change start or end | select it, drag either end |
| add an event | double-click empty space in a track, or Shift-drag a span |
| add an era | double-click or Shift-drag in the era strip |
| change details | use the form under the timeline |
| delete | select and press Delete, or **Delete event** / **Delete era**; **Undo** brings it back |
| undo, redo | Ctrl+Z, Ctrl+Shift+Z |

- Dragging snaps to years, months or days, depending on zoom.
- Demo: changes stay **in this browser only**; the label by the name says if they saved.
- **More…**: **Export JSON** (download), **Import…** (load), **Reset to sample…** (discards your changes).

**On the deployed site**

- **Sign in…**, then **Edit**.
- Changes are a draft in your browser until **Save** commits them. They go live in a minute or two.
- The owner adds others under **People…** (under your username). See [`docs/backend.md`](docs/backend.md).

**Not there yet**

- A list of timelines. Open one with `?t=<id>` or `/v/<id>/`; import a file with a new id and save it to create one.
- Forms for calendars, tracks and categories. Edit the JSON and import it.

## Layout

Which part of the document draws what:

```
┌──────────────────────────────────────────────────────────────┐
│ Search events   Filter…  About      Jump to year  − + ⤢  Log │  find bar and view bar
├───────────────────────────────────────────────┬──────────────┤
│ ERA STRIP    Age of Steel     │ Modern Age    │ DETAILS    ✕ │  eras[], one row per band
│ 900        910        920       927 ▲ now     │ 904 PA       │  one axis, labelled in view.axis.calendar
├───────────────────────────────────────────────┤ name         │  the selected event:
│ ▾ Ilrakhan           +12 periods…  More rows  │ date in each │  its date in each calendar,
│   ▌Vorellan Wars  910 – 919 PA                │ calendar     │  summary and fields,
│   ● Wolfsplague      ● Treaty of Lotsprings   │ summary      │  event.wiki (excerpt + link),
│   +6 events            +3 events              │ wiki excerpt │  event.globe (the globe embed)
│ ▾ Behera                                      │ globe        │
│   ● …                                         │ Previous Next│
└───────────────────────────────────────────────┴──────────────┘
  one lane per tracks[] entry, scrolling under the era strip and the axis;
  events[] with end/ongoing: a bar (a period); without: a dot and its title
```

## Time

Every date becomes an integer **absolute day**. Day 0 is the zero point of the root calendar (the one with no `epoch`); every other calendar gives its zero point as a date in another calendar. So: calendar date → absolute day → any calendar.

Three kinds of calendar:

| kind | years are | example |
| --- | --- | --- |
| `fixed` | built from the same months each year, plus optional leap rules | Common (10 × 40 days), Elven (4 × 90 + 40 intercalary) |
| `lunar` | counted in months of a mean length, untied from the sun | Alder (39.5-day lunations) |
| `observed` | proclaimed, so only exact at recorded anchors | Rakhian (Conflux to Conflux, nominally 3104 days) |

Dates are written as short strings, `[~]YEAR[-MONTH[-DAY]] SUFFIX[@calendar]`:

| string | means |
| --- | --- |
| `903PA` | the year 903PA in the default calendar |
| `~2.8M BA` | about 2,800,000 BA |
| `927-3-14PA` | day 14 of month 3, 927PA |
| `1551@zuhuri` | year 1551 of the Zuhuri calendar |

A date is as precise as you write it. A `start` means the first day of that period, an `end` the last: `644PA`–`652PA` includes all of 652PA.

## Wiki (wiki.garmeley.com)

A static Quartz site on GitHub Pages (`integrations.wiki.type: "quartz"`), built from [LoopSimon/Garmeley](https://github.com/LoopSimon/Garmeley). Not our repository: we only read it.

- **Links:** `event.wiki` is the note's full vault path, optionally with `#Heading`.
  - URL: `baseUrl` + `/` + the path as Quartz writes it: lower-cased, spaces as `-`, `&` as `-and-` (`Cities, Locations & Wonders/…` → `cities,-locations--and--wonders/…`).
  - A folder note (`The World/Behera/Behera`) is the folder's index (`the-world/behera/`). A bare note name does not work.
  - The wiki has no heading anchors yet, so `#Heading` links open the top of the page.
- **Excerpts:** details fetch the note's page (GitHub Pages allows cross-origin reads) and show the first paragraph of its `<article>`, as text only.
- **Colours:** the wiki sends the embed its theme (mode, card, text, accent) as a `wge-theme` message. Without one, the embed uses bundled wiki colours; a daily workflow opens a PR when they change ([`docs/wiki-theme.md`](docs/wiki-theme.md)). Colours in the embed's URL win over both.
- **Dates:** the wiki's notation works as is. All 849 `data-date` values in the Complete Timeline note parse, so it can be imported as a starting set.

## Globe (editor.garmeley.com)

- `event.globe` holds the globe embed's URL parameters (`region`, `regions`, `pins`, `routes`, `lat`, `lon`, `zoom`, `view`).
- The iframe address is `integrations.globe.baseUrl` + those + `year`.
- `year` is a signed integer; `integrations.globe.year` says how dates convert (`negative`: 229BA → `-229`).
- The globe reads `year` only from its URL (there is no "set year" message). Years beyond ±1,000,000 are left out.
- The timeline sends the globe its theme with a `wge-theme` message, only to the frame's own origin, and again on every change.

## Embedding the timeline

Embed it in a wiki note as an iframe, like the globe. An embed shows only the timeline, a few corner buttons (Filter…, zoom, Fit everything, Log scale, Full screen) and details of what you select. No top bar, search, Jump to year or editing.

URL parameters:

| parameter | effect |
| --- | --- |
| `t` | which saved timeline to show (the same as the address `/v/<id>/`); without it, the first one |
| `event` | open with this event selected |
| `from`, `to` | visible range, as date strings |
| `scale` | `linear` or `log` |
| `view` | `timeline` or `chronicle`: which of the two the page opens as (never the Chronicle when embedded) |
| `tracks`, `categories` | show only these, as comma-separated ids |
| `eras`, `infobox` | `0` hides that part (`infobox=0`: the details never open) |
| `theme` | `light` or `dark`; embedded also `auto` (the default: follow the reader's system) |
| `accent`, `panel`, `text` | embedded only: those colours, as hex with `#` written `%23` |
| `embed` | `1` shows the embedded layout outside an iframe |
| `edit` | `1` opens in edit mode (on the deployed site: once signed in) |

**Colours and messages**

- Same four tokens as the globe embed (`--wge-bg`, `--wge-on`, `--wge-accent`, `--wge-on-accent`), so styling the globe styles the timeline. Default: the wiki's colours ([`docs/wiki-theme.md`](docs/wiki-theme.md)).
- On load it posts `{ type: "wge-theme-request" }` to its parent and accepts `{ type: "wge-theme", theme, panel, text, accent }`. Colours in the URL win.
- When the selection changes it posts `{ type: "ft-select", event }` to `"*"`, for any page that frames it. Only the event id, or `null` (nothing or an era).

Still to come: a `calendar` parameter.

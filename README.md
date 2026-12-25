<img src="assets/icon.svg" width="64" height="64" alt="">

# fantasy-timeline

A web timeline for invented worlds: custom calendars, eras, events, and links out to a wiki and a globe embed.

This repository holds the data format, the page, and the backend that lets people sign in with GitHub and save timelines to it. The site is static files on GitHub Pages (target: timeline.garmeley.com) plus a small Cloudflare Worker; run locally, the page is a demo with no server.

- [`schema/timeline.schema.json`](schema/timeline.schema.json) is the data format (JSON Schema 2020-12). Every field is described there. Six are marked "Reserved": `category.icon`, `event.tags`, `event.image`, `integrations.globe.followCursor`, `view.infoBox.position` and `view.minImportance` are valid but nothing uses them yet.
- [`content/timelines/inara.timeline.json`](content/timelines/inara.timeline.json) is the Inara timeline, built from wiki.garmeley.com and kept in step with it. The site shows it, and the local demo opens on it.
- `src/core` is the calendar engine, `src/view` the timeline and the details of what is selected, `src/edit` the edit mode, `src/ui` the widgets around it (dialogs, menu, snackbar, filter, the lists behind "+N events", search, Jump to year, About, the People dialog, icons), `src/page` the page's state and wiring (session, document, draft, theme, renewal, the conflict preview, the reading panels), `src/shared` small neutral helpers (the element builder, the embed theme, the wording of a timeline's issues), `src/css` the styles, `src/api` the page's side of the backend.
- `worker/` is the timeline API (sign-in, permissions, saving), `content/` the saved timelines and the access list. [`docs/backend.md`](docs/backend.md) explains how they fit together, the API, and the one-time setup.
- [`docs/architecture/`](docs/architecture/README.md) has the diagrams: runtimes, folder dependencies, data flow, sign-in, save and the page's internals, plus the architecture review.
- [`docs/design-guide.md`](docs/design-guide.md) is how it should look and behave: Material You, shared with editor.garmeley.com. [`AGENTS.md`](AGENTS.md) is how work on this repository is done.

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

The browser check (`e2e/`) drives the page through `window.__ft` (the view, the editor and `getDoc()`), a test hook that ships in production on purpose.

**Looking around.** The tracks sit under one date axis and scroll up and down like a page: the wheel scrolls them, Ctrl (or Cmd) and the wheel zooms, Shift and the wheel or a drag moves through time. Events are a dot with their title, periods a bar with their name and years. Where a track is too crowded to write everything, a **+N events** button under it lists the rest by name, and **+N periods…** in its heading lists the periods that are not drawn; **More rows** gives the track more room, and the arrow before its name collapses it. Click an event or era (or choose one from a list) to read about it in the details, which open beside the timeline and close again with **Close details** or Esc.

**Reading it as a list.** **Chronicle**, beside **Timeline** at the start of the find bar, shows the same events as a list to read, oldest first, a section a year, with every title written out. A row opens in place with the details, and **Show on timeline** goes to that event on the timeline. The periods that began earlier and are still running in the year at the top are behind **N periods under way…**. The filter, the selected event and the place in time are the same in both, and the page remembers which one you chose; a phone opens on the Chronicle. Above the timeline, **Search events** finds an event by name, **Jump to year** goes to a year ("904", "12 BA"), and the buttons beside it zoom, fit everything and go full screen; **Log scale**, on unless the timeline or `?scale=linear` says otherwise, compresses the deep past so 2.8 million years and the last decade fit on one screen. **Filter…** hides whole tracks and categories, and shows which colour is which category: untick what you don't want, or press **Only** to see one alone, which is also what clicking the name of a track does. Add `?tracks=ilrakhan&categories=war,realm` to the address to open the page that way. **About** says what the timeline is and how much is in it. `[` and `]` step through events in order. The round swatch in the top bar opens the colour theme menu, as on the wiki: the accent colour (the editor's and the wiki's presets, or any colour) and Light / Dark / System (System, the default, follows the device); the choice stays in this browser ([`docs/colour-theme.md`](docs/colour-theme.md)).

**Editing.** Press **Edit**, then:

| To | Do |
| --- | --- |
| move an event or era | drag it; drag an event up or down to change its track |
| change when it starts or ends | select it, then drag either end |
| add an event | double-click empty space in a track, or Shift-drag to draw a span |
| add an era | double-click or Shift-drag in the era strip |
| change details | use the form in the dock under the timeline |
| remove | select it and press Delete, or use **Delete event** in the form; **Undo** in the message that follows brings it back |
| undo, redo | Ctrl+Z, Ctrl+Shift+Z |

Dragging snaps to years, months or days depending on how far you are zoomed in. Changes are kept in this browser only, and the chip beside the name says whether they were saved. Under **More…**, **Export JSON** downloads the timeline, **Import…** loads one and **Reset to sample…** goes back to the start.

**On the deployed site** editing needs a sign-in: **Sign in…**, then **Edit**. Changes are kept as a draft in the browser until **Save** commits them to the repository; the site shows them a minute or two later. **People…** (under your username) is where the owner adds others. See [`docs/backend.md`](docs/backend.md).

**Not there yet:** a list of timelines to pick from (open one with `?t=<id>` or `/v/<id>/`; importing a file with a new id and saving it creates one), and forms for calendars, tracks and categories (edit those in the JSON and import it).

## Layout

Each part of the screen is drawn from one part of the document.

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

Every date resolves to an integer **absolute day**. Day 0 is the zero point of the root calendar (the one calendar with no `epoch`); every other calendar states its own zero point as a date in another calendar. That is the whole conversion model: calendar date → absolute day → any other calendar.

Calendars come in three kinds:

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

A date is as precise as it is written. As a `start` it means the first day of that period, as an `end` the last, so `644PA`–`652PA` covers all of 652PA.

## Wiki (wiki.garmeley.com)

The wiki is a static Quartz site on GitHub Pages (`integrations.wiki.type: "quartz"`), built from the public repository [LoopSimon/Garmeley](https://github.com/LoopSimon/Garmeley) (not ours: we only read it). That shapes four things:

- **Linking out.** `event.wiki` is the note's full vault path, optionally with `#Heading`. The page URL is `baseUrl` + `/` + the path as Quartz writes it: every folder and the name lower-cased, spaces as `-`, `&` as `-and-` (`Cities, Locations & Wonders/…` → `cities,-locations--and--wonders/…`). A folder note (`The World/Behera/Behera`) is the folder's index page (`the-world/behera/`). A bare note name does not work in a URL. Headings on the wiki have no anchors yet, so `#Heading` links open the top of the page.
- **Reading in.** GitHub Pages allows cross-origin reads, so the details load the note's page itself and take the opening paragraph from its `<article>`, as text only.
- **Colours.** The wiki sends the embedded timeline its theme (the mode showing, its card colour, text colour and accent) as a `wge-theme` message, so the embed follows Quartz's light/dark toggle and the reader's accent. A host that sends nothing gets the bundled defaults, which are the wiki's own colours: a daily workflow reads its theme, `quartz/styles/custom.scss`, and opens a pull request when they change ([`docs/wiki-theme.md`](docs/wiki-theme.md)). Colours in the embed's URL win over both.
- **Existing dates.** The date strings accept the wiki's own notation unchanged. All 849 `data-date` values in the Complete Timeline note parse, so that note can be imported as a starting set of events.

## Globe (editor.garmeley.com)

`event.globe` holds the globe embed's own URL parameters (`region`, `regions`, `pins`, `routes`, `lat`, `lon`, `zoom`, `view`). The details build its iframe as `integrations.globe.baseUrl` + those parameters + `year`.

The embed's `year` is a signed integer, so `integrations.globe.year` says how a date becomes one: `negative` sends 229BA as `-229`.

The embed reads `year` only from its URL, so the details set it when they build the iframe's address; a year beyond ±1,000,000 (which the globe ignores) is left out of the address. A "set year" message is not supported: neither the globe nor the timeline builds one. The timeline does tell the globe in the info box about its theme (light or dark and its colours) with a `wge-theme` message, sent only to the frame's own origin and again whenever the theme changes.

## Embedding the timeline

The page can be dropped into a wiki note the same way the globe is, as an iframe. Inside an iframe it shows only the timeline, a small pill of buttons in its corner (Filter…, zoom, Fit everything, Log scale, Full screen) and, once something is selected, its details: no top bar, no search, no Jump to year and no editing. URL parameters the demo reads:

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

The embedded page takes its colours the way the globe embed does, from the same four tokens (`--wge-bg`, `--wge-on`, `--wge-accent`, `--wge-on-accent`), so a host page that styles the globe styles the timeline too; by default they are the wiki's own colours ([`docs/wiki-theme.md`](docs/wiki-theme.md)). It posts `{ type: "wge-theme-request" }` to its parent on load and accepts a `{ type: "wge-theme", theme, panel, text, accent }` reply; colours in the URL win over the page's. It also posts `{ type: "ft-select", event }` to its parent when the selection changes: an intended hook for any page that frames the timeline. It goes to `"*"` (the parent is unknown) and carries only the selected event's id, or `null` when nothing or an era is selected.

Still to come: a `calendar` parameter.

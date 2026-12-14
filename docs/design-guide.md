# Design guide

How the timeline page, its edit mode and the embedded timeline should look and behave. It is the design guide of
editor.garmeley.com (`Flanz1/world-globe-embed`, `docs/design-guide.md`) applied to this project, so the two sites read
as one. New UI follows these rules; the design review checks plans and PRs against them.

The rules shared with the globe editor and the wiki (palette and roles, type, buttons, touch, focus, contrast, motion,
how an embed gets its theme, how to check a change) are in the globe repository's
[design-core.md](https://github.com/Flanz1/world-globe-embed/blob/main/docs/design-core.md). This guide adds what is
specific to the timeline; read both.

## Principles
- **Calm and familiar.** The same feature has the same name, control and place everywhere, and the same as on the
  globe editor where both sites have it (Undo, Redo, More…, the save chip, the embed's corner pill).
- **Reading comes first.** At the width the page opens at, a visitor reads names and dates without touching anything:
  events have their title beside them, periods their name and years, tracks their heading. Nothing floats over the
  tracks, and what there is no room to write is one press away in a list, never dropped.
- **The embed stays simple.** No settings, no top bar, no find bar and no Jump to year in an embedded timeline: only
  the small pill in the corner (Filter…, zoom, Fit everything, Log scale, Full screen) and the details of what is
  selected. Its colours come from the URL (`theme`, `accent`, `panel`, `text`), the page around it or the bundled
  defaults, never from a control.
- **Always live.** No static image exports of a timeline: an embed must keep following the data.
- **Works at 375 px.** Nothing scrolls sideways at phone width.

## Colours and type
The palette, the role list, where things sit, the type scale and the contrast rules are in design-core. Specific to the
timeline:
- Every UI colour uses a role token from `src/css/tokens.css`. That file adds `inverse-primary` to the core role list.
  The values are the globe editor's default scheme (Rosé Pine, light: Dawn, dark: main) mapped onto the roles by hand;
  the page's palette is not generated. Embedded, the four `--wge-*` base tokens are the wiki's own colours, generated
  from its Quartz stylesheet ([wiki-theme.md](wiki-theme.md)): never write them by hand. Never hard-code a UI colour or
  add a `var()` fallback.
- Where things sit here: page, timeline, find bar and view bar `surface` (the view bar `surface-container` where it
  sits under the timeline at phone width); top bar `surface-container`; the details `surface-container-low` with an
  `outline-variant` hairline; boxes inside them, the floating panels (Filter, the lists, search results) and the
  "+N events" buttons `surface-container-high`; menus `surface-container`. Embedded, the corner pill is `--wge-panel`.
- Themes: light/dark follow the system; `[data-theme=light|dark]` on `<html>` overrides it (Light / Dark in the colour
  theme menu, kept in this browser; System goes back to following the system). The same menu picks the accent colour
  ([colour-theme.md](colour-theme.md)); embedded, none of it applies and the host page's colours win.
- **The timeline canvas is UI**, so it follows the theme: it draws with `--ft-bg`, `--ft-on`, `--ft-muted`, `--ft-line`,
  `--ft-lane`, `--ft-accent` and `--ft-on-accent`, which `tokens.css` maps to the roles. **Event, era, track and
  category colours are data** and are never themed; text on a data colour is near-black or white, whichever reads
  better. The globe frame uses `--app-map-bg` (#14120f) in both themes.
- Type: the 12 px hint is `.small`; the title in the details and in a list is 16 px/600. On the timeline
  (`src/view/metrics.ts`): event titles 14 px; period names and era names 13 px; the years on a period, the axis
  labels and the "+N events" buttons 12 px; track headings 16 px/600. An event or period of importance 4 or 5 is
  written in 600. Nothing on the timeline is smaller than 12 px.
- Contrast: `tests/theme.test.ts` checks every on-colour. Text on the canvas and in the panels uses the roles, so it
  follows the same AA rule as everything else.

## Spacing and shape
- Gaps: 16 px between blocks (the rest as in design-core).
- Radius: 12 px boxes inside the details (the wiki excerpt) and the floating panels, 8 px text fields, badges, menus
  and the rows of a list, 28 px dialogs, buttons are pills. The page itself (top bar, bars, timeline, details) has no
  radius; at phone width a sheet has 20 px top corners.

## Buttons
- **Filled** (plain `<button>`, primary): one per view, the main action (Done while editing; the action of a dialog).
- **Tonal** (`.tonal`, secondary-container): Edit-type actions (Edit).
- **Outlined** (`.ghost`): the default for everything else.
- **Text** (`.text`): low emphasis: More…, Cancel, Dismiss.
- **Danger**: `ghost danger` (error text) in rows and forms; filled `danger` only in the confirm dialog.
- Sizes: 40 px; 32 px in the top bar (except the 40 px colour theme swatch, as on the wiki), the find bar, the view
  bar, the details, the floating panels and the edit form; 28 px in a track's heading and 26 px for its pills and the
  "+N events" buttons, which are no taller than the row they sit in. State layers and the focus ring: design-core.
- **Pressed toggles** (Log scale, a track's More rows) use `aria-pressed`, `secondary-container` and a tick, never the
  primary fill.
- **Button rows** sit on one line. When there's no room, the row scrolls sideways inside itself; buttons never wrap
  their text and never push the page wider. (The globe's generated gallery and atlas pages wrap their card actions;
  nothing here does.)
- More…, labels and `…` follow design-core.

## Names (use exactly these)
Timeline, Chronicle, event, period, era, track, category, calendar, details, *Search events*, *Filter…*, *About*,
*Show all*, *Only*, *Show on timeline*, *N periods under way in 904 PA…*, *Jump to year*, *Zoom out*, *Zoom in*, *Fit everything*, *Log scale*, *Full screen*, *More rows*,
*+N events*, *+N periods…*, *Close details*, *Previous*, *Next*, *Export JSON*, *Import…*, *Reset to sample…*; on
the deployed site also *Sign in…*, *Sign out*, *Save*, *People…* and *Discard my changes…* (which takes the place of
*Reset to sample…*).
- An **event** has a start and may have an end. One with an end (or still going) is a **period** on the page: a bar
  with its name and years. One without is drawn as a dot with its title. Both are events in the data, in the lists
  and in counts ("+12 events", "1854 events"); *period* is only for telling the two shapes apart.
- An **era** is a named span in the strip along the top; a **track** is one horizontal lane of events, with a heading.
  A row of the era strip is a *row* to a person (`band` in the data).
- The **details** are what the page shows about the selected event or era. Older text, the code and the embed's
  `infobox=0` parameter call them the info box; the arrow that makes them taller still says *Expand the info box*.
- Code, files and addresses keep the schema's names (`band`, `importance`, `ongoing`). Only what a person reads
  changes: *Still going* for `ongoing`.

## Touch
On `(pointer: coarse)` every control has a 44 px hit area (top bar, find bar, view bar, the embed's pill, the
details' buttons, form fields, menus, the rows of a list). On the timeline the rows are taller for a finger
(`ROWS_COARSE`: events 36 px, periods 34 px, headings 46 px): a track's collapse button and name are 44 px, and its
pills and the "+N events" buttons stay as tall as they look but take the finger over 44 px (an `::after` that
reaches past them, measured from inside the 1 px border).

## The timeline page
- Top bar: the timeline's name, the save chip, then the tools on the right: the colour theme swatch and **Edit**. On
  the deployed site a reader sees **Sign in…** (outlined) instead of Edit; signed in, their username (a text button
  that opens a menu: People…, Sign out) sits before Edit.
- The colour theme swatch (a round button showing the accent) opens the wiki's menu: the accent presets, Custom… and
  Light / Dark / System. These choices are kept in this browser. No swatch while editing or in embeds.
- Readers who can edit see the save state in the top bar. Saved has a tick. A failed save shows an exclamation
  mark and the reason on the error container. Unsaved changes use an exclamation mark on the warning container.
  Sample and Saving use words alone on wide screens. **At 600 px and below** every state has a compact icon,
  including a circled i for Sample and a spinner for Saving. The spinner stays still with reduced motion.
  Keep the words in the accessibility tree (`role="status"`) and in the tooltip. Check a slow save at 375 px.
- **Find bar and view bar**: one line between the top bar and the timeline, 32 px controls. Find, on the left:
  *Timeline / Chronicle* (one segmented button), *Search events* (a search field), *Filter…* and *About*. View, on
  the right: *Jump to year* (a field and its arrow button), *Zoom out*, *Zoom in*, *Fit everything*, *Log scale* (a
  toggle) and *Full screen*. Icon-only ones have `aria-label` and `title`; those with a key name it in the tooltip.
  At 1100 px and below the switch keeps only its icons, at 900 px and below so do Filter… and About (all keep their
  names). At 700 px and below the
  find bar stays on top and the view bar goes under the timeline, scrolling sideways inside itself. Nothing in either
  bar floats over the timeline.
- **Timeline / Chronicle**: the same events two ways. The half that is showing is tonal (`aria-pressed`), with no
  tick: a tick marks a toggle that is on, and this is a choice between two. The two share the filter, the selected
  event and the place in time, so switching never loses the reader: the Chronicle opens on the selected event, else
  on the first year in the timeline's window, and the timeline comes back on the selected event, else with the year
  at the top of the list a quarter of the way in (exactly where it was when the list was not scrolled). What the
  reader chose is kept in this browser. Without a choice a phone (700 px and below) opens on the Chronicle and
  anything wider on the Timeline; `?view=timeline` or `?view=chronicle` says which and wins; a link to a place on the
  timeline (`?event=`, `?from=&to=`, `?scale=`) opens the Timeline unless the reader has chosen. Edit mode and embeds
  are always the Timeline, and have no switch.
- **The timeline**, top to bottom: the era strip, one date axis, then the tracks. The strip and the axis are pinned;
  the tracks scroll up and down under them, so every track is read against the same dates. There is no axis at the
  bottom and none per track.
- **A track** starts with its heading: a collapse button (`aria-expanded`), its name (16 px/600; a button that shows
  the track alone, and again shows them all, as *Only* does in the filter), then, when they apply, *+N periods…* and
  *More rows* (`aria-pressed`). Collapsed, a track is its heading with "N events in view". A track is only as tall as
  the rows it uses in the window in view, and its height eases when that changes.
- **Periods and events are told apart by shape.** Periods sit in thin rows at the top of their track: a bar tinted in
  its colour with a solid cap where it starts, its name in the text colour and its years after it ("910 – 919 PA");
  the end fades out and the years say "since 922 PA" when it is still going; "◂" marks a bar that began left of the
  view. A name that does not fit is written after a short bar, or cut with "…" inside one. Under them, events: a 10 px
  dot in the event's or its category's colour (a ring when it has neither) with the title after it, cut with "…" at
  230 px (190 px on a phone). The most important are placed first, then the earliest; nothing ever overlaps.
- **What has no room is behind a button, in words.** Events that find no row (three rows of them, four on a phone,
  eight with *More rows*) are counted by a **+N events** button under the track's events, one for each stretch of
  years that is wide enough for it ("900 – 904 PA"). It opens a list: *Without a label on the track*, then *Labelled
  on the track*, each event with its full name, date and category. Periods that find no row (two rows, six with
  *More rows*), or are wider than the view, are counted by the heading's **+N periods…**, whose list is sorted by
  category. Choosing a row selects the event, draws it on its track and opens its details. Beside a sidebar the list
  stays open with the chosen row marked (`aria-current`, tonal and bold, never colour alone); pressing its button
  again, Escape or a click elsewhere closes it, and the focus goes back to the button.
- **Selection**: the selected event has a tonal pill and a ring around its dot and title; a line in the accent colour
  runs through every track at its date (a band over a period's years), and its date is written in a pill on the axis.
  A selected event that had no label is given one, so selecting never leaves the reader looking at nothing.
- **Gestures.** The wheel scrolls the tracks, as it scrolls any page. Ctrl or Cmd and the wheel (a pinch on a
  touchpad) zooms at the pointer. Shift and the wheel, or a sideways wheel, moves through time. A drag moves through
  time and up and down the tracks; a double-click zooms in. By touch, one finger drags through time and scrolls the
  tracks, two pinch to zoom. Keys on the timeline: the arrows (Shift for half a screen), `+`/`−`, `Home` fits, `[`
  and `]` step through events, `Esc` clears the selection. Never take the plain wheel for zooming again: it is what
  kept people from reaching the lower tracks.
- **Search events** finds events by name among those the filter shows, whether or not they have a label at this zoom.
  Results float under the field (name, date, track and category; the first 40); Down goes into them, Enter takes the
  first, Escape closes them and keeps what was typed. No match says so, and when the filter hides matches it says how
  many and offers *Show all*.
- **Jump to year** reads a year as the timeline writes it ("904", "904 PA", "12 BA") and moves there at the same zoom,
  the year a quarter of the way in from the left. A year it cannot read, or one the timeline does not reach, is said
  under the field (`role="alert"`, `aria-invalid`), the timeline stays where it is, and typing clears the message.
- **Filter…** opens a floating panel under its button (above it in an embed): a tick box per track and per category
  with how many events each would show, **Only** beside each to show it alone (again on the one that stands alone
  brings the rest back), and **Show all**. It is also where the colours are explained: each category's row has its
  swatch (a ring for a category with no colour), under *Categories and their colours*. There is no separate legend. A
  filter changes what the page shows, never the timeline, and is not saved; `?tracks=` and `?categories=` open the
  page with one. While a filter is on, the button has the tonal fill and a dot, and says how many events show ("823
  of 1854"); *Fit everything* fits what shows. The selected event always shows, so an event being edited never drops
  out of sight.
- **About** opens a dialog with what the timeline is: its description, how many events and eras it has, and what
  could not be placed on it. The button carries a dot, and says so in its name, when something could not be placed.
- **The details** are closed until an event or era is selected, so the timeline has the whole width. Then they are a
  sidebar on the right (360 px; 320 px at 1000 px and below): *Close details* at the top right, the date, name,
  calendars, summary, wiki excerpt and the globe frame in one column that scrolls, and *Previous* / *Next* along the
  foot. Closing them (the button, or Escape) clears the selection and puts the focus back on the timeline. At 700 px
  and below they are a sheet under the timeline (46% of the room, 70% with the arrow), never over it; an event chosen
  from a "+N events" list there has a back button to that list ("900 – 904 PA, 7 events"), because the list made
  way for the sheet. `?infobox=0`, or a timeline that says so, keeps them closed.
- **The Chronicle** is a list to read, oldest first, in one column (820 px at most): a section for every year
  something starts in, in the calendar of the axis. The year stays in sight while its rows scroll by, at the left of
  them with what it holds on two lines ("2 events", "1 period begins"), and as a bar across the top at 700 px and
  below. An era's name, on a band tinted with its colour, comes before the year it begins in (and the era in force
  heads the list); up to ten skipped years get a quiet line ("861 – 863 PA: no events", "… with this filter" when one
  is on), and a longer silence shows in the headings themselves.
  - A **row** is a button with the event's full name, wrapped and never cut (bold from importance 4, muted at 1), and
    a line of small print: a period's years and how long it ran, or *still going*; then the track and the category. A
    moment has a dot in its colour (a ring when it has none); a period a small bar, which fades out to the right while
    it is still going, so the two are told apart without colour. Within a year the weightiest come first.
  - Pressing a row **opens it in place**: outlined, with the details under the name (date, calendars, summary, fields,
    wiki excerpt, globe) and *Show on timeline*. One row is open at a time, and it is the selection; pressing it again
    or Escape closes it. There is no sidebar and no sheet in the Chronicle. The row that was pressed stays under the
    pointer when another closes above it.
  - **What else is going on** is not in the year's own list, which holds only what starts then: *N periods under way
    in 904 PA…* in the view bar counts the periods that began before the year at the top of the list and still run in
    it, and opens them as a list (those ending that year first, then by category). Choosing one goes to its own row.
    At 1100 px and below the button says "297 under way…"; its name stays whole.
  - Zoom, Fit everything and Log scale are not offered: there is nothing to zoom. *Jump to year* scrolls the list to
    the year (or the next one that has a section) and puts the focus on its heading; *Search events* opens the row of
    what was chosen; the filter applies as it does to the timeline, and a filter that leaves nothing says so with
    *Show all*.
  - Keys: the list is one Tab stop. Up, Down, Home and End move between rows, Enter or Space opens one, `[` and `]`
    step to the row before or after the open one, Escape closes it.
- **Floating panels** (Filter, a list, search results) are popovers placed by `src/ui/popover.ts`: under what opened
  them, above when there is no room, never past the edge of the timeline. At 700 px and below Filter and the lists
  are sheets along the bottom.
- **Breakpoints**: 1100 px (icon-only Timeline / Chronicle, "N under way…"), 1000 px (narrower details), 900 px
  (icon-only Filter… and About), 700 px (phone: the page opens on the Chronicle, whose year headings are bars across the top; view bar under
  the timeline, details and panels as sheets, one more row of events, shorter titles, and the timeline opens on the
  start of its range rather than all of it), 600 px (compact top bar and save chip).

## Edit mode
- Top bar: the name, the save chip, Undo, Redo (icon buttons, key in the tooltip, `aria-keyshortcuts`), **+ Event**,
  **More…** (Export JSON, Import…, then Reset to sample…) and **Done**. No colour theme swatch while editing. Under
  600 px the name is visually hidden. On the deployed site **Save** (tonal) sits before More…; it is disabled, with
  a title saying why, when there is nothing to save. Done stays the one filled button.
- A hint bar on its own line under the timeline names what is selected and the next step (light on dark in both
  themes, with its own fixed colours). It covers nothing.
- While editing, the details are a dock under the timeline, at every width: the form of what is selected, or the
  overview with what could not be placed and **+ Event**. It never closes and keeps one height (256 px, less on a
  short page), so the timeline never jumps while clicking around; the arrow at its top right (*Expand the info box* /
  *Collapse the info box*, `aria-expanded`) takes it to 70% of the height and back, and the choice is kept in this
  browser. Leaving edit mode with nothing selected closes it.
- Dragging an event near the top or bottom of the tracks scrolls them, so it can be taken to a track that is out of
  sight; a double-click on an empty stretch adds an event on the track under the pointer. In edit mode a finger drags
  events, so the view scrolls the tracks itself.
- Reversible edits need no confirm: deleting an event or era shows the snackbar with Undo. Only *Reset to sample…*
  (*Discard my changes…*) asks first, because it also drops the undo history, and so does saving over a version
  someone else saved in the meantime.

## Embed
- Colours: the four base tokens of the globe embed, `--wge-bg`, `--wge-on`, `--wge-accent`, `--wge-on-accent`, and
  what `tokens.css` mixes from them (`--wge-panel`, `--wge-solid`, `--wge-chip`, `--wge-muted`, `--wge-off`,
  `--wge-hover`, `--wge-line`, `--wge-pressed`). Embedded, every M3 role is mapped onto those tokens
  (`:root.embed`), so components need no second set of rules. Never hard-code one.
- Where a colour comes from, strongest first: the URL (`?theme=`, `?accent=`, `?panel=`, `?text=`), the page's
  `wge-theme` message, then the bundled defaults, which follow `prefers-color-scheme`
  ([design-core.md](https://github.com/Flanz1/world-globe-embed/blob/main/docs/design-core.md#embeds-and-theme)).
  **The wiki sends the message**, with its card colour as the panel; a host that sends nothing gets the bundled panel,
  the light `surface-container-lowest` or dark `surface` ([wiki-theme.md](wiki-theme.md)). `src/shared/embed-theme.ts` checks every value.
- Bottom right is for the corner pill only, on `--wge-panel`: Filter…, Zoom out, Zoom in, Fit everything, Log scale,
  Full screen (`src/page/corner.ts` moves the view bar there). It is the one thing that lies over the timeline, which
  keeps room under its last track for it (`TimelineView.bottomPad`), so the last track scrolls clear.
- No find bar, no Jump to year and no About. The details open on a selection as they do on the page, unless the host
  asks for `infobox=0`; the tracks, their headings and the lists work the same.
- **Small text must be measured on the final panel.** The filter panel's section labels, counts and summary (12–13 px)
  and its *Show all* action need 4.5:1 on the panel (`surface-container-high`, embedded 9% of `--wge-on` over `--wge-bg`), in light and dark, with the
  bundled colours and with a host's message. `--wge-muted` uses the full `--wge-on` colour. Set labels apart by
  size and weight. Add new mixes to `tests/embed-contrast.test.ts` alongside the existing panel and control checks.

## Forms and dialogs
- Label above the input (`label` grid). Inputs shrink rather than overflow.
- Dialogs (`src/ui/dialog.ts`): title and Close in the header; the main action in a footer that stays visible
  (`.dlg-foot`), primary on the right. Escape closes. Focus goes to the first field (to Cancel in a confirm dialog)
  and back to the opener on close. Never `alert()`, `confirm()` or `prompt()`.

## States
Every list or panel has: an **empty state** (what it is plus the button to start, in the `.empty` box), a
**loading** state, an **error** shown next to the thing that failed (`.error`, `role="alert"` when it needs action),
and **disabled** controls with a title explaining why.

**Feedback:** the snackbar (`src/ui/snackbar.ts`) is for success plus Undo only, shown for 5 s, paused on hover or
focus. Errors stay inline next to the thing that failed: a bad date under its field, a year that cannot be read
under Jump to year, what could not be placed in About (and in the edit dock's overview). The only exception is the
top banner (`role="alert"`, dismissible) for errors with no inline home, such as a
file that is not a timeline.

## Accessibility
- Semantic elements first: `button` for actions, `a` for navigation, `dialog` for dialogs, `role="menu"` menus.
- Everything reachable by keyboard with a visible focus ring (`:focus-visible`, 2 px accent outline), including the
  timeline canvas (arrows move through time and up and down the tracks, `+`/`−` zoom, `Home` fits, `[` and `]` step
  through events, `Esc` clears).
- The canvas cannot be read by a screen reader, so what a reader must be able to press is real elements over it
  (`src/view/overlay.ts`): each track is a `role="group"` named after it, with its collapse button, name, pills and
  "+N events" buttons in Tab order, each named in full ("6 more events in Ilrakhan, 900 – 904 PA"). A control that
  gets the focus by Tab is scrolled into sight. The lists, Search events and the details give every event's full
  name as text.
- The Chronicle is the whole timeline as text: a region named *Chronicle*, eras and years as headings, every event a
  button with `aria-expanded` whose name is its title and small print. While it shows, the timeline behind it is
  `inert` and out of the accessibility tree.
- Text from a timeline or the wiki reaches the page as text only, never as HTML; a data colour is set as a style
  property, never as markup.
- Icon-only buttons have `aria-label` and `title`. Live status text uses `aria-live="polite"`.
- **Motion.** `src/css/base.css` turns off every transition and smooth scroll under `prefers-reduced-motion: reduce`,
  and `src/view/timeline.ts` jumps instead of animating a pan or zoom when the query matches. New motion respects both.
  See design-core.

## Checking a UI change
Screenshots before and after in the PR at 375 px (mobile) and 1440 px (desktop) in the primary theme. When touching
responsive layout or theme tokens add 768 px (tablet), **1024 px** (small laptops, which the other three widths skip)
and both light and dark. Check touch targets, local scrolling, visible focus and reduced
motion. No element wider than the screen at 375 px. Also check:
- the timeline as it opens at 1440 x 900: names and dates readable without a click, nothing over the tracks, a period
  and an event told apart in the same track; then a crowded track with *More rows*, an open "+N events" list and the
  details of an event chosen from it, at each width;
- the Chronicle at each width: a year's heading staying in sight, a row open with its details, the list under *N
  periods under way…*, and the way there and back with an event selected and with none;
- the wheel over the timeline (scrolls the tracks), with Ctrl (zooms) and with Shift (moves through time), and that
  the last track can be reached at every width, in an embed clear of the pill;
- the save chip's saved, saving (slow the save), not-saved and sample states at 375 px, and at 600 px, the edge of the
  compact form;
- the embed with no host message, inside the wiki and with URL overrides, changing mode and accent after load, with the
  filter panel open (text contrast on its final colour);
- event, era, track and category colours stay the same in every theme.

Edit mode changes must pass full CI on the PR. Tests: `tests/theme.test.ts` (roles, URL and host colours),
`tests/wiki-theme.test.ts` (the generated colours and the sync parser), `tests/view-layout.test.ts` and
`tests/view-dense.test.ts` (every event reachable exactly once, nothing overlapping, exact counts) and the `e2e/`
Playwright specs (`read.spec.ts`, `timeline.spec.ts`, `phone.spec.ts`, `edit.spec.ts`, `motion.spec.ts`,
`theme.spec.ts`).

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
  globe editor where both sites have it (Undo, Redo, More…, the save chip, the corner buttons).
- **The embed stays simple.** No settings and no top bar in an embedded timeline: only the small corner buttons
  (Filter…, Log scale, Fit everything, zoom, full screen) and the info box. Its colours come from the URL (`theme`, `accent`,
  `panel`, `text`), the page around it or the bundled defaults, never from a control.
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
- Where things sit here: page and timeline `surface`; top bar `surface-container`; the info box
  `surface-container-low` with an `outline-variant` hairline; boxes inside it and the corner buttons
  `surface-container-high`; menus `surface-container`.
- Themes: light/dark follow the system; `[data-theme=light|dark]` on `<html>` overrides it (Light / Dark in the colour
  theme menu, kept in this browser; System goes back to following the system). The same menu picks the accent colour
  ([colour-theme.md](colour-theme.md)); embedded, none of it applies and the host page's colours win.
- **The timeline canvas is UI**, so it follows the theme: it draws with `--ft-bg`, `--ft-on`, `--ft-muted`, `--ft-line`,
  `--ft-lane`, `--ft-accent` and `--ft-on-accent`, which `tokens.css` maps to the roles. **Event, era, track and
  category colours are data** and are never themed; text on a data colour is near-black or white, whichever reads
  better. The globe frame uses `--app-map-bg` (#14120f) in both themes.
- Type: the 12 px hint is `.small`; the info box title is 16 px. On the canvas: 12 px, 11 px for small labels.
- Contrast: `tests/theme.test.ts` checks every on-colour. Text on the canvas and in the panels uses the roles, so it
  follows the same AA rule as everything else.

## Spacing and shape
- Gaps: 16 px between blocks (the rest as in design-core).
- Radius: 12 px boxes inside the info box (wiki excerpt, globe frame, the hint bar), 8 px text fields, badges and
  menus, 28 px dialogs, buttons are pills. The page itself (top bar, timeline, info box) has no radius.

## Buttons
- **Filled** (plain `<button>`, primary): one per view, the main action (Done while editing; the action of a dialog).
- **Tonal** (`.tonal`, secondary-container): Edit-type actions (Edit).
- **Outlined** (`.ghost`): the default for everything else.
- **Text** (`.text`): low emphasis: More…, Cancel, Dismiss.
- **Danger**: `ghost danger` (error text) in rows and forms; filled `danger` only in the confirm dialog.
- Sizes: 40 px; 32 px in the top bar (except the 40 px colour theme swatch, as on the wiki), the corner buttons and the
  edit form. State layers and the focus ring:
  design-core.
- **Pressed toggles** (Log scale) use `aria-pressed`, `secondary-container` and a tick, never the primary fill.
- **Button rows** sit on one line. When there's no room, the row scrolls sideways inside itself; buttons never wrap
  their text and never push the page wider. (The globe's generated gallery and atlas pages wrap their card actions;
  nothing here does.)
- More…, labels and `…` follow design-core.

## Names (use exactly these)
Timeline, event, era, track, category, calendar, info box, *Filter…*, *Show all*, *Only*, *Log scale*, *Fit everything*, *Export JSON*, *Import…*,
*Reset to sample…*; on the deployed site also *Sign in…*, *Sign out*, *Save*, *People…* and *Discard my changes…*
(which takes the place of *Reset to sample…*).
- An **event** has a start and may have an end; an **era** is a named span in the strip along the top; a **track** is
  one horizontal lane of events. A row of the era strip is a *row* to a person (`band` in the data).
- Code, files and addresses keep the schema's names (`band`, `importance`, `ongoing`). Only what a person reads
  changes: *Still going* for `ongoing`.

## Touch
On `(pointer: coarse)` every control has a 44 px hit area (top bar, corner buttons, form fields, menus).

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
- The era strip is the top of the canvas, the axis its bottom; tracks are lanes between them with their name at the
  top left of the lane.
- Corner buttons sit bottom right, above the axis, in one floating pill: *Filter…*, *Log scale* (a toggle),
  *Fit everything*, *Zoom out*, *Zoom in*, *Full screen*. Icon-only ones have `aria-label` and `title`; those with a key name it in the
  tooltip.
- **Filter…** opens a floating panel above the corner buttons: a tick box per track and per category with how many
  events each would show, **Only** beside each to show it alone (again on the one that stands alone brings the rest
  back), and **Show all**. Clicking the name of a lane does the same as its **Only**. A filter changes what the page
  shows, never the timeline, and is not saved; `?tracks=` and `?categories=` open the page with one. While a filter is
  on, the button has the tonal fill and a dot, and its label says how many events show; *Fit everything* fits what
  shows. The selected event always shows, so an event being edited never drops out of sight.
- The **colour legend** is one line between the axis and the info box: a swatch and the name of every category (then
  track) some event is drawn in, in the document's order. It scrolls sideways inside itself. Clicking an entry does the
  same as its **Only** in the filter; a hidden entry is struck through with a hollow swatch, never colour alone. It is
  not shown when no event takes a category or track colour, nor in an embed.
- The info box is docked under the timeline (beside nothing: the globe frame sits inside it on the right, under the
  text at 720 px and below). It keeps one height whatever it shows (208 px, less on a short page), so the timeline
  never jumps, and scrolls inside itself. The arrow at its top right (*Expand the info box* / *Collapse the info box*,
  `aria-expanded`) makes it taller, upwards, to 70% of the height, and back; the choice is kept in this browser.

## Edit mode
- Top bar: the name, the save chip, Undo, Redo (icon buttons, key in the tooltip, `aria-keyshortcuts`), **+ Event**,
  **More…** (Export JSON, Import…, then Reset to sample…) and **Done**. No colour theme swatch while editing. Under
  600 px the name is visually hidden. On the deployed site **Save** (tonal) sits before More…; it is disabled, with
  a title saying why, when there is nothing to save. Done stays the one filled button.
- A hint bar at the bottom centre of the timeline names what is selected and the next step (light on dark in both
  themes, with its own fixed colours). When there is no room beside the corner buttons it sits above them.
- The edit form replaces the info box and keeps one height (256 px), so the timeline never jumps while clicking
  around. The same arrow makes it taller.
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
- Bottom right is for the corner buttons only, on `--wge-panel`.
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
focus. Errors stay inline next to the thing that failed: a bad date under its field, what could not be placed in the
info box. The only exception is the top banner (`role="alert"`, dismissible) for errors with no inline home, such as a
file that is not a timeline.

## Accessibility
- Semantic elements first: `button` for actions, `a` for navigation, `dialog` for dialogs, `role="menu"` menus.
- Everything reachable by keyboard with a visible focus ring (`:focus-visible`, 2 px accent outline), including the
  timeline canvas (arrows pan, `+`/`−` zoom, `Home` fits, `[` and `]` step through events, `Esc` clears).
- Icon-only buttons have `aria-label` and `title`. Live status text uses `aria-live="polite"`.
- **Motion.** `src/css/base.css` turns off every transition and smooth scroll under `prefers-reduced-motion: reduce`,
  and `src/view/timeline.ts` jumps instead of animating a pan or zoom when the query matches. New motion respects both.
  See design-core.

## Checking a UI change
Screenshots before and after in the PR at 375 px (mobile) and 1440 px (desktop) in the primary theme. When touching
responsive layout or theme tokens add 768 px (tablet), **1024 px** (small laptops, which the other three widths skip)
and both light and dark. Check touch targets, local scrolling, visible focus and reduced
motion. No element wider than the screen at 375 px. Also check:
- the save chip's saved, saving (slow the save), not-saved and sample states at 375 px, and at 600 px, the edge of the
  compact form;
- the embed with no host message, inside the wiki and with URL overrides, changing mode and accent after load, with the
  filter panel open (text contrast on its final colour);
- event, era, track and category colours stay the same in every theme.

Edit mode changes must pass full CI on the PR. Tests: `tests/theme.test.ts` (roles, URL and host colours),
`tests/wiki-theme.test.ts` (the generated colours and the sync parser) and the `e2e/` Playwright specs
(`read.spec.ts`, `edit.spec.ts`).

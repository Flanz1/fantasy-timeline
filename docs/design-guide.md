# Design guide

How the timeline page, its edit mode and the embedded timeline should look and behave. It is the design guide of
editor.garmeley.com (`Flanz1/world-globe-embed`, `docs/design-guide.md`) applied to this project, so the two sites read
as one. New UI follows these rules; the design review checks plans and PRs against them.

## Principles
- **Calm and familiar.** The same feature has the same name, control and place everywhere, and the same as on the
  globe editor where both sites have it (Undo, Redo, More…, the save chip, the corner buttons).
- **The embed stays simple.** No settings and no top bar in an embedded timeline: only the small corner buttons
  (Filter…, Log scale, Fit everything, zoom, full screen) and the info box. Its colours come from the URL (`theme`, `accent`,
  `panel`, `text`) or the page around it, never from a control.
- **Always live.** No static image exports of a timeline: an embed must keep following the data.
- **Works at 375 px.** Nothing scrolls sideways at phone width.

## Colours and type
- Material You (M3) colour roles, built in our own CSS (never @material/web). Every UI colour uses a role token from
  `src/css/tokens.css`: `--md-sys-color-primary`, `on-primary`, `primary-container`, `on-primary-container`,
  `secondary(-container)`, `on-secondary(-container)`, `surface`, `surface-container-lowest|low|(none)|high|highest`,
  `on-surface`, `on-surface-variant`, `outline`, `outline-variant`, `inverse-surface`, `inverse-on-surface`,
  `inverse-primary`, `error(-container)`, `on-error(-container)`, plus project roles `--app-warn(-container)`,
  `--app-on-warn(-container)`, `--app-ok`. The values are the globe editor's default scheme, the wiki's Rosé Pine palette
  (publish.css; light: Dawn, dark: main) mapped onto these roles. Never hard-code a UI colour or add a `var()` fallback.
- Where things sit: page and timeline `surface`; top bar `surface-container`; the info box `surface-container-low`
  with an `outline-variant` hairline; boxes inside it `surface-container-high`; dialogs and floating panels (the corner
  buttons) `surface-container-high`; menus `surface-container`. Selected/pressed = `secondary-container` + a tick or
  outline.
- Themes: light/dark follow the system; `[data-theme=light|dark]` on `<html>` overrides it. The colour theme menu in the
  top bar (the round accent swatch, the wiki's menu: `src/ui/theme-menu.ts`) chooses the accent (the wiki's presets or
  Custom…, its scheme worked out by `src/ui/hct.ts` and set inline on `<html>`) and Light / Dark / System, kept in this
  browser. Rosé Pine, the default, is `tokens.css` itself. Embedded, none of it applies: the host page's colours win.
- **The timeline canvas is UI**, so it follows the theme: it draws with `--ft-bg`, `--ft-on`, `--ft-muted`, `--ft-line`,
  `--ft-lane`, `--ft-accent` and `--ft-on-accent`, which `tokens.css` maps to the roles. **Event, era, track and
  category colours are data** and are never themed; text on a data colour is near-black or white, whichever reads
  better. The globe frame uses `--app-map-bg` (#14120f) in both themes.
- Native controls follow the accent (`accent-color`).
- System UI font. Text 15 px; buttons and labels 13–14 px weight 500; tiny hints 12 px (`.small`). The info box title
  16 px, dialog titles 20 px, weight 600. On the canvas: 12 px, 11 px for small labels.
- Contrast WCAG AA (`tests/theme.test.ts` checks every on-colour). Never show state by colour alone.

## Spacing and shape
- Gaps: 4 px inside a control group, 6–8 px between buttons, 10–12 px between rows, 16 px between blocks.
- Radius: 12 px boxes inside the info box (wiki excerpt, globe frame, the hint bar), 8 px text fields, badges and
  menus, 28 px dialogs, buttons are pills. The page itself (top bar, timeline, info box) has no radius.

## Buttons
- **Filled** (plain `<button>`, primary): one per view, the main action (Done while editing; the action of a dialog).
- **Tonal** (`.tonal`, secondary-container): Edit-type actions (Edit).
- **Outlined** (`.ghost`): the default for everything else.
- **Text** (`.text`): low emphasis: More…, Cancel, Dismiss.
- **Danger**: `ghost danger` (error text) in rows and forms; filled `danger` only in the confirm dialog.
- Sizes: 40 px; 32 px in the top bar (except the 40 px colour theme swatch, as on the wiki), the corner buttons and the edit form. State layers: hover 8%, focus and pressed
  10% of the content colour, plus the 2 px focus ring.
- **Pressed toggles** (Log scale) use `aria-pressed`, `secondary-container` and a tick, never the primary fill.
- **Button rows** sit on one line. When there's no room, the row scrolls sideways inside itself; buttons never wrap
  their text and never push the page wider.
- Rows with many actions keep the 2–3 common ones visible and put the rest in **More…** (a menu button, keyboard
  operable, the destructive item last and separated).
- Labels: verb first, sentence case. A trailing `…` means it opens a dialog or menu. `+ X` adds a thing.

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
- The save chip always shows the save state: the untouched sample (words only), saved (tick), not saved (“!” on the
  error container, says why); on the deployed site also unsaved changes (“!” on the warn container) and saving
  (words only). Never colour alone. Under 600 px it shows only its icon; its words stay for screen readers and as its
  tooltip. A reader who can't edit sees no chip.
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
- `?theme=auto` (default) follows `prefers-color-scheme` until the page sends a `wge-theme` message; `?theme=`,
  `?accent=`, `?panel=` and `?text=` in the URL win over the page. `src/ui/embed-theme.ts` checks every value.
- Bottom right is for the corner buttons only, on `--wge-panel`.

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

## Checking a UI change
Screenshots at 375, 768 and 1440 px in light and dark, before and after, in the PR. No element wider than the screen
at 375 px. Edit mode changes run the full CI.

# Colour theme (accent colour and light/dark)

The timeline uses the same colour theme engine as the globe editor (editor.garmeley.com) and the wiki: one **accent
colour** (a seed) makes the whole Material You scheme, and **Light / Dark / System** picks the mode. A reader picks
both from one round swatch in the top bar, the wiki's colour theme menu (Garmeley `.quartz-plugins/wiki-theme`): there
is no separate sun/moon button.

## What the reader sees

- **The swatch** (`#theme-swatch`, index.html) is a 40 px round button showing the current primary colour (the wiki's
  size; the rest of the top bar is 32 px). It opens a menu: an **Accent colour** heading over the nine presets of the
  editor, in its order (Rosé Pine, Gold, Sea, Moss, Ember, Rose, Violet, Slate, Sand), and **Custom…** with a colour
  well, all one group named "Accent colour"; then a **Mode** heading over Light / Dark / System, one pill split in three.
  Each preset's dot is its primary in the mode on screen, so what you pick is what you get. A checked item has the
  `secondary-container` fill and a tick, never colour alone.
- **Custom…** opens the system colour picker (click the row or the well, or Enter or Space on the row). The page
  follows the picker live while it is dragged, once a frame.
- **Light / Dark / System:** Light and Dark are kept in this browser; System removes the kept mode and follows the
  system again.
- **The menu stays open** after a choice, so colours can be tried in turn; Escape, a click outside or Tab closes it.
- **Keyboard:** the swatch is a button (Enter or Space opens the menu, the focus lands on the checked item); arrow keys,
  Home and End move between items (after a click on the colour well too: when the picker closes the focus is back on
  Custom…); Escape closes the menu and the focus goes back to the swatch; Tab closes it and moves on to the next
  control; a click outside closes it. Items are
  `menuitemradio` with `aria-checked`; the swatch is named "Colour theme: <name>".
- **Forced colours** (Windows high contrast): the swatch and the dots keep a ring and the ticks a system colour.
- **Touch:** with a coarse pointer the swatch and every menu item are 44 px targets. The menu is at most 248 px wide,
  kept on screen at phone width, and scrolls when it is taller than the window.
- **Not while editing** (no swatch in the top bar then) and **never embedded**: inside another page the
  top bar is hidden and the page around the frame sets the colours (`wge-theme`, [embed contract](architecture/02-embed-contract.md)).

## How it works

| Piece | File |
|---|---|
| Colour maths and the scheme (`schemeFromSeed`, `DEFAULT_SCHEME`): a hand-kept copy of the globe's | [`src/shared/hct.ts`](../src/shared/hct.ts) |
| Presets, the roles a seed sets (`accentVars`), what is kept and how it is checked, what a globe is told | [`src/shared/accent.ts`](../src/shared/accent.ts) |
| The menu, painting, keeping the choice | [`src/page/accent.ts`](../src/page/accent.ts) |
| The mode (the menu's Light / Dark / System), system following, the info-box globes | [`src/page/theme.ts`](../src/page/theme.ts) |
| Painting before the first frame | the inline script in [`index.html`](../index.html) |
| The menu's look | [`src/css/theme-menu.css`](../src/css/theme-menu.css) |

- **The default seed is Rosé Pine** (`#d06c67`), whose scheme is hand-mapped from the wiki's palette and already declared
  in [`src/css/tokens.css`](../src/css/tokens.css) (`tests/accent.test.ts` checks the two agree). Choosing it removes
  every inline role, so the stylesheet's own colours show.
- **Any other seed** sets every colour role (`--md-sys-color-*`, `--app-*`) inline on `<html>` for the mode on screen,
  plus `--md-sys-color-inverse-primary` (the snackbar's Undo; the primary of the other mode, as M3 makes it). Inline
  values win over tokens.css in both modes; on a mode change (the menu or the system) the page sets the other
  mode's values.
- **The canvas follows** through its `--ft-*` tokens, which are roles (`view.refreshTheme()` runs after each change).
  Event, era, track and category colours are data and never change with the theme.

## What is kept in this browser

| Key (localStorage) | Value | Written by |
|---|---|---|
| `fantasy-timeline:theme` | `"light"` or `"dark"`; absent to follow the system | the menu's Light / Dark / System (System removes it; the key is unchanged from the sun/moon button it replaced) |
| `fantasy-timeline:accent` | `{ seed, light: {role: colour}, dark: {…} }`; absent for the default | the menu |

Nothing is sent to the timeline API or saved with an account: the choice belongs to this browser. Without storage
(a private window, blocked site data) the choice lasts for the visit.

**First paint.** The inline script in index.html runs before the stylesheets: it sets the mode, then, for
the mode it will show, every role of the kept accent, but only when both palettes look whole: each has the same number
of properties, every one named `--md-sys-color-…` or `--app-…` with a `#rrggbb` value, primary and on-primary among
them. Anything else (malformed JSON, a missing role, another name or value) paints nothing and the default colours
stand. The page then reads back **only the seed**, recalculates the roles and repaints, and when the kept text is not
exactly what that seed makes (`accentCacheStale`: an incomplete or edited palette, roles from an older `hct.ts`) it
writes the fresh palettes back, so a stale cache repairs itself by the next visit.

**Overrides keep their order.** `?theme=light|dark` pins the mode for the visit, over the kept one, as before; the
accent still applies. Embedded (`?embed=1`, or inside a frame), neither key is read.

## Globes in the info box

When a globe sits in the info box, the timeline answers its `wge-theme-request` and tells it every change (mode,
accent, the system's scheme), posted to the frame's own origin only (`src/shared/theme-forward.ts`):

- **Default accent:** `{ type: "wge-theme", theme }` alone, as before, so the globe keeps its own (the wiki's) colours.
- **Any other accent:** also `panel` (the info box's `surface-container-low`), `text` (`on-surface`) and `accent`
  (`primary`) of the mode on screen, the same roles the wiki sends.

Each message is the whole theme, so going back to the default puts the globe's own colours back. The globe's own URL
still wins: colours pinned there (`?accent=`, `?panel=`, `?text=`, from the timeline's `integrations.globe.params`)
are kept, and with `?theme=` pinned it takes only the accent (the globe's rules).

**Embedded,** the timeline keeps forwarding what the page around it sent (or its URL pinned), unchanged: the host's
message wins, and no choice of this browser's applies.

## Tests

- `tests/accent.test.ts`: the presets; every preset's scheme reaches WCAG AA in both modes; the default is what
  tokens.css declares; what is kept and read back; what a globe is told; the inline script run against a fake page
  (paints the kept accent for the right mode, only whole palettes, nothing in an embed); which kept texts are stale.
- `e2e/theme.spec.ts`: the menu's parts and the one swatch (no sun/moon button); the menu by keyboard; Light / Dark /
  System and the system setting; Custom… live, and the arrow keys after the picker; painting with the page's scripts
  blocked; a bad or stale kept value repaired; `?theme=`; embedded; edit mode; a globe in the info box hearing the
  accent; phone width with touch (44 px targets, the menu on screen).

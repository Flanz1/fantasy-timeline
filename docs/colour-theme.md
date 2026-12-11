# Colour theme (accent colour and light/dark)

The timeline uses the same colour theme engine as the globe editor (editor.garmeley.com) and the wiki: one **accent
colour** (a seed) makes the whole Material You scheme, and **Light / Dark / System** picks the mode. A reader picks
both from the round swatch in the top bar, beside the sun/moon button.

## What the reader sees

- **The swatch** (`#theme-swatch`, index.html) shows the current primary colour. It opens a menu: the nine presets of the
  editor, in its order (Rosé Pine, Gold, Sea, Moss, Ember, Rose, Violet, Slate, Sand), **Custom…** with a colour well,
  and a Light / Dark / System row. Each preset's dot is its primary in the mode on screen, so what you pick is what you get.
- **Custom…** opens the system colour picker (click the row or the well, or Enter or Space on the row). The page
  follows the picker live while it is dragged, once a frame.
- **The sun/moon button** works as before: one click flips light and dark, and choosing what the system already shows
  means "follow the system" again. The menu's mode row shows what it chose; the button shows what the menu chose.
- **The menu stays open** after a choice, so colours can be tried in turn; Escape, a click outside or Tab closes it.
- **Keyboard:** the swatch is a button (Enter or Space opens the menu, the focus lands on the checked item); arrow keys,
  Home and End move between items; Escape closes the menu and the focus goes back to the swatch. Items are
  `menuitemradio` with `aria-checked`; the swatch is named "Colour theme: <name>".
- **Touch:** with a coarse pointer the swatch and every menu item are 44 px targets. The menu is at most 248 px wide,
  kept on screen at phone width, and scrolls when it is taller than the window.
- **Not while editing** (the swatch hides with the sun/moon button) and **never embedded**: inside another page the
  top bar is hidden and the page around the frame sets the colours (`wge-theme`, [embed contract](architecture/02-embed-contract.md)).

## How it works

| Piece | File |
|---|---|
| Colour maths and the scheme (`schemeFromSeed`, `DEFAULT_SCHEME`): a hand-kept copy of the globe's | [`src/shared/hct.ts`](../src/shared/hct.ts) |
| Presets, the roles a seed sets (`accentVars`), what is kept and how it is checked, what a globe is told | [`src/shared/accent.ts`](../src/shared/accent.ts) |
| The menu, painting, keeping the choice | [`src/page/accent.ts`](../src/page/accent.ts) |
| The mode (sun/moon and the menu's row), system following, the info-box globes | [`src/page/theme.ts`](../src/page/theme.ts) |
| Painting before the first frame | the inline script in [`index.html`](../index.html) |
| The menu's look | [`src/css/theme-menu.css`](../src/css/theme-menu.css) |

- **The default seed is Rosé Pine** (`#d06c67`), whose scheme is hand-mapped from the wiki's palette and already declared
  in [`src/css/tokens.css`](../src/css/tokens.css) (`tests/accent.test.ts` checks the two agree). Choosing it removes
  every inline role, so the stylesheet's own colours show.
- **Any other seed** sets every colour role (`--md-sys-color-*`, `--app-*`) inline on `<html>` for the mode on screen,
  plus `--md-sys-color-inverse-primary` (the snackbar's Undo; the primary of the other mode, as M3 makes it). Inline
  values win over tokens.css in both modes; on a mode change (sun/moon, the menu, the system) the page sets the other
  mode's values.
- **The canvas follows** through its `--ft-*` tokens, which are roles (`view.refreshTheme()` runs after each change).
  Event, era, track and category colours are data and never change with the theme.

## What is kept in this browser

| Key (localStorage) | Value | Written by |
|---|---|---|
| `fantasy-timeline:theme` | `"light"` or `"dark"`; absent to follow the system | the sun/moon button and the menu's mode row (unchanged) |
| `fantasy-timeline:accent` | `{ seed, light: {role: colour}, dark: {…} }`; absent for the default | the menu |

Nothing is sent to the timeline API or saved with an account: the choice belongs to this browser. Without storage
(a private window, blocked site data) the choice lasts for the visit.

**No flash, nothing unsafe.** The inline script in index.html runs before the stylesheets: it sets the mode, then, for
the mode it will show, every role of the kept accent. It sets only properties named `--md-sys-color-…` or `--app-…`
with `#rrggbb` values and ignores anything else (bad JSON, other names, other values), so a tampered or stale value
never reaches a style and the default colours stand. The page's script then reads back **only the seed** (a `#rrggbb`
that isn't the default), works every role out again and repaints, so an old cache is corrected on the first load.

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
  (paints the kept accent for the right mode, ignores bad caches, nothing in an embed).
- `e2e/theme.spec.ts`: the menu by keyboard; Light / Dark / System with the sun/moon button and the system setting;
  Custom… live; painting with the page's scripts blocked; a bad kept value; `?theme=`; embedded; edit mode; a globe
  in the info box hearing the accent; phone width with touch (44 px targets, the menu on screen).

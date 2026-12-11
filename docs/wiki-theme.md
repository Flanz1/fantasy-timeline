# Matching the wiki's theme

The wiki at `wiki.garmeley.com` is a [Quartz](https://quartz.jzhao.xyz/) site. Its source, and its theme in
`quartz/styles/custom.scss`, are in the public repository [LoopSimon/Garmeley](https://github.com/LoopSimon/Garmeley).
That repository is not ours: we only read it, and nothing here opens pull requests or issues there.

The embedded timeline (`?embed`, or inside an iframe) takes its UI colours from four base tokens, the same ones as the
globe embed: `--wge-bg` (panel), `--wge-on` (text), `--wge-accent` and `--wge-on-accent`. `src/css/tokens.css` mixes
every other colour from them. Event, era, track and category colours are data and never change. The tokens come from,
strongest first:

1. **The embed URL.** `theme=dark` or `theme=light` pins the mode; `accent`, `panel` and `text` (hex, `#` written as
   `%23`) pin single colours. A colour pinned in the URL always wins, so a timeline with `accent=` ignores the accent
   a reader picked on the wiki.
2. **The page around the embed**, by a `wge-theme` message (README, "Embedding the timeline"). **The wiki sends it**,
   and so may any other host page. With `theme=` pinned the embed takes only `accent` from it.
3. **The bundled defaults**: the reader's light/dark setting (`prefers-color-scheme`) with **the wiki's own colours**,
   generated from its stylesheet (next section). This is what an embed shows on a host that sends nothing, and on the
   wiki until its message arrives (first paint, or a frame that never asked).

The same order applies to the globe embed ([design-core.md](https://github.com/Flanz1/world-globe-embed/blob/main/docs/design-core.md#embeds-and-theme)).

## What the wiki sends

The wiki's `wiki-theme` plugin (`.quartz-plugins/wiki-theme/src/client.ts` in LoopSimon/Garmeley) posts
`{ type: "wge-theme", theme, panel, text, accent }` to the timeline and globe iframes on its pages:

| Field | Value |
| --- | --- |
| `theme` | the mode showing, `light` or `dark`, so Quartz's own toggle (and *Mode* in its colour theme menu) is followed |
| `panel` | the page's `surface-container-low` (its card colour) |
| `text` | `on-surface` |
| `accent` | `primary`, so the accent a reader picks in the wiki's colour theme menu reaches the embed |

The values are the page's resolved `--md-sys-color-*` properties at that moment. It posts when an embed asks
(`wge-theme-request`, which the timeline sends as it loads), on Quartz's `themechange`, when the reader picks an accent
and after every in-page navigation. A message goes only to an embed that has asked, addressed to the origin it asked
from (never `"*"`). The timeline passes what it gets on to the globe frames in its info box, addressed to each frame's
own origin ([diagram 2](architecture/02-embed-contract.md)).

## The wiki's colours, kept in step

The defaults in step 3 come from the wiki's stylesheet rather than being written by hand, so they follow the wiki
through a redesign. This is the globe's sync (world-globe-embed#373, its
[`docs/wiki-theme.md`](https://github.com/Flanz1/world-globe-embed/blob/main/docs/wiki-theme.md)), ported with a
different output:

- [`scripts/sync-wiki-theme.mjs`](../scripts/sync-wiki-theme.mjs) fetches `quartz/styles/custom.scss` from the wiki's
  default branch (at the last commit that changed it) and writes
  [`src/css/wiki-theme.gen.css`](../src/css/wiki-theme.gen.css), which records that commit. `tokens.css` imports it
  first thing, so the colours are there before any script runs. The build never fetches anything; the generated file
  is committed. (The globe writes a TypeScript module instead, `src/shared/wiki-theme.gen.ts`, because its tokens are
  set from code.)
- It reads **roles**, not palette names, as the stylesheet declares them today. The Material roles
  (`--md-sys-color-*`) are written once, as the `light` and `dark` Sass mixins, and included for the page root:
  `html:root` and `html:root[saved-theme="light"]` (light), `html:root[saved-theme="dark"]` (dark), and under
  `prefers-color-scheme: dark` while no theme is saved. The role aliases then point at them
  (`--background-primary: #{role(surface)}`, where `role(x)` is Sass for `var(--md-sys-color-x)`). The sync expands the
  mixins for the modes that include them, resolves `#{role(…)}` and follows `var()` chains in that mode and then in the
  rules for both modes ([`scripts/lib/wiki-theme.mjs`](../scripts/lib/wiki-theme.mjs); the stylesheet it writes is in
  [`scripts/lib/wiki-theme-css.mjs`](../scripts/lib/wiki-theme-css.mjs)):

  | Embed token | Wiki variable (fallbacks) | Role it resolves to today |
  | --- | --- | --- |
  | panel (`--wge-bg`) | `--background-primary` (Quartz's `--light`) | `surface` |
  | text (`--wge-on`) | `--text-normal` (`--dark`, `--darkgray`) | `on-surface` |
  | accent (`--wge-accent`) | `--interactive-accent` (`--secondary`) | `primary` |
  | on-accent (`--wge-on-accent`) | the darkest background, dark mode's `--background-secondary`, while it reaches 4.5:1 on the accent; otherwise the mode's panel or text, whichever contrasts more | derived, not a role |

  Colours may be hex, `rgb()` or `hsl()`.
- **The fallback panel is the page `surface`; the live panel is `surface-container-low`.** The generated panel is
  `--background-primary`, the colour of the wiki's page, while the message above sends the card colour. A host-less
  embed therefore sits one tone from a live one on the same page, and the embed's text contrast (filter labels and
  counts, the info box) has to hold on both. To make them match, the sync would read the card colour for the panel
  (`--background-secondary`, also `surface-container-low`) instead; whichever way it goes, change this paragraph with it
  and the globe's.
- The **wiki-theme workflow** ([`.github/workflows/wiki-theme.yml`](../.github/workflows/wiki-theme.yml)) runs it
  daily. When the colours change it opens, or updates, one pull request, "Sync embed theme from the wiki (Garmeley
  &lt;commit&gt;)", on the branch `bot/wiki-theme`, with the colour changes in its body, and starts the checks on it
  (`ci.yml`, which includes the browser check). Marko merges it when the checks are green and the embedded timeline
  looks right; nothing merges it automatically. While it is open, a later change adds a commit to it; when the wiki's
  colours match `master` again, the run closes it. The pull request step needs the repository setting **Settings →
  Actions → General → "Allow GitHub Actions to create and approve pull requests"**.
- When the stylesheet can't be fetched or a role can't be read (a redesign, or a form of Sass the reader doesn't know
  yet), the generated file stays as it is and the workflow opens, or comments on, a "Wiki theme sync failed" issue
  saying what is missing. The next run that reads the colours closes it (the same step as the Deploy failure issue,
  `tests/failure-issue.test.ts`). Until then the defaults are those of the last commit that was read, so a failed run is
  how the defaults go out of date. Compare the commit recorded in `wiki-theme.gen.css` with the wiki's latest commit on
  `custom.scss`, or run `--check`, to see whether they are current.

To run it by hand: `node scripts/sync-wiki-theme.mjs` (it needs no dependencies), or `--scss <file>` with a local copy
of the stylesheet, and `--check` to compare without writing.

The parser, the generator and the workflow are hand-kept copies of the globe's, each with a header naming the globe
commit it was last compared at; `scripts/hand-kept-copies.json` lists them for the drift check (`check-copies.mjs`
reads a workflow's `#` comments too, since globe #375). The page's own Material You roles (the top of `tokens.css`, outside the embed)
are a hand-mapped Rosé Pine palette, not generated, like the globe editor's `DEFAULT_SCHEME`
([design-core.md](https://github.com/Flanz1/world-globe-embed/blob/main/docs/design-core.md#colour)).

**Hosts that send nothing.** A page that frames the timeline and sends no message gets the reader's system light/dark
setting and the bundled colours. If that page lets readers override its own mode (as Quartz's toggle does), the embed
can't see the override and shows the other mode; the host closes the gap by sending `wge-theme` when its mode changes.
The wiki already does.

Until the wiki moved to Quartz it was an Obsidian Publish site whose `publish.js` sent `wge-theme` to every globe and
timeline frame. Quartz ignores `publish.js`, so that snippet is no longer deployed; the wiki's own plugin sends the
message now.

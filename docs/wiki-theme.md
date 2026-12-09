# Matching the wiki's theme

The wiki at `wiki.garmeley.com` is a [Quartz](https://quartz.jzhao.xyz/) site. Its source, and its theme in
`quartz/styles/custom.scss`, are in the public repository [LoopSimon/Garmeley](https://github.com/LoopSimon/Garmeley).
That repository is not ours: we only read it, and nothing here opens pull requests or issues there.

The embedded timeline (`?embed`, or inside an iframe) takes its UI colours from four base tokens, the same ones as the
globe embed: `--wge-bg` (panel), `--wge-on` (text), `--wge-accent` and `--wge-on-accent`. `src/css/tokens.css` mixes
every other colour from them. Event, era, track and category colours are data and never change. The tokens come from,
strongest first:

1. **The embed URL.** `theme=dark` or `theme=light` pins the mode; `accent`, `panel` and `text` (hex, `#` written as
   `%23`) pin single colours.
2. **The page around the embed**, if it sends a `wge-theme` message (README, "Embedding the timeline"). The wiki
   doesn't; any other host page may.
3. **The reader's light/dark setting** (`prefers-color-scheme`), with **the wiki's own colours**. This is what an
   embed on the wiki uses.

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
- It reads **roles**, not palette names, for light (`:root`, `[saved-theme="light"]`) and dark
  (`[saved-theme="dark"]`), following `var()` chains in that mode and then in the rules for both modes
  ([`scripts/lib/wiki-theme.mjs`](../scripts/lib/wiki-theme.mjs); the stylesheet it writes is in
  [`scripts/lib/wiki-theme-css.mjs`](../scripts/lib/wiki-theme-css.mjs)):

  | Embed token | Wiki variable (fallbacks) |
  | --- | --- |
  | panel (`--wge-bg`) | `--background-primary` (Quartz's `--light`) |
  | text (`--wge-on`) | `--text-normal` (`--dark`, `--darkgray`) |
  | accent (`--wge-accent`) | `--interactive-accent` (`--secondary`) |
  | on-accent (`--wge-on-accent`) | the darkest background, dark mode's `--background-secondary`, while it reaches 4.5:1 on the accent; otherwise the mode's panel or text, whichever contrasts more |

  Colours may be hex, `rgb()` or `hsl()`.
- The **wiki-theme workflow** ([`.github/workflows/wiki-theme.yml`](../.github/workflows/wiki-theme.yml)) runs it
  daily. When the colours change it opens, or updates, one pull request, "Sync embed theme from the wiki (Garmeley
  &lt;commit&gt;)", on the branch `bot/wiki-theme`, with the colour changes in its body, and starts the checks on it
  (`ci.yml`, which includes the browser check). Marko merges it when the checks are green and the embedded timeline
  looks right; nothing merges it automatically. While it is open, a later change adds a commit to it; when the wiki's
  colours match `master` again, the run closes it. The pull request step needs the repository setting **Settings →
  Actions → General → "Allow GitHub Actions to create and approve pull requests"**.
- When the stylesheet can't be fetched or a role can't be read (likely while the wiki is being redesigned), the
  generated file stays as it is and the workflow opens, or comments on, a "Wiki theme sync failed" issue saying what
  is missing. The next run that reads the colours closes it (the same step as the Deploy failure issue,
  `tests/failure-issue.test.ts`).

To run it by hand: `node scripts/sync-wiki-theme.mjs` (it needs no dependencies), or `--scss <file>` with a local copy
of the stylesheet, and `--check` to compare without writing.

The parser, the generator and the workflow are hand-kept copies of the globe's, each with a header naming the globe
commit it was last compared at; `scripts/hand-kept-copies.json` lists them for the drift check (`check-copies.mjs`
reads a workflow's `#` comments too, since globe #375). The page's own Material You roles (the top of `tokens.css`, outside the embed)
are a hand-mapped Rosé Pine palette, not generated, like the globe editor's `DEFAULT_SCHEME`.

**The one gap.** An embed follows the reader's system light/dark setting. Quartz's own toggle can override that for
the wiki page, and the embed can't see the toggle, so a reader who switches the wiki against their system setting
sees the embedded timeline in the other mode. Closing it needs a script on the wiki that sends a `wge-theme` message
when the toggle changes; that is the wiki's side, which we leave alone.

Until the wiki moved to Quartz it was an Obsidian Publish site whose `publish.js` sent `wge-theme` to every globe and
timeline frame. Quartz ignores `publish.js`, so that snippet is no longer deployed.

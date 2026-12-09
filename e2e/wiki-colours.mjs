// The embed's default colours as committed in src/css/wiki-theme.gen.css, for read.spec.ts. Node-side (node:fs), so
// in a .mjs with its own types: this repository has no @types/node. Read from the file, not written out, so the bot's
// pull request that changes the wiki's colours (wiki-theme.yml) still passes.
import { readFileSync } from "node:fs";
import { parseCss } from "../scripts/lib/wiki-theme-css.mjs";

const theme = parseCss(readFileSync(new URL("../src/css/wiki-theme.gen.css", import.meta.url), "utf8"));
if (!theme) throw new Error("src/css/wiki-theme.gen.css: not the generated stylesheet");

/** Each mode's four base tokens, in the order --wge-bg, --wge-on, --wge-accent, --wge-on-accent. */
export const wikiColours = {
  dark: [theme.dark.panel, theme.dark.text, theme.dark.accent, theme.dark.onAccent],
  light: [theme.light.panel, theme.light.text, theme.light.accent, theme.light.onAccent],
};

// Pure parts of passing the timeline's theme on to the globe embedded in the info box (no DOM).
// Same `wge-theme` shape the timeline itself receives (see embed-theme.ts parseThemeMessage).

import { parseColour, parseTheme, type ThemeColours } from "./embed-theme";

export interface ThemeMessage {
  type: "wge-theme";
  theme?: "dark" | "light";
  panel?: string;
  text?: string;
  accent?: string;
}

/** The message for the given mode and base-token values (`--wge-bg`, `--wge-on`, `--wge-accent`); unusable values are left out. */
export function themeMessage(theme: string | undefined, vars: { bg?: string; on?: string; accent?: string }): ThemeMessage {
  const t = parseTheme(theme);
  const m: ThemeMessage = { type: "wge-theme" };
  if (t === "dark" || t === "light") m.theme = t;
  const panel = parseColour(vars.bg);
  const text = parseColour(vars.on);
  const accent = parseColour(vars.accent);
  if (panel) m.panel = panel;
  if (text) m.text = text;
  if (accent) m.accent = accent;
  return m;
}

/** The origin to post to for a frame's `src`: its own, or null when it is not an http(s) address. Never "*". */
export function frameOrigin(src: string, base?: string): string | null {
  try {
    const u = new URL(src, base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * The colours to use from a host page's `wge-theme` message. With the mode pinned by the URL, the page's panel and text
 * colours (made for its own mode) would clash, so only its accent is taken; the URL's own colours win either way.
 */
export function hostColours(page: ThemeColours, urlColours: ThemeColours, pinned: boolean): ThemeColours {
  return { ...(pinned ? { accent: page.accent } : page), ...urlColours };
}

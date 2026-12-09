// Copy of world-globe-embed src/shared/embed-theme.ts (https://github.com/Flanz1/world-globe-embed/blob/main/src/shared/embed-theme.ts), kept by hand;
// last compared at 79487c7. Known differences: the globe's copy adds the DARK / LIGHT defaults (built from its
// generated wiki-theme.gen.ts, which it imports) and THEME_CSS, which this copy lacks (here src/css/tokens.css imports
// the generated wiki-theme.gen.css for those values); and the doc comment's wording (what the colours are for,
// main.ts / boot.ts as the file that applies them, the globe's notes on the wiki theme and on mixed tokens).
// Changes go in paired PRs, one in each repo; every copy and its differences are listed in
// docs/architecture/02-embed-contract.md.
/**
 * The colours of the embedded timeline, handled the way the globe embed (editor.garmeley.com) handles its own, so a
 * page that themes one themes the other. Event, era, track and category colours are data and never change.
 *
 * Every UI colour comes from four base tokens on <html>: --wge-bg (panel colour), --wge-on (text and icons),
 * --wge-accent and --wge-on-accent. src/css/tokens.css mixes the rest from them.
 *
 * Where the theme comes from, strongest first:
 *   1. ?theme=dark|light pins the mode; ?accent=, ?panel=, ?text= pin those colours (hex, `#` written as %23).
 *   2. A `{ type: "wge-theme", ... }` message from the page around the iframe.
 *   3. Otherwise the reader's light/dark setting (prefers-color-scheme), with the wiki's own colours: the defaults in
 *      src/css/wiki-theme.gen.css, generated from the wiki's stylesheet by scripts/sync-wiki-theme.mjs.
 *
 * No DOM here: main.ts applies what these functions return.
 */

export type EmbedTheme = "auto" | "dark" | "light";

/** Base tokens a page or the URL may set. */
export interface ThemeColours {
  /** Panel colour (#rrggbb). */
  panel?: string;
  /** Text and icon colour. */
  text?: string;
  accent?: string;
}

/** "dark", "light" or "auto" ("page" and "system" are accepted for "auto"); undefined for anything else. */
export function parseTheme(v: string | null | undefined): EmbedTheme | undefined {
  const s = v?.trim().toLowerCase();
  if (s === "dark" || s === "light") return s;
  if (s === "auto" || s === "page" || s === "system") return "auto";
  return undefined;
}

const byte = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");

/**
 * A colour from a URL or a message as #rrggbb, or undefined. Accepts #rgb, #rrggbb (alpha is dropped) and the
 * rgb()/rgba() strings getComputedStyle returns. Anything else (names, var(), url()) is rejected, so the value is
 * always safe to put in a style.
 */
export function parseColour(v: unknown): string | undefined {
  if (typeof v !== "string" || v.length > 64) return undefined;
  const s = v.trim().toLowerCase();
  const hex = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hex) {
    const h = hex[1];
    return h.length <= 4 ? `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : `#${h.slice(0, 6)}`;
  }
  const num = String.raw`(\d+(?:\.\d*)?|\.\d+)`;
  const rgb = new RegExp(String.raw`^rgba?\(\s*${num}[\s,]+${num}[\s,]+${num}\s*(?:[,/]\s*${num}%?\s*)?\)$`).exec(s);
  if (rgb) return `#${byte(+rgb[1])}${byte(+rgb[2])}${byte(+rgb[3])}`;
  return undefined;
}

/** Relative luminance (WCAG) of a #rrggbb colour. */
export function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/** WCAG contrast ratio of two #rrggbb colours. */
export const contrastRatio = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

/** Near-black or white, whichever reads better on `bg`. */
export const onColour = (bg: string): string => (contrastRatio(bg, "#1b1812") >= contrastRatio(bg, "#ffffff") ? "#1b1812" : "#ffffff");

/** Inline custom properties for the given colours (only the ones that are set). */
export function themeVars(c: ThemeColours): Record<string, string> {
  const out: Record<string, string> = {};
  if (c.panel) out["--wge-bg"] = c.panel;
  if (c.text) out["--wge-on"] = c.text;
  if (c.accent) {
    out["--wge-accent"] = c.accent;
    out["--wge-on-accent"] = onColour(c.accent);
  }
  return out;
}

/** Reads ?theme=, ?accent=, ?panel=, ?text=. */
export function themeParams(search: string): { theme?: EmbedTheme; colours: ThemeColours } {
  const q = new URLSearchParams(search);
  const colours: ThemeColours = {};
  for (const k of ["panel", "text", "accent"] as const) {
    const v = parseColour(q.get(k));
    if (v) colours[k] = v;
  }
  return { theme: parseTheme(q.get("theme")), colours };
}

/** A `wge-theme` message from the page around the embed, checked field by field (it comes from any origin). */
export function parseThemeMessage(d: unknown): { theme?: "dark" | "light"; colours: ThemeColours } | null {
  if (!d || typeof d !== "object" || (d as { type?: unknown }).type !== "wge-theme") return null;
  const m = d as Record<string, unknown>;
  const t = parseTheme(typeof m.theme === "string" ? m.theme : undefined);
  const colours: ThemeColours = {};
  for (const k of ["panel", "text", "accent"] as const) {
    const v = parseColour(m[k]);
    if (v) colours[k] = v;
  }
  return { ...(t === "dark" || t === "light" ? { theme: t } : {}), colours };
}

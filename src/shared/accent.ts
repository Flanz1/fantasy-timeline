// The page's accent colour: the same theme engine as the globe editor (world-globe-embed src/shared/theme-prefs.ts and
// src/admin/theme.ts) and the wiki's colour menu. One seed colour makes the whole Material You scheme
// (src/shared/hct.ts schemeFromSeed); the default seed is the Rosé Pine scheme src/css/tokens.css already declares.
// No DOM here: src/page/accent.ts applies what these functions return, and index.html's inline script paints the cached
// values before the first frame. Event, era, track and category colours are data and never change with the theme.

import type { ThemeColours } from "./embed-theme";
import { DEFAULT_SEED, ROLES, schemeFromSeed } from "./hct";

export { DEFAULT_SEED };

/** The globe editor's presets (theme-prefs.ts PRESETS), in its order, which the wiki's menu also uses. */
export const PRESETS: readonly { name: string; seed: string }[] = [
  { name: "Rosé Pine", seed: DEFAULT_SEED },
  { name: "Gold", seed: "#8a6a1f" },
  { name: "Sea", seed: "#036879" },
  { name: "Moss", seed: "#3f692b" },
  { name: "Ember", seed: "#a3534b" },
  { name: "Rose", seed: "#a8386b" },
  { name: "Violet", seed: "#6750a4" },
  { name: "Slate", seed: "#3c6da2" },
  { name: "Sand", seed: "#9a5c1e" },
];

export type Vars = Record<string, string>;

/** The cached choice: the seed, and every role for each mode, so the inline script needs no colour maths. */
export interface AccentCache {
  seed: string;
  light: Vars;
  dark: Vars;
}

const HEX = /^#[0-9a-f]{6}$/;
/** The only custom properties the cache may set (index.html's inline script checks the same pattern). */
export const ROLE_PROPERTY = /^--(md-sys-color|app)-[a-z-]+$/;

export const isSeed = (s: unknown): s is string => typeof s === "string" && HEX.test(s);

/** The custom property a colour role is declared as in src/css/tokens.css (`--md-sys-color-primary`, `--app-warn`). */
export const roleProperty = (r: string): string => `--${r.startsWith("app-") ? r : `md-sys-color-${r}`}`;

/**
 * Every role of a seed's scheme, by custom property name; set on <html> they override tokens.css. Adds the timeline's one
 * extra role, inverse-primary (the snackbar's Undo), as M3 makes it: the primary of the other mode.
 */
export function accentVars(seed: string, dark: boolean): Vars {
  const scheme = schemeFromSeed(seed, dark);
  const out: Vars = Object.fromEntries(ROLES.map((r) => [roleProperty(r), scheme[r]]));
  out["--md-sys-color-inverse-primary"] = schemeFromSeed(seed, !dark).primary;
  return out;
}

/** Every property accentVars sets: what to clear when the default comes back. */
export const ACCENT_PROPERTIES: readonly string[] = [...ROLES.map(roleProperty), "--md-sys-color-inverse-primary"];

/** The text to keep for a seed, or null for the default (nothing is kept: tokens.css already paints it). */
export function accentCacheText(seed: string): string | null {
  if (!isSeed(seed) || seed === DEFAULT_SEED) return null;
  return JSON.stringify({ seed, light: accentVars(seed, false), dark: accentVars(seed, true) } satisfies AccentCache);
}

/**
 * The kept seed, checked: anything odd in storage (not JSON, not a #rrggbb seed, the default itself) counts as no
 * choice. Only the seed is trusted; the page works the roles out again from it (the cached roles are for the inline script).
 */
export function readAccentSeed(raw: string | null): string | null {
  try {
    const c = JSON.parse(raw ?? "null") as Partial<AccentCache> | null;
    return c && typeof c === "object" && isSeed(c.seed) && c.seed !== DEFAULT_SEED ? c.seed : null;
  } catch {
    return null;
  }
}

/**
 * Whether the kept text needs writing again: it is there, but not exactly what accentCacheText makes for its seed (a
 * palette missing a role or holding an odd value, roles from before a change to hct.ts, junk, the default spelled out).
 * The page then keeps the fresh text (or removes it), so a stale cache repairs itself and index.html's inline script
 * paints the right colours on the next visit.
 */
export function accentCacheStale(raw: string | null): boolean {
  return raw !== null && raw !== accentCacheText(readAccentSeed(raw) ?? DEFAULT_SEED);
}

/** The roles from a cached value that are safe to set: known property names with #rrggbb values (what the inline script accepts). */
export function cleanVars(v: unknown): Vars {
  const out: Vars = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, c] of Object.entries(v as Record<string, unknown>)) if (ROLE_PROPERTY.test(k) && typeof c === "string" && HEX.test(c)) out[k] = c;
  return out;
}

/** The preset's name, or "Custom". */
export const accentName = (seed: string): string => PRESETS.find((p) => p.seed === seed)?.name ?? "Custom";

/**
 * The colours to tell a globe in the info box for a seed, in the `wge-theme` shape: the info box's own panel colour
 * (surface-container-low, as the wiki sends), the text and the accent. Nothing for the default seed, so the globe keeps
 * its own defaults (the wiki's colours), as before there was a choice.
 */
export function accentEmbedColours(seed: string, dark: boolean): ThemeColours {
  if (!isSeed(seed) || seed === DEFAULT_SEED) return {};
  const s = schemeFromSeed(seed, dark);
  return { panel: s["surface-container-low"], text: s["on-surface"], accent: s.primary };
}

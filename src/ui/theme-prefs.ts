/**
 * The reader's colour theme on the timeline page (not embedded): an accent colour and Light / Dark / System, as on the
 * wiki (Garmeley .quartz-plugins/wiki-theme/src/shared.ts and client.ts) and the globe editor. No DOM here, so it can be
 * tested; ui/theme-menu.ts paints and builds the menu (making the saved palettes again from the seed, so they never go
 * stale), and the script in index.html's <head> paints the saved palette before the first paint when both look whole.
 */
import { DEFAULT_SEED, ROLES, schemeFromSeed } from "./hct";

/** localStorage key: { seed, light: {property: colour}, dark: {…} }, or nothing for the default (Rosé Pine). */
export const ACCENT_STORE = "fantasy-timeline:accent";
/** localStorage key for the mode: "light" or "dark", nothing to follow the system. */
export const MODE_STORE = "fantasy-timeline:theme";

/** The globe editor's presets (world-globe-embed src/shared/theme-prefs.ts), in its order, as the wiki lists them. */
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

export type Mode = "light" | "dark" | "system";
export type Vars = Record<string, string>;
export interface Cache {
  seed: string;
  light: Vars;
  dark: Vars;
}

export const PROP = /^--(md-sys-color|app)-[a-z-]+$/;
const HEX = /^#[0-9a-f]{6}$/;

/** Exactly the properties varsFor writes (every role plus inverse-primary), so a saved palette must be complete. */
const allProps = (): readonly string[] => (propsCache ??= Object.keys(varsFor(DEFAULT_SEED, false)));
let propsCache: readonly string[] | undefined;

const cleanVars = (v: unknown): Vars | null => {
  if (!v || typeof v !== "object") return null;
  const src = v as Record<string, unknown>;
  const out: Vars = {};
  for (const k of allProps()) {
    const c = src[k];
    if (typeof c !== "string" || !HEX.test(c)) return null;
    out[k] = c;
  }
  return out;
};

/** The saved seed alone, even when its palettes are old or broken (they are made again from it). */
export const readSeed = (raw: string | null): string | null => {
  try {
    const c = JSON.parse(raw ?? "null") as { seed?: unknown } | null;
    return c && typeof c.seed === "string" && HEX.test(c.seed) ? c.seed : null;
  } catch {
    return null;
  }
};

/** The saved choice, checked: both palettes complete, with exactly the roles varsFor writes; anything else is null. */
export const readCache = (raw: string | null): Cache | null => {
  try {
    const c = JSON.parse(raw ?? "null") as Partial<Cache> | null;
    if (!c || typeof c.seed !== "string" || !HEX.test(c.seed)) return null;
    const light = cleanVars(c.light);
    const dark = cleanVars(c.dark);
    return light && dark ? { seed: c.seed, light, dark } : null;
  } catch {
    return null;
  }
};

const roleProperty = (r: string): string => `--${r.startsWith("app-") ? r : `md-sys-color-${r}`}`;

/**
 * Every role of a seed's scheme as custom properties (--md-sys-color-*, --app-*). Plus inverse-primary, which the shared
 * maths leaves out and the snackbar uses: the other mode's primary, as M3 and tokens.css have it.
 */
export const varsFor = (seed: string, dark: boolean): Vars => {
  const scheme = schemeFromSeed(seed, dark);
  return {
    ...Object.fromEntries(ROLES.map((r) => [roleProperty(r), scheme[r]])),
    "--md-sys-color-inverse-primary": schemeFromSeed(seed, !dark).primary,
  };
};

/** What to save for a seed: null for the default, whose scheme is tokens.css itself. */
export const cacheFor = (seed: string): Cache | null =>
  seed === DEFAULT_SEED ? null : { seed, light: varsFor(seed, false), dark: varsFor(seed, true) };

export const nameOf = (seed: string): string => PRESETS.find((p) => p.seed === seed)?.name ?? "Custom";

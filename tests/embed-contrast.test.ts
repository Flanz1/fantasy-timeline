// The embedded timeline's text must read at WCAG AA (4.5:1) on the colours it is really drawn on: the roles :root.embed
// mixes from the four --wge-* base tokens (src/css/tokens.css), worked out here the way the browser's color-mix() does
// (sRGB, then composited over what is behind a translucent panel). Checked for each way the base tokens arrive:
//   - no host message: the bundled defaults in src/css/wiki-theme.gen.css (generated from the wiki);
//   - the bundled fallback the wiki's colours resolve to (its page surface, on-surface and primary);
//   - the wiki's own `wge-theme` message (its surface-container-low, on-surface and primary), light and dark.
// The design review of 11 December 2026 measured 3.16:1 (bundled) and 2.98:1 (wiki message) for the filter panel's
// section labels, counts and summary, and 2.95:1 for its Show all; this is the regression test for that.

import { describe, expect, it } from "vitest";
import tokensCss from "../src/css/tokens.css?raw";
import baseCss from "../src/css/base.css?raw";
import appCss from "../src/css/app.css?raw";
import generated from "../src/css/wiki-theme.gen.css?raw";
import { parseCss } from "../scripts/lib/wiki-theme-css.mjs";
import { contrastRatio, onColour } from "../src/shared/embed-theme";

type Rgba = [number, number, number, number];

interface Base {
  bg: string;
  on: string;
  accent: string;
  onAccent: string;
}

/** The custom properties a rule list sets, later rules winning, for rules whose selector is exactly one of `selectors`. */
function declarations(css: string, selectors: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@import[^;]*;/g, "");
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.includes(m[1].trim())) continue;
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);?/g)) out.set(d[1], d[2].trim());
  }
  return out;
}

/** Splits at top-level commas. */
function args(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const c of s) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const hexToRgba = (h: string): Rgba => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 1];
const toHex = (c: Rgba): string => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** A colour over an opaque backdrop. */
const over = (c: Rgba, back: string): string => {
  const b = hexToRgba(back);
  return toHex([0, 1, 2].map((i) => c[i] * c[3] + b[i] * (1 - c[3])).concat(1) as Rgba);
};

/** Resolves a token value: #rrggbb, var(), `transparent` and color-mix(in srgb, …) as CSS Color 5 defines it. */
function resolve(value: string, vars: Map<string, string>, seen: string[] = []): Rgba {
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return hexToRgba(v.toLowerCase());
  if (v === "transparent") return [0, 0, 0, 0];
  const ref = /^var\((--[\w-]+)\)$/.exec(v);
  if (ref) {
    if (seen.includes(ref[1])) throw new Error(`cycle: ${[...seen, ref[1]].join(" → ")}`);
    const next = vars.get(ref[1]);
    if (next === undefined) throw new Error(`${ref[1]} is not defined`);
    return resolve(next, vars, [...seen, ref[1]]);
  }
  const mix = /^color-mix\((.*)\)$/.exec(v);
  if (mix) {
    const [space, a, b] = args(mix[1]);
    expect(space).toBe("in srgb");
    const part = (s: string) => {
      const m = /^(.*?)\s+(\d+(?:\.\d+)?)%$/.exec(s);
      return m ? { c: resolve(m[1], vars, seen), p: +m[2] / 100 } : { c: resolve(s, vars, seen), p: undefined };
    };
    const x = part(a);
    const y = part(b);
    const p = x.p ?? (y.p === undefined ? 0.5 : 1 - y.p);
    // Premultiplied interpolation (what browsers do), so mixing with `transparent` keeps the colour and scales alpha.
    const alpha = x.c[3] * p + y.c[3] * (1 - p);
    const ch = [0, 1, 2].map((i) => (alpha === 0 ? 0 : (x.c[i] * x.c[3] * p + y.c[i] * y.c[3] * (1 - p)) / alpha));
    return [ch[0], ch[1], ch[2], alpha];
  }
  throw new Error(`cannot resolve "${v}"`);
}

/** The embedded page's tokens with the given base colours, as the browser cascades them (no light/dark site theme). */
function embedVars(base: Base): Map<string, string> {
  const vars = declarations(tokensCss, [":root", ":root.embed"]);
  vars.set("--wge-bg", base.bg);
  vars.set("--wge-on", base.on);
  vars.set("--wge-accent", base.accent);
  vars.set("--wge-on-accent", base.onAccent);
  return vars;
}

const fromHost = (bg: string, on: string, accent: string): Base => ({ bg, on, accent, onAccent: onColour(accent) });

const gen = parseCss(generated);

const PALETTES: [string, Base][] = [
  ...(gen
    ? ([
        ["the bundled light defaults (no host message)", { bg: gen.light.panel, on: gen.light.text, accent: gen.light.accent, onAccent: gen.light.onAccent }],
        ["the bundled dark defaults (no host message)", { bg: gen.dark.panel, on: gen.dark.text, accent: gen.dark.accent, onAccent: gen.dark.onAccent }],
      ] as [string, Base][])
    : []),
  // The wiki's light and dark page surface, on-surface and primary: what the bundled fallback resolves to.
  ["the wiki's light page colours", fromHost("#faf4ed", "#575279", "#9d4441")],
  ["the wiki's dark page colours", fromHost("#191724", "#e0def4", "#e6aaa8")],
  // What the wiki posts to an embed that asks (panel = surface-container-low).
  ["the wiki's light wge-theme message", fromHost("#f5eee9", "#575279", "#9d4441")],
  ["the wiki's dark wge-theme message", fromHost("#211f2e", "#e0def4", "#e6aaa8")],
];

/** What can show through a translucent panel: the page's own canvas, the wiki's dark map frame, black, white. */
const BACKDROPS = ["#14120f", "#000000", "#ffffff"];

const role = (n: string) => `--md-sys-color-${n}`;
const OPAQUE_SURFACES = ["surface", "surface-container-lowest", "surface-container-low", "surface-container", "surface-container-high", "surface-container-highest"].map(role);

describe("the generated defaults", () => {
  it("parse, so every palette below is checked", () => {
    expect(gen, "src/css/wiki-theme.gen.css is not the generated stylesheet").not.toBeNull();
  });
});

describe.each(PALETTES)("embedded, with %s", (_name, base) => {
  const vars = embedVars(base);
  const colour = (name: string) => resolve(`var(${name})`, vars);
  const solid = (name: string) => {
    const c = colour(name);
    expect(c[3], `${name} is opaque`).toBe(1);
    return toHex(c);
  };
  const ratio = (text: string, bg: string) => contrastRatio(solid(text), bg);

  it("secondary text is the full text colour", () => {
    expect(solid("--wge-muted")).toBe(base.on);
    expect(solid(role("on-surface-variant"))).toBe(base.on);
  });

  it("reads at 4.5:1 on every surface: names, filter labels, counts and summary, and Show all", () => {
    // on-surface: event and filter names. on-surface-variant (.muted, legends): the filter's Tracks / Categories, its
    // counts and summary, the info box's dates and terms. primary: Show all, Only and links.
    for (const s of OPAQUE_SURFACES) {
      const bg = solid(s);
      expect(ratio(role("outline"), bg), `outline on ${s}`).toBeGreaterThanOrEqual(3);
      for (const text of [role("on-surface"), role("on-surface-variant"), role("primary")]) expect(ratio(text, bg), `${text} on ${s} (${bg})`).toBeGreaterThanOrEqual(4.5);
    }
    // The filter panel itself (surface-container-high), named here because the review measured it.
    const panel = solid(role("surface-container-high"));
    expect(ratio(role("on-surface-variant"), panel)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(role("primary"), panel)).toBeGreaterThanOrEqual(4.5);
  });

  it("reads at 4.5:1 on tonal fills (pressed toggles, a filter that is on)", () => {
    expect(ratio(role("on-secondary-container"), solid(role("secondary-container")))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(role("on-primary"), solid(role("primary")))).toBeGreaterThanOrEqual(4.5);
  });

  it("draws readable canvas text: axis labels, lane names and event names beside their bars", () => {
    for (const bg of ["--ft-bg", "--ft-lane"]) {
      for (const text of ["--ft-on", "--ft-muted"]) expect(ratio(text, solid(bg)), `${text} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps text on the translucent corner buttons readable over any backdrop", () => {
    for (const panel of ["--wge-panel", "--wge-solid", "--wge-chip"]) {
      const c = colour(panel);
      for (const back of [base.bg, ...BACKDROPS]) expect(contrastRatio(base.on, over(c, back)), `text on ${panel} over ${back}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("where the embed's secondary text gets its colour", () => {
  it("muted text and the filter panel's labels use the on-surface-variant role", () => {
    expect(baseCss).toMatch(/\.muted \{ color: var\(--md-sys-color-on-surface-variant\); \}/);
    expect(appCss).toMatch(/\.fpanel legend \{[^}]*color: var\(--md-sys-color-on-surface-variant\)/);
    expect(tokensCss).toMatch(/--ft-muted: var\(--md-sys-color-on-surface-variant\)/);
    expect(declarations(tokensCss, [":root.embed"]).get(role("on-surface-variant"))).toBe("var(--wge-muted)");
  });

  it("matches the globe embed's mixes (world-globe-embed src/shared/embed-theme.ts THEME_CSS)", () => {
    const own = declarations(tokensCss, [":root"]);
    expect(own.get("--wge-panel")).toBe("color-mix(in srgb, var(--wge-bg) 90%, transparent)");
    expect(own.get("--wge-solid")).toBe("color-mix(in srgb, var(--wge-bg) 92%, transparent)");
    expect(own.get("--wge-chip")).toBe("color-mix(in srgb, var(--wge-bg) 88%, transparent)");
    expect(own.get("--wge-muted")).toBe("var(--wge-on)");
  });
});

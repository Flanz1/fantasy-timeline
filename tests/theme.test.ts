// Every on-colour of the theme must be readable on the colour it sits on (WCAG AA), in light and in dark.

import { describe, expect, it } from "vitest";
import css from "../src/css/tokens.css?raw";
import { contrastRatio, onColour, parseColour, parseThemeMessage, themeParams, themeVars } from "../src/ui/embed-theme";
import { DEFAULT_SCHEME, DEFAULT_SEED } from "../src/ui/hct";
import { PRESETS, cacheFor, nameOf, readCache, readSeed, varsFor } from "../src/ui/theme-prefs";

function tokens(from: string, to: string): Map<string, string> {
  const block = css.slice(css.indexOf(from), css.indexOf(to));
  const out = new Map<string, string>();
  for (const m of block.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6})\b/g)) if (!out.has(m[1])) out.set(m[1], m[2]);
  return out;
}

const themes = { light: tokens("/* theme:light */", "/* theme:dark */"), dark: tokens("/* theme:dark */", ':root[data-theme="dark"]') };
const md = (n: string) => `--md-sys-color-${n}`;
const SURFACES = ["surface", "surface-container-lowest", "surface-container-low", "surface-container", "surface-container-high", "surface-container-highest"].map(md);

/** [text, what it sits on] */
const PAIRS: [string, string][] = [
  [md("on-primary"), md("primary")],
  [md("on-primary-container"), md("primary-container")],
  [md("on-secondary"), md("secondary")],
  [md("on-secondary-container"), md("secondary-container")],
  [md("on-error"), md("error")],
  [md("on-error-container"), md("error-container")],
  [md("inverse-on-surface"), md("inverse-surface")],
  [md("inverse-primary"), md("inverse-surface")],
  ["--app-on-warn", "--app-warn"],
  ["--app-on-warn-container", "--app-warn-container"],
  ...SURFACES.flatMap((s): [string, string][] => [
    [md("on-surface"), s],
    [md("on-surface-variant"), s],
    [md("primary"), s],
    [md("error"), s],
  ]),
];

describe.each(Object.entries(themes))("the %s theme", (_name, t) => {
  it("defines every role", () => {
    for (const name of new Set(PAIRS.flat())) expect(t.get(name), name).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("keeps text readable on its background", () => {
    for (const [on, bg] of PAIRS) expect(contrastRatio(t.get(on)!, t.get(bg)!), `${on} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps outlines and the saved tick visible", () => {
    for (const s of SURFACES) {
      expect(contrastRatio(t.get(md("outline"))!, t.get(s)!), `outline on ${s}`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(t.get("--app-ok")!, t.get(s)!), `--app-ok on ${s}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("the dark theme, both ways of choosing it", () => {
  it("has the same values under the media query and under [data-theme=dark]", () => {
    const pinned = tokens(':root[data-theme="dark"]', "/* theme:end */");
    expect([...pinned]).toEqual([...themes.dark]);
  });
});

describe("embed colours from a URL or a message", () => {
  it("accepts hex and rgb(), and nothing else", () => {
    expect(parseColour("#abc")).toBe("#aabbcc");
    expect(parseColour("8A6A1F")).toBe("#8a6a1f");
    expect(parseColour("rgb(20, 18, 14)")).toBe("#14120e");
    expect(parseColour("rgba(255 255 255 / 50%)")).toBe("#ffffff");
    for (const bad of ["red", "var(--x)", "url(x)", "#12", "#abc;color:red", 7, null]) expect(parseColour(bad)).toBeUndefined();
  });

  it("reads the URL", () => {
    expect(themeParams("?theme=light&accent=%238a6a1f&panel=zzz")).toEqual({ theme: "light", colours: { accent: "#8a6a1f" } });
    expect(themeParams("?theme=system").theme).toBe("auto");
    expect(themeParams("?theme=sepia").theme).toBeUndefined();
  });

  it("reads a wge-theme message field by field", () => {
    expect(parseThemeMessage({ type: "wge-theme", theme: "dark", panel: "#14120e", text: "javascript:1", accent: "#c9a94e" })).toEqual({
      theme: "dark",
      colours: { panel: "#14120e", accent: "#c9a94e" },
    });
    expect(parseThemeMessage({ type: "something-else", theme: "dark" })).toBeNull();
    expect(parseThemeMessage("wge-theme")).toBeNull();
  });

  it("picks a readable colour for text on the accent", () => {
    expect(themeVars({ accent: "#c9a94e" })).toEqual({ "--wge-accent": "#c9a94e", "--wge-on-accent": "#1b1812" });
    expect(onColour("#402d00")).toBe("#ffffff");
    expect(themeVars({})).toEqual({});
  });
});

describe("the colour theme menu (as on the wiki)", () => {
  it("has tokens.css as the default (Rosé Pine) scheme of the shared colour maths", () => {
    for (const mode of ["light", "dark"] as const) {
      const vars = varsFor(DEFAULT_SEED, mode === "dark");
      expect(Object.keys(vars).length).toBe(Object.keys(DEFAULT_SCHEME[mode]).length + 1);
      for (const [k, v] of Object.entries(vars)) expect(themes[mode].get(k), `${mode} ${k}`).toBe(v);
    }
  });

  it("lists the wiki's presets, Rosé Pine first, and saves nothing for the default", () => {
    expect(PRESETS.map((p) => p.name)).toEqual(["Rosé Pine", "Gold", "Sea", "Moss", "Ember", "Rose", "Violet", "Slate", "Sand"]);
    expect(PRESETS[0].seed).toBe(DEFAULT_SEED);
    expect(cacheFor(DEFAULT_SEED)).toBeNull();
    expect(nameOf("#123456")).toBe("Custom");
  });

  it("reads back what it saves, and nothing odd", () => {
    const c = cacheFor("#3f692b")!;
    expect(readCache(JSON.stringify(c))).toEqual(c);
    expect(readCache(null)).toBeNull();
    expect(readCache("{")).toBeNull();
    expect(readCache(JSON.stringify({ seed: "red", light: c.light, dark: c.dark }))).toBeNull();
    expect(readCache(JSON.stringify({ seed: "#3f692b", light: { color: "#000000", "--app-ok": "url(x)" }, dark: c.dark }))).toBeNull();
    expect(readCache(JSON.stringify({ ...c, light: { ...c.light, "--x": "#000000" } }))).toEqual(c);
  });

  it("refuses incomplete palettes, but keeps their seed to make them again", () => {
    const c = cacheFor("#3f692b")!;
    const { ["--md-sys-color-on-primary"]: _gone, ...noOnPrimary } = c.light;
    const partial = JSON.stringify({ seed: c.seed, light: { "--md-sys-color-primary": "#ffffff" }, dark: { "--app-tick": "#000000" } });
    expect(readCache(partial)).toBeNull();
    expect(readCache(JSON.stringify({ ...c, light: noOnPrimary }))).toBeNull();
    expect(readCache(JSON.stringify({ seed: c.seed, light: c.light }))).toBeNull();
    expect(readSeed(partial)).toBe("#3f692b");
    expect(readSeed(JSON.stringify({ seed: "url(x)" }))).toBeNull();
    expect(readSeed("{")).toBeNull();
  });

  it.each(PRESETS.slice(1))("keeps $name readable in light and dark", ({ seed }) => {
    for (const dark of [false, true]) {
      const t = new Map(Object.entries(varsFor(seed, dark)));
      for (const [on, bg] of PAIRS) expect(contrastRatio(t.get(on)!, t.get(bg)!), `${on} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

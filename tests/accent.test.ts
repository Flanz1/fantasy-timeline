// The accent colour (src/shared/accent.ts, on src/shared/hct.ts): the editor's and the wiki's theme engine on the
// timeline. Every preset's scheme stays readable, the default is what tokens.css declares, and nothing odd in storage
// reaches a style: neither through the page's own reading nor through index.html's inline script.

import { describe, expect, it } from "vitest";
import html from "../index.html?raw";
import css from "../src/css/tokens.css?raw";
import {
  ACCENT_PROPERTIES,
  accentCacheStale,
  accentCacheText,
  accentEmbedColours,
  accentName,
  accentVars,
  cleanVars,
  DEFAULT_SEED,
  isSeed,
  PRESETS,
  readAccentSeed,
  roleProperty,
} from "../src/shared/accent";
import { contrast, DEFAULT_SCHEME, ROLES, schemeFromSeed } from "../src/shared/hct";

/** The role values tokens.css declares between two theme markers, by custom property name. */
function declared(from: string, to: string): Record<string, string> {
  const block = css.slice(css.indexOf(from), css.indexOf(to));
  return Object.fromEntries([...block.matchAll(/(--(?:md-sys-color|app)-[a-z-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
}

const md = (n: string) => `--md-sys-color-${n}`;
const SURFACES = ["surface", "surface-container-lowest", "surface-container-low", "surface-container", "surface-container-high", "surface-container-highest"].map(md);
/** [text, what it sits on]: the same pairs tests/theme.test.ts checks for the default. */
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
  ...SURFACES.flatMap((s): [string, string][] => [md("on-surface"), md("on-surface-variant"), md("primary"), md("error")].map((on) => [on, s])),
];

describe("presets", () => {
  it("are the editor's nine, Rosé Pine (the default) first", () => {
    expect(PRESETS.map((p) => p.name)).toEqual(["Rosé Pine", "Gold", "Sea", "Moss", "Ember", "Rose", "Violet", "Slate", "Sand"]);
    expect(PRESETS[0].seed).toBe(DEFAULT_SEED);
    for (const p of PRESETS) expect(isSeed(p.seed), p.name).toBe(true);
    expect(new Set(PRESETS.map((p) => p.seed)).size).toBe(PRESETS.length);
  });

  it("name a seed, or call it Custom", () => {
    expect(accentName("#036879")).toBe("Sea");
    expect(accentName("#123456")).toBe("Custom");
  });
});

describe("the default seed is what tokens.css declares", () => {
  it("light and dark, inverse-primary included", () => {
    expect(declared("/* theme:light */", "/* theme:dark */")).toEqual(accentVars(DEFAULT_SEED, false));
    expect(declared("/* theme:dark */", ':root[data-theme="dark"]')).toEqual(accentVars(DEFAULT_SEED, true));
    expect(declared(':root[data-theme="dark"]', "/* theme:end */")).toEqual(accentVars(DEFAULT_SEED, true));
  });

  it("clears every property it would set", () => {
    expect([...ACCENT_PROPERTIES].sort()).toEqual(Object.keys(accentVars("#036879", false)).sort());
    expect(roleProperty("app-warn")).toBe("--app-warn");
    expect(roleProperty("on-primary")).toBe("--md-sys-color-on-primary");
  });
});

const edgeColours = ["#000000", "#ffffff", "#808080", "#ffff00", "#0000ff"].map((seed) => ({ name: seed, seed }));
describe.each([...PRESETS.slice(1), ...edgeColours].flatMap((p) => [{ ...p, dark: false }, { ...p, dark: true }]))("$name ($dark)", ({ seed, dark }) => {
  const v = accentVars(seed, dark);

  it("is the editor's scheme (schemeFromSeed), plus inverse-primary from the other mode", () => {
    const s = schemeFromSeed(seed, dark);
    for (const r of ROLES) expect(v[roleProperty(r)], r).toBe(s[r]);
    expect(v[md("inverse-primary")]).toBe(schemeFromSeed(seed, !dark).primary);
  });

  it("keeps text readable on its background (WCAG AA)", () => {
    for (const [on, bg] of PAIRS) expect(contrast(v[on], v[bg]), `${on} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps outlines and the saved tick visible", () => {
    for (const s of SURFACES.slice(0, 5)) {
      expect(contrast(v[md("outline")], v[s]), `outline on ${s}`).toBeGreaterThanOrEqual(3);
      expect(contrast(v["--app-ok"], v[s]), `--app-ok on ${s}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("what is kept in this browser", () => {
  it("keeps nothing for the default, the seed and both modes' roles otherwise", () => {
    expect(accentCacheText(DEFAULT_SEED)).toBeNull();
    expect(accentCacheText("red")).toBeNull();
    const kept = JSON.parse(accentCacheText("#3f692b")!);
    expect(kept).toEqual({ seed: "#3f692b", light: accentVars("#3f692b", false), dark: accentVars("#3f692b", true) });
    expect(readAccentSeed(accentCacheText("#3f692b"))).toBe("#3f692b");
  });

  it("reads back only a #rrggbb seed; anything else is no choice", () => {
    for (const bad of [null, "", "not json", "null", "42", '"#036879"', "[]", '{"seed":"#ABCDEF"}', '{"seed":"red"}', '{"seed":"#036879;x"}', `{"seed":"${DEFAULT_SEED}"}`]) {
      expect(readAccentSeed(bad), String(bad)).toBeNull();
    }
    // The cached roles are not trusted: only the seed is read, the roles are worked out again.
    expect(readAccentSeed('{"seed":"#036879","light":{"--md-sys-color-primary":"url(x)"}}')).toBe("#036879");
  });

  it("calls a kept text stale unless it is exactly what its seed makes, so the page writes it again", () => {
    const fresh = accentCacheText("#3f692b")!;
    expect(accentCacheStale(null)).toBe(false);
    expect(accentCacheStale(fresh)).toBe(false);
    const c = JSON.parse(fresh);
    delete c.dark["--md-sys-color-surface"];
    expect(accentCacheStale(JSON.stringify(c))).toBe(true);
    expect(accentCacheStale(JSON.stringify({ ...JSON.parse(fresh), light: { ...c.light, "--md-sys-color-primary": "#000000" } }))).toBe(true);
    expect(accentCacheStale(JSON.stringify({ seed: "#3f692b" }))).toBe(true);
    // Junk and the default spelled out are removed.
    expect(accentCacheStale("not json")).toBe(true);
    expect(accentCacheStale(JSON.stringify({ seed: DEFAULT_SEED, light: accentVars(DEFAULT_SEED, false), dark: accentVars(DEFAULT_SEED, true) }))).toBe(true);
  });

  it("cleans cached roles to colour properties with #rrggbb values", () => {
    expect(
      cleanVars({ "--md-sys-color-primary": "#123456", "--app-ok": "#abcdef", "--md-sys-color-surface": "red", "--x": "#000000", color: "#000000", "--app-warn": "#123456; background: url(x)" }),
    ).toEqual({ "--md-sys-color-primary": "#123456", "--app-ok": "#abcdef" });
    expect(cleanVars("x")).toEqual({});
    expect(cleanVars(null)).toEqual({});
  });
});

describe("what a globe in the info box is told", () => {
  it("nothing for the default, so the globe keeps the wiki's colours", () => {
    expect(accentEmbedColours(DEFAULT_SEED, true)).toEqual({});
  });
  it("the info box's panel, the text and the accent of the mode on screen", () => {
    const s = schemeFromSeed("#6750a4", true);
    expect(accentEmbedColours("#6750a4", true)).toEqual({ panel: s["surface-container-low"], text: s["on-surface"], accent: s.primary });
    expect(accentEmbedColours("#6750a4", false).accent).toBe(schemeFromSeed("#6750a4", false).primary);
  });
});

describe("index.html's inline script", () => {
  // The script in <head>, run against a fake page: what it sets on <html> before anything else loads.
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];
  function boot(opts: { search?: string; framed?: boolean; dark?: boolean; store?: Record<string, string> }) {
    const props: Record<string, string> = {};
    const dataset: Record<string, string> = {};
    const classes = new Set<string>();
    const document = { documentElement: { dataset, classList: { add: (c: string) => classes.add(c) }, style: { setProperty: (k: string, v: string) => (props[k] = v) } } };
    const localStorage = { getItem: (k: string) => opts.store?.[k] ?? null };
    const window: { parent?: unknown } = {};
    window.parent = opts.framed ? {} : window;
    const run = new Function("location", "document", "localStorage", "window", "matchMedia", "URLSearchParams", script);
    run({ search: opts.search ?? "" }, document, localStorage, window, () => ({ matches: !!opts.dark }), URLSearchParams);
    return { props, dataset, classes };
  }
  const kept = accentCacheText("#036879")!;

  it("paints the kept accent for the mode it will show", () => {
    expect(boot({ store: { "fantasy-timeline:accent": kept } }).props).toEqual(accentVars("#036879", false));
    expect(boot({ dark: true, store: { "fantasy-timeline:accent": kept } }).props).toEqual(accentVars("#036879", true));
    expect(boot({ store: { "fantasy-timeline:accent": kept, "fantasy-timeline:theme": "dark" } }).props).toEqual(accentVars("#036879", true));
    expect(boot({ search: "?theme=light", dark: true, store: { "fantasy-timeline:accent": kept } }).props).toEqual(accentVars("#036879", false));
  });

  it("sets nothing from a cache that is odd, and never anything but a colour role", () => {
    const bad = [
      "not json",
      '{"seed":"red","light":{"--md-sys-color-primary":"#123456"}}',
      '{"seed":"#123456","light":"--md-sys-color-primary"}',
      '{"seed":"#123456","light":{"--md-sys-color-primary":"red","color":"#123456","--x":"#123456","--app-ok":"#123456;x"}}',
    ];
    for (const raw of bad) expect(boot({ store: { "fantasy-timeline:accent": raw } }).props, raw).toEqual({});
    // A bad cache leaves the mode alone.
    expect(boot({ store: { "fantasy-timeline:accent": "not json", "fantasy-timeline:theme": "dark" } }).dataset.theme).toBe("dark");
  });

  it("paints only whole palettes: the same roles in both modes, primary and on-primary among them", () => {
    const whole = JSON.parse(kept);
    const without = (mode: "light" | "dark", name: string) => {
      const c = JSON.parse(kept);
      delete c[mode][name];
      return JSON.stringify(c);
    };
    const partial = [
      without("dark", "--md-sys-color-surface"),
      without("light", "--md-sys-color-surface"),
      JSON.stringify({ seed: whole.seed, light: { "--md-sys-color-primary": "#123456", "--md-sys-color-on-primary": "#ffffff" }, dark: { "--md-sys-color-primary": "#123456" } }),
      JSON.stringify({ seed: whole.seed, light: { "--md-sys-color-surface": "#123456" }, dark: { "--md-sys-color-surface": "#123456" } }),
      JSON.stringify({ seed: whole.seed, light: whole.light }),
      JSON.stringify({ ...whole, dark: { ...whole.dark, "--md-sys-color-primary": "red" } }),
    ];
    for (const raw of partial) {
      expect(boot({ store: { "fantasy-timeline:accent": raw } }).props, raw).toEqual({});
      expect(boot({ dark: true, store: { "fantasy-timeline:accent": raw } }).props, raw).toEqual({});
    }
  });

  it("paints no accent in a frame or with ?embed=1", () => {
    expect(boot({ framed: true, store: { "fantasy-timeline:accent": kept } }).props).toEqual({});
    const r = boot({ search: "?embed=1", store: { "fantasy-timeline:accent": kept } });
    expect(r.props).toEqual({});
    expect(r.classes.has("embed")).toBe(true);
  });
});

describe("the default scheme", () => {
  it("is the editor's (the copy of hct.ts is the editor's)", () => {
    expect(schemeFromSeed(DEFAULT_SEED, false)).toEqual(DEFAULT_SCHEME.light);
    expect(schemeFromSeed(DEFAULT_SEED, true)).toEqual(DEFAULT_SCHEME.dark);
  });
});

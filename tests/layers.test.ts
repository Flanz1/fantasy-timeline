// The folder layering of docs/architecture/04-folder-dependencies.md, enforced: every import in src/ and worker/src/
// must point to a folder its own folder may use. It reads every import statement (relative specifiers, `import type`
// included, `export … from` and dynamic `import()` too) into a graph (tests/import-graph.ts, the same scan as the
// globe's tests/layers.test.ts) and fails when one crosses a boundary the diagram forbids. A PR that changes a rule here
// changes that diagram too. It also forbids value-import cycles inside src/core and src/shared, and a path from the
// Worker to a file that uses the DOM.

import { describe, expect, it } from "vitest";
import { adjacency, cycles, importsOf, reach, withoutComments, type Edge } from "./import-graph";

const raw = {
  ...import.meta.glob<string>("../src/**/*.ts", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob<string>(["../worker/src/**/*.ts", "!../worker/src/generated/**"], { query: "?raw", import: "default", eager: true }),
};

const files = Object.entries(raw).map(([key, text]) => ({ path: key.replace(/^\.\.\//, ""), text }));
const known = new Set(files.map((f) => f.path));
const EDGES: Edge[] = files.flatMap((f) => importsOf(f.path, f.text, known));

/** Which layers each layer may import from (besides itself). Read top to bottom: an import may only point down. */
const ALLOWED: Record<string, string[]> = {
  "src/core": [],
  "src/shared": [],
  "src/view": ["src/core", "src/shared"],
  "src/edit": ["src/core", "src/shared", "src/view"],
  "src/api": ["src/core"],
  "src/ui": ["src/core", "src/shared", "src/api"],
  "src/page": ["src/core", "src/shared", "src/view", "src/edit", "src/api", "src/ui"],
  "src/main.ts": ["src/core", "src/shared", "src/view", "src/edit", "src/api", "src/ui", "src/page", "content"],
  "worker/src": ["src/core", "worker/src/generated"],
};

/**
 * Edges that break a rule today, as "<from> -> <to>" → the reason and what removes it. Remove the line when the fix
 * lands; the last test fails while a listed edge no longer breaks a rule, so the list can't go stale. Empty today.
 */
const KNOWN: Record<string, string> = {};

/** The layer a repo-relative path belongs to, or null for anything outside the rules (packages, node: built-ins). */
function layerOf(path: string): string | null {
  if (path === "src/main.ts") return path;
  if (path.startsWith("worker/src/generated/")) return "worker/src/generated";
  for (const layer of Object.keys(ALLOWED)) if (path.startsWith(layer + "/")) return layer;
  if (path.startsWith("content/")) return "content";
  return path.startsWith("src/") || path.startsWith("worker/") ? `unlisted:${path}` : null;
}

/** Why an edge breaks the layering, or null when it is allowed. */
function broken(e: Edge): string | null {
  const own = layerOf(e.from)!;
  const layer = layerOf(e.to);
  if (!layer || layer === own) return null;
  return ALLOWED[own]?.includes(layer) ? null : `${own} → ${layer} (${own} may import ${ALLOWED[own]?.join(", ") || "nothing else"})`;
}

/**
 * A file the Worker must never load: one in a folder made for the page (view, edit, ui, page, main.ts), or any file whose
 * code names a DOM global (document., window., localStorage, canvas and element types, requestAnimationFrame …). The
 * globe lists its DOM files by hand; here the folders and the scan decide, so a new file is covered without a list.
 */
const DOM_LAYERS = ["src/view", "src/edit", "src/ui", "src/page", "src/main.ts"];
const DOM_GLOBALS = /\b(?:document|window|localStorage|sessionStorage)\??\.|\b(?:navigator|requestAnimationFrame|matchMedia|getComputedStyle|OffscreenCanvas|CanvasRenderingContext2D|DOMParser|ResizeObserver|MutationObserver|IntersectionObserver|HTML\w*Element|SVG\w*Element)\b/;

/** Files in src/core and src/shared that are meant to use the DOM, each with the reason. src/core has none. */
const DOM_ALLOWED: Record<string, string> = {
  "src/shared/dom.ts": "the DOM helpers shared by the page's layers",
};
const usesDom = (text: string) => DOM_GLOBALS.test(withoutComments(text));
const isDomFile = (path: string) => DOM_LAYERS.includes(layerOf(path) ?? "") || usesDom(raw[`../${path}`] ?? "");

describe("folder layering (docs/architecture/04-folder-dependencies.md)", () => {
  it("reads the import statements", () => {
    // A sanity check on the scan: these edges exist and are resolved as expected.
    expect(files.some((f) => f.path === "src/main.ts")).toBe(true);
    expect(files.some((f) => f.path.startsWith("worker/src/"))).toBe(true);
    expect(EDGES.some((e) => e.from === "worker/src/index.ts" && e.to === "worker/src/handler.ts")).toBe(true);
    expect(EDGES.some((e) => e.from === "src/main.ts" && layerOf(e.to) === "content")).toBe(true);
    expect(EDGES.some((e) => e.from.startsWith("worker/src/") && layerOf(e.to) === "worker/src/generated")).toBe(true);
  });

  it("every file belongs to a layer with rules", () => {
    const unlisted = files.map((f) => layerOf(f.path)).filter((l) => l?.startsWith("unlisted:"));
    expect(unlisted).toEqual([]);
  });

  it("imports only point down", () => {
    const bad = EDGES.flatMap((e) => {
      const why = broken(e);
      const key = `${e.from} -> ${e.to}`;
      return why && !KNOWN[key] ? [`${key}: ${why}`] : [];
    });
    expect(bad).toEqual([]);
  });

  it("catches a wrong import", () => {
    // The checker itself: a view file importing a ui file must be reported, a view file importing core must not.
    const view = { from: "src/view/x.ts", typeOnly: false };
    expect(broken({ ...view, to: "src/ui/menu.ts" })).toContain("src/view → src/ui");
    expect(broken({ ...view, to: "src/core/model.ts" })).toBeNull();
    expect(broken({ from: "src/core/a.ts", to: "src/shared/dom.ts", typeOnly: true })).not.toBeNull();
    expect(broken({ from: "worker/src/a.ts", to: "src/view/b.ts", typeOnly: false })).not.toBeNull();
    // The scan: type-only forms are marked, multi-line imports, re-exports and bare imports are read, comments are not.
    const read = (text: string) => importsOf("src/view/x.ts", text, new Set(["src/ui/x.ts", "src/view/y/index.ts"])).map((e) => `${e.to}${e.typeOnly ? " (type)" : ""}`);
    expect(read(`import type { A } from "./a";\nexport { b } from "../b";\nimport "./c.css";`)).toEqual(["src/view/a (type)", "src/b", "src/view/c.css"]);
    expect(read(`import {\n  a,\n  b,\n} from "../ui/x";\nexport * from "./y";\nimport { type C, type D } from "./c";\nimport { type E, f } from "./e";`)).toEqual([
      "src/ui/x.ts",
      "src/view/y/index.ts",
      "src/view/c (type)",
      "src/view/e",
    ]);
    // Inline comments inside a multi-line import, a block comment inside import(), a .js specifier for a .ts file.
    expect(read(`import {
  a, // don't break
  b, // see https://x.y/z
} from "../ui/x";`)).toEqual(["src/ui/x.ts"]);
    expect(read(`const m = await import(/* @vite-ignore */ "./lazy2");`)).toEqual(["src/view/lazy2"]);
    expect(importsOf("src/view/x.ts", `import { q } from "./q.js";`, new Set(["src/view/q.ts"])).map((e) => e.to)).toEqual(["src/view/q.ts"]);
    expect(read(`// import { a } from "./gone";\n/* import { b } from "./gone2"; */\nconst m = await import("./lazy");`)).toEqual(["src/view/lazy"]);
  });

  it("src/core and src/shared have no value-import cycle", () => {
    // A cycle of value imports makes module start-up order matter (a constant read before its module ran). Type-only
    // imports are erased when bundled, so a cycle through one is allowed: put the shared value in a leaf module instead.
    const loop = (a: string, b: string): Edge[] => [{ from: a, to: b, typeOnly: false }, { from: b, to: a, typeOnly: false }];
    expect(cycles(loop("a", "b"))).toEqual(["a -> b -> a"]);
    for (const layer of ["src/core", "src/shared"]) {
      const inside = EDGES.filter((e) => !e.typeOnly && layerOf(e.from) === layer && layerOf(e.to) === layer);
      expect(inside.length, `${layer} has imports to check`).toBeGreaterThan(0);
      expect(cycles(inside), layer).toEqual([]);
    }
  });

  it("the Worker reaches no DOM file, directly or through src/core", () => {
    // Type-only imports are erased when the Worker is bundled, so only value imports are followed.
    expect(usesDom(`const el = document.createElement("div");`)).toBe(true);
    expect(usesDom("const b = document?.body; localStorage?.getItem(k); new DOMParser(); getComputedStyle(e);")).toBe(true);
    expect(usesDom(`// document.title is not code\nconst x = 1;`)).toBe(false);
    const out = adjacency(EDGES.filter((e) => !e.typeOnly));
    const seen = reach(["worker/src/index.ts"], (f) => out.get(f) ?? []);
    expect(seen.has("worker/src/handler.ts")).toBe(true);
    expect(seen.has("src/core/access.ts")).toBe(true);
    expect([...seen].filter((f) => known.has(f) && isDomFile(f))).toEqual([]);
  });

  it("src/core and src/shared use no DOM, whether or not the Worker reaches them", () => {
    const dom = files.filter((f) => ["src/core", "src/shared"].includes(layerOf(f.path)!) && !DOM_ALLOWED[f.path] && usesDom(f.text)).map((f) => f.path);
    expect(dom).toEqual([]);
    expect(Object.keys(DOM_ALLOWED).filter((f) => !known.has(f) || !usesDom(raw[`../${f}`]))).toEqual([]);
  });

  it("every known exception still exists (remove it from KNOWN when its fix lands)", () => {
    const stillBroken = (k: string) => EDGES.some((e) => `${e.from} -> ${e.to}` === k && broken(e));
    expect(Object.keys(KNOWN).filter((k) => !stillBroken(k))).toEqual([]);
  });
});

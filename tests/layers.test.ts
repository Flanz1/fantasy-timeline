// The folder layering of docs/architecture/04-folder-dependencies.md, enforced: every import in src/ and worker/src/
// must point to a folder its own folder may use. A PR that changes these rules changes that diagram too.
// (The diagram is added with the architecture docs, PR #17.) An unlisted folder fails the second test below.

import { describe, expect, it } from "vitest";

const sources = {
  ...import.meta.glob<string>("../src/**/*.ts", { query: "?raw", import: "default", eager: true }),
  ...import.meta.glob<string>(["../worker/src/**/*.ts", "!../worker/src/generated/**"], { query: "?raw", import: "default", eager: true }),
};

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

/** The layer a repo-relative path belongs to, or null for anything outside the rules (packages, node: built-ins). */
function layerOf(path: string): string | null {
  if (path === "src/main.ts") return path;
  if (path.startsWith("worker/src/generated/")) return "worker/src/generated";
  for (const layer of Object.keys(ALLOWED)) if (path.startsWith(layer + "/")) return layer;
  if (path.startsWith("content/")) return "content";
  return path.startsWith("src/") || path.startsWith("worker/") ? `unlisted:${path}` : null;
}

/** Resolves `spec`, imported from the repo-relative file `from`, to a repo-relative path. */
function resolve(from: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const parts = from.split("/").slice(0, -1);
  for (const p of spec.split("/")) {
    if (p === "..") parts.pop();
    else if (p !== ".") parts.push(p);
  }
  return parts.join("/");
}

/** Every module specifier a file imports or re-exports, type-only ones included: they are dependencies too. */
function specifiers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+["']([^"']+)["']/gm)) out.push(m[1]);
  for (const m of text.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) out.push(m[1]);
  for (const m of text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) out.push(m[1]);
  return out;
}

const files = Object.entries(sources).map(([key, text]) => ({ path: key.replace(/^\.\.\//, ""), text }));

describe("folder layering (docs/architecture/04-folder-dependencies.md)", () => {
  it("finds the source files", () => {
    expect(files.some((f) => f.path === "src/main.ts")).toBe(true);
    expect(files.some((f) => f.path.startsWith("worker/src/"))).toBe(true);
  });

  it("every file belongs to a layer with rules", () => {
    const unlisted = files.map((f) => layerOf(f.path)).filter((l) => l?.startsWith("unlisted:"));
    expect(unlisted).toEqual([]);
  });

  it("imports only point down", () => {
    const wrong: string[] = [];
    for (const f of files) {
      const own = layerOf(f.path)!;
      for (const spec of specifiers(f.text)) {
        const target = resolve(f.path, spec);
        if (!target) continue;
        const layer = layerOf(target);
        if (!layer || layer === own) continue;
        if (!ALLOWED[own]?.includes(layer)) wrong.push(`${f.path} imports ${spec} (${own} → ${layer})`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("catches a wrong import", () => {
    // The checker itself: a view file importing a ui file must be reported.
    const own = layerOf("src/view/x.ts")!;
    const layer = layerOf(resolve("src/view/x.ts", "../ui/menu")!)!;
    expect(ALLOWED[own].includes(layer)).toBe(false);
    expect(specifiers(`import type { A } from "./a";\nexport { b } from "../b";\nimport "./c.css";`)).toEqual(["./a", "../b", "./c.css"]);
    expect(specifiers(`import {\n  a,\n  b,\n} from "../ui/x";\nexport * from "./y";`)).toEqual(["../ui/x", "./y"]);
  });
});

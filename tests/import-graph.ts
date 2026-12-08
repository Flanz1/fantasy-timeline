// The repo's import graph, read from source text by tests/layers.test.ts (folder layering, value-import cycles, what the
// Worker reaches). The same scan as world-globe-embed's scripts/lib/import-graph.mjs, but over text the test already
// holds (import.meta.glob) instead of the file system. Relative specifiers only: packages are never part of it.

export interface Edge {
  from: string;
  to: string;
  /** `import type …`, `export type … from`, or `import { type A, type B }` where every name is a type: erased when bundled. */
  typeOnly: boolean;
}

/** `import … from`, `export … from` (with `type`), a bare `import "…"`, and a dynamic `import("…")`. */
const IMPORT = /^\s*(import|export)\s+(type\s+)?([^'";]*?)\s*from\s*["']([^"']+)["']|^\s*import\s*["']([^"']+)["']|import\(\s*(?:\/\*[\s\S]*?\*\/\s*)*["']([^"']+)["']\s*\)/gm;

/**
 * Comments that start a line (`// …` and `/* … *\/` blocks) are blanked so a commented-out import is not read as an
 * edge, and so is a trailing `// …` (after a `:` or a quote it is part of a URL or string, e.g. "https://x"). Block comments
 * are blanked only at the start of a line: a `/*` inside a string (a glob like "src/**\/*.ts") must not eat real code.
 */
const COMMENTS = /^\s*\/\*[\s\S]*?\*\/|^\s*\/\/.*$|(?<=^|[^:'"`\\])\/\/.*$/gm;

/** `text` without its line-leading comments. */
export const withoutComments = (text: string): string => text.replace(COMMENTS, "");

/** Normalises a repo-relative path: resolves `.` and `..` segments. */
function normalize(parts: string[]): string {
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== "." && p !== "") out.push(p);
  }
  return out.join("/");
}

/**
 * The relative imports in `text`, the source of the repo file `file`, as edges to repo paths. `known` is the set of
 * source files: a specifier without an extension ("./a") resolves to "./a.ts" or "./a/index.ts" when that is one of them;
 * anything else (a .json or ?raw import, a generated file) stays as written, minus a "?query".
 */
export function importsOf(file: string, text: string, known: ReadonlySet<string> = new Set()): Edge[] {
  const out: Edge[] = [];
  const dir = file.split("/").slice(0, -1);
  for (const m of withoutComments(text).matchAll(IMPORT)) {
    const spec = m[4] ?? m[5] ?? m[6];
    if (!spec?.startsWith(".")) continue;
    const raw = normalize([...dir, ...spec.split("?")[0].split("/")]);
    const to = [raw, `${raw}.ts`, `${raw}/index.ts`, raw.replace(/\.js$/, ".ts")].find((c) => known.has(c)) ?? raw;
    const braces = /^\{([^}]*)\}$/.exec((m[3] ?? "").trim());
    const items = braces ? braces[1].split(",").map((s) => s.trim()).filter(Boolean) : [];
    const allTypes = items.length > 0 && items.every((s) => s.startsWith("type "));
    out.push({ from: file, to, typeOnly: !!m[2] || allTypes });
  }
  return out;
}

/** The files reachable from `roots` along `next` (a file → the files it leads to). */
export function reach(roots: string[], next: (file: string) => string[]): Set<string> {
  const seen = new Set<string>();
  const todo = [...roots];
  while (todo.length) {
    const f = todo.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const t of next(f)) if (!seen.has(t)) todo.push(t);
  }
  return seen;
}

/** `edges` as a lookup: file → the files it imports, in edge order. */
export function adjacency(edges: Edge[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const e of edges) {
    if (!out.has(e.from)) out.set(e.from, []);
    out.get(e.from)!.push(e.to);
  }
  return out;
}

/**
 * Import cycles among `edges`, each as its files in order ("a -> b -> a"). A depth-first walk that reports a cycle
 * whenever it reaches a file still on its path, so every cyclic group yields at least one.
 */
export function cycles(edges: Edge[]): string[] {
  const out = adjacency(edges);
  const done = new Set<string>();
  const stack: string[] = [];
  const found: string[] = [];
  const walk = (f: string) => {
    const at = stack.indexOf(f);
    if (at >= 0) {
      found.push([...stack.slice(at), f].join(" -> "));
      return;
    }
    if (done.has(f)) return;
    stack.push(f);
    for (const t of out.get(f) ?? []) walk(t);
    stack.pop();
    done.add(f);
  };
  for (const f of [...out.keys()].sort()) walk(f);
  return found;
}

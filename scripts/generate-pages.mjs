// Runs after `vite build`: puts the saved timelines (content/timelines/) into the site.
//
//   dist/timelines/index.json    [{ id, title }], in id order; the front page opens the first
//   dist/timelines/<id>.json     the timeline the page loads
//   dist/v/<id>/index.html       the page at /v/<id>/, the address embeds use
//
// With nothing in content/timelines/ it writes an empty index and the page shows its bundled sample.
// Run with: node scripts/generate-pages.mjs [dist]

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function generatePages(dist = path.join(ROOT, "dist"), content = path.join(ROOT, "content/timelines")) {
  const page = readFileSync(path.join(dist, "index.html"), "utf8");
  if (!page.includes("<head>")) throw new Error("dist/index.html has no <head> to put a <base> in.");
  const files = existsSync(content) ? readdirSync(content).filter((f) => f.endsWith(".timeline.json")).sort() : [];
  const index = [];
  mkdirSync(path.join(dist, "timelines"), { recursive: true });
  for (const file of files) {
    const id = file.slice(0, -".timeline.json".length);
    const doc = JSON.parse(readFileSync(path.join(content, file), "utf8"));
    if (!SLUG.test(id) || doc.id !== id) throw new Error(`content/timelines/${file} must hold the timeline with the id "${id}".`);
    writeFileSync(path.join(dist, "timelines", `${id}.json`), JSON.stringify(doc));
    // The built page uses relative addresses, so two folders down it needs to be told where they start.
    const html = page.replace("<head>", '<head>\n    <base href="../../" />').replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(String(doc.title))} · timeline</title>`);
    mkdirSync(path.join(dist, "v", id), { recursive: true });
    writeFileSync(path.join(dist, "v", id, "index.html"), html);
    index.push({ id, title: String(doc.title) });
  }
  writeFileSync(path.join(dist, "timelines", "index.json"), JSON.stringify(index));
  return index;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const index = generatePages(process.argv[2] ? path.resolve(process.argv[2]) : undefined);
  console.log(index.length ? `Pages for ${index.map((t) => t.id).join(", ")}` : "No saved timelines yet: the site shows the sample.");
}

// Addresses and content on the two sites a timeline links to: the wiki
// (a static Quartz site, or Obsidian Publish) and the globe embed.

import type { Resolved, REvent } from "../core/model";
import type { GlobeRef, WikiIntegration } from "../core/types";

/** A web address from a document, or null: only http(s) may become a link or a frame (never `javascript:` and the like). */
function webUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** One folder or note name as Quartz writes it in a page address (its slugify, plus the lower-casing this wiki uses). */
function quartzSegment(name: string): string {
  return name
    .replace(/\s/g, "-")
    .replace(/&/g, "-and-")
    .replace(/%/g, "-percent")
    .replace(/[?#]/g, "")
    .toLowerCase();
}

/** "Folder/Note name" → the page's path under a Quartz wiki. A folder note ("Folder/Folder") or "Folder/index" is the folder's index page. */
function quartzPage(path: string): string {
  const segs = path.split("/").map(quartzSegment);
  const last = segs[segs.length - 1];
  const folderNote = segs.length > 1 && (last === segs[segs.length - 2] || last === "index");
  if (folderNote) segs.pop();
  return segs.map(encodeURIComponent).join("/") + (folderNote ? "/" : "");
}

/** A heading as a Quartz anchor (github-slugger's rule): lower case, punctuation dropped, spaces as '-'. */
function quartzAnchor(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

/** "Folder/Note name#Heading" → the note's page on the wiki. Null when the wiki's address is not a web address. */
export function wikiUrl(wiki: WikiIntegration, ref: string): string | null {
  if (!webUrl(wiki.baseUrl)) return null;
  const base = wiki.baseUrl.replace(/\/$/, "");
  const [path, heading] = ref.split("#");
  if (wiki.type === "quartz") return `${base}/${quartzPage(path)}${heading ? `#${encodeURIComponent(quartzAnchor(heading))}` : ""}`;
  const page = path
    .split("/")
    .map((seg) => encodeURIComponent(seg).replace(/%20/g, "+"))
    .join("/");
  return `${base}/${page}${heading ? `#${encodeURIComponent(heading).replace(/%20/g, "+")}` : ""}`;
}

/** Where the note's content can be read from, and in which form. Null when the wiki does not say. */
function noteSource(wiki: WikiIntegration, ref: string): { url: string; html: boolean } | null {
  if (wiki.type === "quartz") {
    // The page itself: Quartz renders the note into it, and GitHub Pages allows cross-origin reads.
    const url = wikiUrl(wiki, ref.split("#")[0]);
    return url ? { url, html: true } : null;
  }
  // A bare host only, so the address cannot be pointed somewhere else with a path, a fragment or a user part.
  if (!wiki.contentHost || !wiki.siteId || !/^[a-z0-9.-]+(:\d+)?$/i.test(wiki.contentHost)) return null;
  const path = ref.split("#")[0];
  const url = webUrl(`https://${wiki.contentHost}/access/${encodeURIComponent(wiki.siteId)}/${path.split("/").map(encodeURIComponent).join("/")}.md`)?.href;
  return url ? { url, html: false } : null;
}

const excerpts = new Map<string, Promise<string | null>>();

/** The opening paragraph of a wiki note, as plain text. Null when it has none; rejects when the note cannot be read. */
export function wikiExcerpt(wiki: WikiIntegration, ref: string): Promise<string | null> {
  const src = noteSource(wiki, ref);
  if (!src) return Promise.resolve(null);
  const { url, html } = src;
  let p = excerpts.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`The wiki answered ${r.status}.`);
        return r.text();
      })
      .then((text) => (html ? pageParagraph(text) : firstParagraph(text)));
    // A failed read is not kept, so selecting the event again tries again.
    p.catch(() => excerpts.delete(url));
    excerpts.set(url, p);
  }
  return p;
}

/** A Quartz page: the note is the page's <article>; the rest is navigation. */
function pageParagraph(page: string): string | null {
  const doc = new DOMParser().parseFromString(page, "text/html");
  const article = doc.querySelector("article");
  return article ? opening(article) : null;
}

function firstParagraph(note: string): string | null {
  // Notes mix Markdown and raw HTML. Parse into an inert document and read text only.
  const body = note.replace(/%%[\s\S]*?%%/g, "").replace(/^---\n[\s\S]*?\n---\n/, "");
  return opening(new DOMParser().parseFromString(body, "text/html").body);
}

/** The first real paragraph under `root`, as text, at most about 420 characters. */
function opening(root: Element): string | null {
  root.querySelectorAll(".wiki-infobox, script, style, h1, h2, h3, h4").forEach((n) => n.remove());
  const paragraphs = [...root.querySelectorAll("p")].map((p) => p.textContent?.trim() ?? "");
  const text =
    paragraphs.find((p) => p.length > 60) ??
    (root.textContent ?? "")
      .split(/\n\s*\n/)
      .map((s) => s.replace(/[#*_`>[\]]/g, "").trim())
      .find((s) => s.length > 60);
  if (!text) return null;
  return text.length > 420 ? `${text.slice(0, 420).replace(/\s+\S*$/, "")}…` : text;
}

/** The largest year (either side of 0) the globe reads from its address. */
export const GLOBE_MAX_YEAR = 1_000_000;

/** The globe embed's address for an event: its own parameters plus the year. */
export function globeUrl(r: Resolved, e: REvent): string | null {
  const g = r.doc.integrations?.globe;
  const ref: GlobeRef | undefined = e.ev.globe;
  if (!g || !ref) return null;
  const url = webUrl(g.baseUrl);
  if (!url) return null;
  for (const [k, v] of Object.entries(g.params ?? {})) url.searchParams.set(k, v);
  for (const [k, v] of Object.entries(ref)) {
    if (k === "year" || v === undefined) continue;
    url.searchParams.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  let year = ref.year;
  if (year === undefined) {
    const cal = r.set.cals.get(g.year?.calendar ?? "") ?? r.set.defaultCal;
    const { n, side } = cal.yearNumber(cal.yearOf(e.start));
    year = side === "after" ? n : g.year?.before === "astronomical" && !cal.zeroYear ? 1 - n : -n;
  }
  // The globe ignores years beyond this, so none is sent rather than a value it would drop.
  // A year already in the base address is dropped too.
  if (Math.abs(year) <= GLOBE_MAX_YEAR) url.searchParams.set("year", String(year));
  else url.searchParams.delete("year");
  return url.href;
}

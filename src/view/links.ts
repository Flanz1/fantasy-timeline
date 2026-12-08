// Addresses and content on the two sites a timeline links to: the wiki
// (Obsidian Publish) and the globe embed.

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

/** "Folder/Note name#Heading" → the note's page on the wiki. Null when the wiki's address is not a web address. */
export function wikiUrl(wiki: WikiIntegration, ref: string): string | null {
  if (!webUrl(wiki.baseUrl)) return null;
  const [path, heading] = ref.split("#");
  const page = path
    .split("/")
    .map((seg) => encodeURIComponent(seg).replace(/%20/g, "+"))
    .join("/");
  return `${wiki.baseUrl.replace(/\/$/, "")}/${page}${heading ? `#${encodeURIComponent(heading).replace(/%20/g, "+")}` : ""}`;
}

const excerpts = new Map<string, Promise<string | null>>();

/** The opening paragraph of a wiki note, as plain text. Null when it has none; rejects when the note cannot be read. */
export function wikiExcerpt(wiki: WikiIntegration, ref: string): Promise<string | null> {
  // A bare host only, so the address cannot be pointed somewhere else with a path, a fragment or a user part.
  if (!wiki.contentHost || !wiki.siteId || !/^[a-z0-9.-]+(:\d+)?$/i.test(wiki.contentHost)) return Promise.resolve(null);
  const path = ref.split("#")[0];
  const url = webUrl(`https://${wiki.contentHost}/access/${encodeURIComponent(wiki.siteId)}/${path.split("/").map(encodeURIComponent).join("/")}.md`)?.href;
  if (!url) return Promise.resolve(null);
  let p = excerpts.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`The wiki answered ${r.status}.`);
        return r.text();
      })
      .then((text) => firstParagraph(text));
    // A failed read is not kept, so selecting the event again tries again.
    p.catch(() => excerpts.delete(url));
    excerpts.set(url, p);
  }
  return p;
}

function firstParagraph(note: string): string | null {
  // Notes mix Markdown and raw HTML. Parse into an inert document and read text only.
  const body = note.replace(/%%[\s\S]*?%%/g, "").replace(/^---\n[\s\S]*?\n---\n/, "");
  const doc = new DOMParser().parseFromString(body, "text/html");
  doc.querySelectorAll(".wiki-infobox, script, style, h1, h2, h3, h4").forEach((n) => n.remove());
  const paragraphs = [...doc.querySelectorAll("p")].map((p) => p.textContent?.trim() ?? "");
  const text =
    paragraphs.find((p) => p.length > 60) ??
    (doc.body.textContent ?? "")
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
    year = side === "after" ? n : g.year?.before === "astronomical" ? 1 - n : -n;
  }
  // The globe ignores years beyond this, so none is sent rather than a value it would drop.
  // A year already in the base address is dropped too.
  if (Math.abs(year) <= GLOBE_MAX_YEAR) url.searchParams.set("year", String(year));
  else url.searchParams.delete("year");
  return url.href;
}

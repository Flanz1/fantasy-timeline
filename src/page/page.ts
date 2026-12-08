// What the page shows: the save-state type, which timeline the address names, and the copy the site was built with.

import { SLUG } from "../core/access";
import type { TimelineDoc } from "../core/types";
import { params } from "./env";

/** sample: untouched. saved / failed: where the last change went. unsaved, saving: online only. none: nothing to say (a reader). */
export type SaveState = "sample" | "saved" | "failed" | "unsaved" | "saving" | "none";

/** The timeline this page is for: ?t=<id>, or the <id> of /v/<id>/. Null: whichever comes first. */
export function pageTimelineId(): string | null {
  const t = params.get("t");
  if (t && SLUG.test(t)) return t;
  const m = /\/v\/([a-z0-9][a-z0-9-]{0,63})\/(?:index\.html)?$/.exec(location.pathname);
  return m ? m[1] : null;
}

/** The copy the site was built with (scripts/generate-pages.mjs), or null: no such timeline, or a build without any. */
export async function published(id: string | null): Promise<TimelineDoc | null> {
  try {
    let which = id;
    if (!which) {
      const list = (await (await fetch(new URL("timelines/index.json", document.baseURI), { cache: "no-cache" })).json()) as { id?: unknown }[];
      const first = Array.isArray(list) ? list[0]?.id : null;
      which = typeof first === "string" && SLUG.test(first) ? first : null;
    }
    if (!which) return null;
    const r = await fetch(new URL(`timelines/${which}.json`, document.baseURI), { cache: "no-cache" });
    if (!r.ok) return null;
    const found = (await r.json()) as TimelineDoc;
    // Only a document shaped like a timeline; one with no usable calendar still shows, empty, with its issue.
    if (!found || !Array.isArray(found.calendars) || !Array.isArray(found.events)) return null;
    return found;
  } catch {
    return null;
  }
}

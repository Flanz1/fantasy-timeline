// Unsaved work kept in this browser: the draft record, its storage keys, and reading and clearing it.

import { resolveDoc } from "../core/model";
import type { TimelineDoc } from "../core/types";

// Unsaved work, kept in this browser. The demo keeps the whole timeline; online it is a draft on top of the saved
// version `base`, so a save can tell when someone else saved in between.
export interface Draft {
  base: string | null;
  doc: TimelineDoc;
}
export const demoKey = (id: string | null) => (id ? `fantasy-timeline:demo:${id}` : "fantasy-timeline:demo");
export const draftKey = (id: string) => `fantasy-timeline:draft:${id}`;

export function readDraft(id: string): Draft | null {
  try {
    const raw = localStorage.getItem(draftKey(id));
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    if (!resolveDoc(d.doc).usable) return null;
    return { base: typeof d.base === "string" ? d.base : null, doc: d.doc };
  } catch {
    // A draft that no longer loads is ignored.
    return null;
  }
}

export function clearDraft(id: string): void {
  try {
    localStorage.removeItem(draftKey(id));
  } catch {
    // Nothing was stored, so there is nothing to remove.
  }
}

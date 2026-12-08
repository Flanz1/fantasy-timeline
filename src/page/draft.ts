// Unsaved work kept in this browser: the draft record, its storage keys, and reading and clearing it.

import { resolveDoc } from "../core/model";
import { tryStorage } from "../core/storage";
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
  // A draft that no longer loads is ignored.
  return tryStorage(() => {
    const raw = localStorage.getItem(draftKey(id));
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    if (!resolveDoc(d.doc).usable) return null;
    return { base: typeof d.base === "string" ? d.base : null, doc: d.doc };
  }, null);
}

export function clearDraft(id: string): void {
  // If storage fails, nothing was stored, so there is nothing to remove.
  tryStorage(() => localStorage.removeItem(draftKey(id)), undefined);
}

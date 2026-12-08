// The one way the page swaps the whole document for another (Discard my changes, opening the newest saved copy, loading a
// draft, Reset to the sample). The undo history and the "unsaved" flag go with it, together, so Undo can never bring
// back a document that was swapped out. Single edits (and Import, which can be undone) go through the editor instead.

import type { TimelineDoc } from "../core/types";
import type { DocumentState } from "./document";

export interface SwapParts {
  state: Pick<DocumentState, "replaceDoc" | "markUnsaved" | "markSaved">;
  /** `reset` forgets the undo and redo history. */
  editor: { reset(): void };
  view: { select(sel: null): void; setDoc(doc: TimelineDoc, opts?: { keepView?: boolean }): void };
}

export interface SwapOptions {
  /** The new document has changes that were not saved to the repository (a draft). Default: it has none. */
  unsaved?: boolean;
  /** Start from the document's own view, and clear the selection (a discard). */
  fresh?: boolean;
}

/** Shows `next` instead of the current document, with an empty undo history and the given unsaved flag. */
export function replaceDoc(parts: SwapParts, next: TimelineDoc, opts: SwapOptions = {}): void {
  parts.state.replaceDoc(next);
  if (opts.unsaved) parts.state.markUnsaved();
  else parts.state.markSaved();
  parts.editor.reset();
  if (opts.fresh) {
    parts.view.select(null);
    parts.view.setDoc(next, { keepView: false });
  } else parts.view.setDoc(next);
}

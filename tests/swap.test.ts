import { describe, expect, it } from "vitest";
import type { TimelineDoc } from "../src/core/types";
import { Editor } from "../src/edit/editor";
import { DocumentState } from "../src/page/document";
import { replaceDoc } from "../src/page/swap";

const fixture = (id: string, title = id): TimelineDoc => ({ id, title, calendars: [], events: [] }) as unknown as TimelineDoc;

/** A page with a real editor and document state, and a view that only records what it was shown. */
function page(start: TimelineDoc) {
  const state = new DocumentState(start, start.id);
  const shown: TimelineDoc[] = [];
  const view = { select: () => {}, setDoc: (d: TimelineDoc) => void shown.push(d) };
  const editor: Editor = new Editor({
    view: {} as never,
    panel: {} as never,
    getDoc: () => state.doc,
    setDoc: (d: TimelineDoc) => {
      state.replaceDoc(d);
      state.markUnsaved();
    },
    onValidity: () => {},
    onHistory: () => {},
    toast: () => {},
    askText: async () => null,
  } as never);
  return { state, editor, view, shown, parts: { state, editor, view } };
}

describe("replaceDoc (the page-level swap)", () => {
  it("swaps the document, clears the unsaved flag and forgets undo and redo together", () => {
    const p = page(fixture("a"));
    p.editor.commit(fixture("a", "edited"));
    expect([p.state.dirty, p.editor.canUndo]).toEqual([true, true]);
    const latest = fixture("a", "latest");
    replaceDoc(p.parts, latest, { fresh: true });
    expect(p.state.doc).toBe(latest);
    expect([p.state.dirty, p.editor.canUndo, p.editor.canRedo]).toEqual([false, false, false]);
    expect(p.shown).toEqual([latest]);
  });

  it("after a discard, Undo does nothing", () => {
    const original = fixture("a", "saved");
    const p = page(original);
    p.editor.commit(fixture("a", "edited"));
    replaceDoc(p.parts, original, { fresh: true });
    p.editor.undo();
    expect(p.state.doc).toBe(original);
  });

  it("a draft arrives as unsaved, with no history", () => {
    const p = page(fixture("a"));
    p.editor.commit(fixture("a", "x"));
    const draft = fixture("a", "draft");
    replaceDoc(p.parts, draft, { unsaved: true });
    expect([p.state.doc, p.state.dirty, p.editor.canUndo]).toEqual([draft, true, false]);
  });

  it("redo is forgotten too", () => {
    const p = page(fixture("a"));
    p.editor.commit(fixture("a", "x"));
    p.editor.undo();
    expect(p.editor.canRedo).toBe(true);
    replaceDoc(p.parts, fixture("a", "y"));
    expect(p.editor.canRedo).toBe(false);
  });
});

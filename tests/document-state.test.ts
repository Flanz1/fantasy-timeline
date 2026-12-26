import { describe, expect, it } from "vitest";
import type { TimelineDoc } from "../src/core/types";
import { DocumentState } from "../src/page/document";

const fixture = (id: string): TimelineDoc => ({ id, title: id, calendars: [], events: [] }) as unknown as TimelineDoc;

describe("DocumentState", () => {
  it("starts on the given document, idle, with nothing saved", () => {
    const d = fixture("a");
    const s = new DocumentState(d, "a");
    expect(s.doc).toBe(d);
    expect([s.editing, s.pageId, s.base, s.baseId, s.dirty, s.saving, s.missingShown]).toEqual([false, "a", null, "a", false, false, false]);
  });

  it("edit mode switches on and off", () => {
    const s = new DocumentState(fixture("a"), "a");
    s.setEditing(true);
    expect(s.editing).toBe(true);
    s.setEditing(false);
    expect(s.editing).toBe(false);
  });

  it("replacing the document does not touch the save progress", () => {
    const s = new DocumentState(fixture("a"), "a");
    s.openedVersion("v1", false);
    const next = fixture("a");
    s.replaceDoc(next);
    expect(s.doc).toBe(next);
    expect([s.base, s.dirty, s.pageId]).toEqual(["v1", false, "a"]);
  });

  it("a change online marks the document unsaved", () => {
    const s = new DocumentState(fixture("a"), "a");
    s.markUnsaved();
    expect(s.dirty).toBe(true);
  });

  it("marking saved clears the unsaved flag", () => {
    const s = new DocumentState(fixture("a"), "a");
    s.markUnsaved();
    s.markSaved();
    expect(s.dirty).toBe(false);
  });

  it("remembers the version the changes started from, when it has the document", () => {
    const s = new DocumentState(fixture("a"), "a");
    expect(s.started).toBeNull();
    const v = fixture("a");
    s.noteStarted(v);
    expect(s.started).toBe(v);
  });

  it("opening a version pairs the base with the page's timeline and takes dirty from the draft", () => {
    const s = new DocumentState(fixture("a"), "a");
    s.markUnsaved();
    s.openedVersion("v1", false);
    expect([s.base, s.baseId, s.dirty]).toEqual(["v1", "a", false]);
    s.openedVersion("old", true);
    expect([s.base, s.baseId, s.dirty]).toEqual(["old", "a", true]);
    s.openedVersion(null, false);
    expect([s.base, s.dirty]).toEqual([null, false]);
  });

  it("switching from an address that names no timeline moves the page, and the next opened version belongs to it", () => {
    const s = new DocumentState(fixture("sample"), "missing");
    s.switchPage("sample");
    expect(s.pageId).toBe("sample");
    expect(s.baseId).toBe("missing");
    s.openedVersion("v1", false);
    expect(s.baseId).toBe("sample");
  });

  it("a save is in progress between begin and end", () => {
    const s = new DocumentState(fixture("a"), "a");
    s.beginSave();
    expect(s.saving).toBe(true);
    s.endSave();
    expect(s.saving).toBe(false);
  });

  it("a saved version sets base and its timeline together, and leaves the page where it was", () => {
    const s = new DocumentState(fixture("a"), "a");
    s.savedVersion("v2", "b");
    expect([s.base, s.baseId, s.pageId]).toEqual(["v2", "b", "a"]);
    s.switchPage("b");
    expect(s.pageId).toBe("b");
  });

  it("a save that saw no change in the meantime leaves nothing unsaved", () => {
    const sent = fixture("a");
    const s = new DocumentState(sent, "a");
    s.markUnsaved();
    expect(s.settleSave(sent)).toBe(false);
    expect(s.dirty).toBe(false);
  });

  it("a document changed while the save was on its way stays unsaved", () => {
    const sent = fixture("a");
    const s = new DocumentState(sent, "a");
    s.beginSave();
    s.replaceDoc(fixture("a"));
    expect(s.settleSave(sent)).toBe(true);
    expect(s.dirty).toBe(true);
  });

  it("an undo back to the very document that was sent counts as unchanged", () => {
    const sent = fixture("a");
    const s = new DocumentState(sent, "a");
    s.replaceDoc(fixture("a"));
    s.replaceDoc(sent);
    expect(s.settleSave(sent)).toBe(false);
  });

  it("notes that the missing-timeline banner was shown", () => {
    const s = new DocumentState(fixture("a"), "a");
    s.noteMissingShown();
    expect(s.missingShown).toBe(true);
  });
});

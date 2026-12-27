// Edit-mode drags against a fake page: what reaches the document, the unsaved mark and the undo history.

import { describe, expect, it } from "vitest";
import type { Precision } from "../src/core/calendar";
import { resolveDoc, type Resolved } from "../src/core/model";
import type { TimelineDoc } from "../src/core/types";
import { Editor, type EditorHost } from "../src/edit/editor";
import type { Hit } from "../src/view/types";
import inara from "../content/timelines/inara.timeline.json";

const base = (): TimelineDoc => ({
  ...(inara as unknown as TimelineDoc),
  events: [{ id: "a", name: "A", start: "900PA", end: "910PA" }],
  eras: [],
});

/** A page where x is a year: x 0 or less is not a date. Counts what the real page would save. */
function setup(dates: { start: string; end: string } = { start: "900PA", end: "910PA" }, unit: Precision = "year") {
  let doc = base();
  doc.events[0] = { ...doc.events[0], ...dates };
  let resolved: Resolved = resolveDoc(doc);
  const sets: { transient: boolean }[] = [];
  const validity: (string | null)[] = [];
  let selection: { type: "event"; id: string } | null = null;
  const view = {
    get resolved() {
      return resolved;
    },
    get selection() {
      return selection;
    },
    select: (s: typeof selection) => void (selection = s),
    dateAt: (x: number) => (x <= 0 ? "not a date" : `${x}PA`),
    xToDay: (x: number) => x * 400,
    snapUnit: () => unit,
    trackAt: () => null,
  };
  const host = {
    view,
    panel: { querySelector: () => null },
    getDoc: () => doc,
    setDoc(next: TimelineDoc, transient: boolean) {
      doc = next;
      resolved = resolveDoc(doc);
      sets.push({ transient });
    },
    onHistory() {},
    onValidity: () => void validity.push(editor.blocker()),
    toast() {},
    askText: async () => null,
  } as unknown as EditorHost;
  const editor = new Editor(host);
  const grab = (edge?: "start" | "end") => editor.down({ type: "event", id: "a", edge } as Hit, 905, 0, { shiftKey: false } as PointerEvent)!;
  /** Unsaved = some non-transient setDoc happened. */
  const saved = () => sets.some((s) => !s.transient);
  return { editor, validity, view, grab, getDoc: () => doc, saved, sets };
}

describe("resizing an event", () => {
  it("a drop on a valid date saves one change that undo reverses", () => {
    const t = setup();
    const g = t.grab("end");
    g.move(920, 0);
    expect(t.saved()).toBe(false);
    g.up(920, 0, true);
    expect(t.getDoc().events[0].end).toBe("920PA");
    expect(t.saved()).toBe(true);
    t.editor.undo();
    expect(t.getDoc().events[0].end).toBe("910PA");
  });

  it("a drop with no valid date puts the original back without a save or an undo step", () => {
    const t = setup();
    const before = t.getDoc();
    const g = t.grab("end");
    g.move(-5, 0);
    g.up(-5, 0, true);
    expect(t.getDoc()).toBe(before);
    expect(t.saved()).toBe(false);
    expect(t.editor.canUndo).toBe(false);
  });

  it("a cancelled drag after valid moves puts the original back without a save or an undo step", () => {
    const t = setup();
    const before = t.getDoc();
    const g = t.grab("end");
    g.move(930, 0);
    expect(t.getDoc().events[0].end).toBe("930PA");
    g.cancel();
    expect(t.getDoc()).toBe(before);
    expect(t.saved()).toBe(false);
    expect(t.editor.canUndo).toBe(false);
  });
});

describe("moving an event", () => {
  it("a cancelled drag reverts and leaves no history, so the next change is its own undo step", () => {
    const t = setup();
    const before = t.getDoc();
    const g = t.grab();
    g.move(915, 0);
    expect(t.getDoc().events[0].start).not.toBe("900PA");
    g.cancel();
    expect(t.getDoc()).toBe(before);
    expect(t.saved()).toBe(false);
    expect(t.editor.canUndo).toBe(false);

    const g2 = t.grab();
    g2.move(906, 0);
    g2.up(906, 0, true);
    expect(t.editor.canUndo).toBe(true);
    t.editor.undo();
    expect(t.getDoc()).toBe(before);
    expect(t.editor.canUndo).toBe(false);
  });

  it("keeps the length of a period with year-only dates when it moves by days", () => {
    // x is a year of 400 days, so a day is 1/400.
    const drag = (dates: { start: string; end: string }, days: number) => {
      const t = setup(dates, "day");
      const length = () => t.view.resolved.events[0].end - t.view.resolved.events[0].start;
      const before = length();
      t.grab().up(905 + days / 400, 0, true);
      expect(t.view.resolved.issues.filter((i) => i.severity === "error")).toEqual([]);
      expect(length()).toBe(before);
      return t.getDoc().events[0];
    };
    expect(drag({ start: "900PA", end: "910PA" }, 3)).toMatchObject({ start: "900-1-4PA", end: "911-1-3PA" });
    expect(drag({ start: "903-6-1PA", end: "903PA" }, 1)).toMatchObject({ start: "903-6-2PA", end: "904-1-1PA" });
  });

  it("cancelling before anything moved changes nothing", () => {
    const t = setup();
    t.grab().cancel();
    expect(t.sets).toEqual([]);
  });
});

describe("Save blocker", () => {
  // The Name input sets nameInvalid when it is emptied (it needs a DOM); the transitions after that are what is tested here.
  const cleared = (t: ReturnType<typeof setup>) => void ((t.editor as unknown as { nameInvalid: boolean }).nameInvalid = true);

  it("is off for a named document and on while a Name is cleared", () => {
    const t = setup();
    expect(t.editor.blocker()).toBeNull();
    cleared(t);
    expect(t.editor.blocker()).toMatch(/needs a name/);
  });

  it("is lifted, with a notice, when the selection moves on and the form is rebuilt", () => {
    const t = setup();
    cleared(t);
    t.view.select(null);
    expect(t.editor.render()).toBe(false);
    expect(t.editor.blocker()).toBeNull();
    expect(t.validity).toEqual([null]);
  });

  it("is lifted, with a notice, by clearInvalid (leaving edit mode) and by reset", () => {
    const t = setup();
    cleared(t);
    t.editor.clearInvalid();
    expect(t.validity).toEqual([null]);
    cleared(t);
    t.editor.reset();
    expect(t.editor.blocker()).toBeNull();
    expect(t.validity).toEqual([null, null]);
  });

  it("stays on while the document has a blank name", () => {
    const t = setup();
    t.editor.commit({ ...t.getDoc(), events: [{ id: "a", name: " ", start: "900PA" }] });
    expect(t.editor.blocker()).not.toBeNull();
  });
});

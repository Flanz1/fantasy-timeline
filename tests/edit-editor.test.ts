// Edit mode's document changes against a fake page: adding events and eras, deleting, keyboard shortcuts, form patches
// and moving between tracks. Drags that resize or are cancelled are in tests/edit-gestures.test.ts.

import { describe, expect, it } from "vitest";
import { NO_FILTER, type Filter } from "../src/core/filter";
import { resolveDoc, type Resolved } from "../src/core/model";
import type { TimelineDoc } from "../src/core/types";
import { Editor, type EditorHost } from "../src/edit/editor";
import type { Hit, Selection } from "../src/view/types";
import inara from "../content/timelines/inara.timeline.json";

const base = (): TimelineDoc => ({
  ...(inara as unknown as TimelineDoc),
  tracks: [
    { id: "a", name: "Alpha" },
    { id: "b", name: "Beta" },
  ],
  events: [{ id: "war", name: "War", start: "900PA", end: "910PA", track: "a" }],
  eras: [{ id: "age", name: "An age", band: "ages", start: "900PA", end: "950PA" }],
});

/** A page 1000 px wide where x is a year and y below 100 is track "a", below 200 track "b", lower still no track. */
function setup() {
  let doc = base();
  let resolved: Resolved = resolveDoc(doc);
  let selection: Selection = null;
  /** What the focused field of the form does when the focus leaves it (its change event). */
  let onBlur: (() => void) | null = null;
  const toasts: { message: string; undo?: () => void }[] = [];
  let filter: Filter = NO_FILTER;
  const view = {
    get resolved() {
      return resolved;
    },
    get selection() {
      return selection;
    },
    get filter() {
      return filter;
    },
    canvas: { clientWidth: 1000 },
    select: (s: Selection) => void (selection = s),
    dateAt: (x: number) => `${Math.round(x)}PA`,
    xToDay: (x: number) => x * 400,
    snapUnit: () => "year" as const,
    trackAt: (y: number) => (y < 100 ? "a" : y < 200 ? "b" : null),
  };
  const host = {
    view,
    panel: {
      querySelector: (q: string) => {
        const run = onBlur;
        return q === ":focus" && run ? { blur: () => ((onBlur = null), run()) } : null;
      },
    },
    getDoc: () => doc,
    setDoc(next: TimelineDoc) {
      doc = next;
      resolved = resolveDoc(doc);
    },
    onHistory() {},
    onValidity() {},
    toast: (message: string, undo?: () => void) => void toasts.push({ message, undo }),
    askText: async () => null,
  } as unknown as EditorHost;
  const editor = new Editor(host);
  return {
    editor,
    toasts,
    getDoc: () => doc,
    get selection() {
      return selection;
    },
    select: (s: Selection) => void (selection = s),
    typing: (change: () => void) => void (onBlur = change),
    setFilter: (f: Filter) => void (filter = f),
  };
}

const key = (k: string, mods: Partial<KeyboardEvent> = {}) => ({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, ...mods }) as KeyboardEvent;
const pointer = (shiftKey = false) => ({ shiftKey }) as PointerEvent;

describe("adding by double click", () => {
  it("on a lane adds a named event on that track at that date, selected, as one undo step", () => {
    const t = setup();
    expect(t.editor.dblclick({ type: "lane", track: "b" }, 912)).toBe(true);
    expect(t.getDoc().events.at(-1)).toEqual({ id: "new-event", name: "New event", start: "912PA", track: "b" });
    expect(t.selection).toEqual({ type: "event", id: "new-event" });
    t.editor.undo();
    expect(t.getDoc().events.map((e) => e.id)).toEqual(["war"]);
  });

  it("gives every new item its own id, and leaves the track out on the lane without one", () => {
    const t = setup();
    t.editor.dblclick({ type: "lane", track: null }, 912);
    t.editor.dblclick({ type: "lane", track: null }, 913);
    const added = t.getDoc().events.slice(1);
    expect(added.map((e) => e.id)).toEqual(["new-event", "new-event-2"]);
    expect(added.every((e) => !("track" in e))).toBe(true);
  });

  it("on the era strip adds an era either side of the pointer, in that band", () => {
    const t = setup();
    expect(t.editor.dblclick({ type: "strip", band: "ages" }, 500)).toBe(true);
    // 6% of the 1000 px canvas either side.
    expect(t.getDoc().eras!.at(-1)).toEqual({ id: "new-era", name: "New era", start: "440PA", end: "560PA", band: "ages" });
    expect(t.selection).toEqual({ type: "era", id: "new-era" });
  });

  it("leaves events, eras and the axis to the view", () => {
    const t = setup();
    for (const hit of [{ type: "event", id: "war" }, { type: "era", id: "age" }, { type: "axis" }] as Hit[]) expect(t.editor.dblclick(hit, 500)).toBe(false);
    expect(t.getDoc()).toEqual(base());
    expect(t.editor.canUndo).toBe(false);
  });
});

describe("adding by shift-drag", () => {
  it("draws an event across the dragged stretch, on the lane it started in", () => {
    const t = setup();
    const g = t.editor.down({ type: "lane", track: "b" }, 920, 150, pointer(true))!;
    g.up(905, 150, true);
    expect(t.getDoc().events.at(-1)).toEqual({ id: "new-event", name: "New event", start: "905PA", end: "920PA", track: "b" });
  });

  it("draws an era when it starts in the strip, even on top of an era", () => {
    const t = setup();
    const g = t.editor.down({ type: "era", id: "age", band: "ages" }, 901, 10, pointer(true))!;
    g.up(940, 10, true);
    expect(t.getDoc().eras!.at(-1)).toEqual({ id: "new-era", name: "New era", start: "901PA", end: "940PA", band: "ages" });
  });

  it("adds nothing for a click without a drag, or for a drag that stays within one date", () => {
    const t = setup();
    t.editor.down({ type: "lane", track: "a" }, 905, 50, pointer(true))!.up(905, 50, false);
    expect(t.getDoc().events).toHaveLength(1);
    t.editor.down({ type: "lane", track: "a" }, 905, 50, pointer(true))!.up(905.2, 50, true);
    expect(t.getDoc().events.at(-1)).toEqual({ id: "new-event", name: "New event", start: "905PA", track: "a" });
  });

  it("does nothing on the axis", () => {
    const t = setup();
    expect(t.editor.down({ type: "axis" }, 905, 590, pointer(true))).toBeNull();
  });
});

describe("moving", () => {
  it("shifts an event's dates and takes the track of the lane it is dropped in", () => {
    const t = setup();
    const g = t.editor.down({ type: "event", id: "war" }, 905, 50, pointer())!;
    expect(t.selection).toEqual({ type: "event", id: "war" });
    g.move(906, 150);
    g.up(907, 150, true);
    expect(t.getDoc().events[0]).toEqual({ id: "war", name: "War", start: "902PA", end: "912PA", track: "b" });
    t.editor.undo();
    expect(t.getDoc().events[0]).toEqual(base().events[0]);
  });

  it("drops the track when the event lands in the lane without one", () => {
    const t = setup();
    t.editor.down({ type: "event", id: "war" }, 905, 50, pointer())!.up(905, 250, true);
    expect(t.getDoc().events[0]).not.toHaveProperty("track");
  });

  it("shifts both ends of an era", () => {
    const t = setup();
    t.editor.down({ type: "era", id: "age" }, 920, 10, pointer())!.up(930, 10, true);
    expect(t.getDoc().eras![0]).toMatchObject({ start: "910PA", end: "960PA" });
  });

  it("does not take the drag on empty space, so the view pans", () => {
    const t = setup();
    expect(t.editor.down({ type: "lane", track: "a" }, 905, 50, pointer())).toBeNull();
    expect(t.editor.down({ type: "strip", band: "ages" }, 905, 10, pointer())).toBeNull();
  });
});

describe("deleting", () => {
  it("deletes the selected event with Delete, saying so with a way back", () => {
    const t = setup();
    t.select({ type: "event", id: "war" });
    expect(t.editor.key(key("Delete"))).toBe(true);
    expect(t.getDoc().events).toEqual([]);
    expect(t.selection).toBeNull();
    expect(t.toasts.map((x) => x.message)).toEqual(["Event deleted"]);
    t.toasts[0].undo!();
    expect(t.getDoc().events).toEqual(base().events);
  });

  it("deletes the selected era with Backspace", () => {
    const t = setup();
    t.select({ type: "era", id: "age" });
    expect(t.editor.key(key("Backspace"))).toBe(true);
    expect(t.getDoc().eras).toEqual([]);
    expect(t.toasts.map((x) => x.message)).toEqual(["Era deleted"]);
  });

  it("leaves Delete to the page when nothing is selected", () => {
    const t = setup();
    expect(t.editor.key(key("Delete"))).toBe(false);
    expect(t.getDoc()).toEqual(base());
  });
});

describe("undo and redo keys", () => {
  it("Ctrl or Cmd+Z undoes; with Shift, or Ctrl+Y, redoes", () => {
    const t = setup();
    t.editor.dblclick({ type: "lane", track: "a" }, 905);
    const added = t.getDoc();
    expect(t.editor.key(key("z", { ctrlKey: true }))).toBe(true);
    expect(t.getDoc().events).toHaveLength(1);
    expect(t.editor.key(key("Z", { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(t.getDoc()).toBe(added);
    t.editor.key(key("z", { metaKey: true }));
    expect(t.editor.key(key("y", { ctrlKey: true }))).toBe(true);
    expect(t.getDoc()).toBe(added);
  });

  it("leaves other keys to the view", () => {
    const t = setup();
    for (const k of [key("z"), key("y"), key("ArrowLeft"), key("Escape")]) expect(t.editor.key(k)).toBe(false);
  });
});

describe("patch (what the form sends)", () => {
  it("sets values and drops empty ones, as one undo step", () => {
    const t = setup();
    t.select({ type: "event", id: "war" });
    t.editor.patch({ description: "Long and costly", track: "", importance: 4, ongoing: false });
    expect(t.getDoc().events[0]).toEqual({ id: "war", name: "War", start: "900PA", end: "910PA", description: "Long and costly", importance: 4 });
    t.editor.undo();
    expect(t.getDoc().events[0]).toEqual(base().events[0]);
  });

  it("gives a new item an id from its first real name, keeping the selection on it", () => {
    const t = setup();
    t.editor.dblclick({ type: "lane", track: "a" }, 905);
    t.editor.patch({ name: "War" }, true); // "war" is taken
    expect(t.getDoc().events.map((e) => e.id)).toEqual(["war", "war-2"]);
    expect(t.selection).toEqual({ type: "event", id: "war-2" });
  });

  it("keeps an id that was already chosen, and a placeholder while the name is blank", () => {
    const t = setup();
    t.select({ type: "event", id: "war" });
    t.editor.patch({ name: "The Great War" }, true);
    expect(t.getDoc().events[0].id).toBe("war");
    t.editor.dblclick({ type: "strip", band: "ages" }, 500);
    t.editor.patch({ name: "   " }, true);
    expect(t.getDoc().eras!.map((e) => e.id)).toEqual(["age", "new-era"]);
    t.editor.patch({ name: "Age of Ash" });
    expect(t.getDoc().eras!.map((e) => e.id)).toEqual(["age", "new-era"]);
  });

  it("does nothing without a selection", () => {
    const t = setup();
    t.editor.patch({ name: "x" });
    expect(t.getDoc()).toEqual(base());
    expect(t.editor.canUndo).toBe(false);
  });
});

describe("addEventInView", () => {
  it("adds at the middle of the screen, on the first track the filter shows", () => {
    const t = setup();
    t.setFilter({ tracks: new Set(["a"]), categories: new Set() });
    t.editor.addEventInView();
    expect(t.getDoc().events.at(-1)).toMatchObject({ start: "500PA", track: "b" });
  });

  it("goes on no track when every track is hidden but that lane shows, and on the first track when it is hidden too", () => {
    const t = setup();
    t.setFilter({ tracks: new Set(["a", "b"]), categories: new Set() });
    t.editor.addEventInView();
    expect(t.getDoc().events.at(-1)).not.toHaveProperty("track");
    t.setFilter({ tracks: new Set(["a", "b", ""]), categories: new Set() });
    t.editor.addEventInView();
    expect(t.getDoc().events.at(-1)).toMatchObject({ track: "a" });
  });
});

describe("reset", () => {
  it("forgets undo and redo", () => {
    const t = setup();
    t.editor.dblclick({ type: "lane", track: "a" }, 905);
    t.editor.dblclick({ type: "lane", track: "a" }, 906);
    t.editor.undo();
    expect([t.editor.canUndo, t.editor.canRedo]).toEqual([true, true]);
    t.editor.reset();
    expect([t.editor.canUndo, t.editor.canRedo]).toEqual([false, false]);
  });
});

describe("undo and redo with something selected", () => {
  it("drop the selection when its item is gone, so Delete does nothing and redo survives", () => {
    const t = setup();
    t.editor.dblclick({ type: "lane", track: "b" }, 912);
    t.editor.undo();
    expect(t.selection).toBeNull();
    t.editor.key(key("Delete"));
    expect(t.toasts).toEqual([]);
    expect(t.editor.canRedo).toBe(true);
    t.editor.redo();
    expect(t.getDoc().events.map((e) => e.id)).toEqual(["war", "new-event"]);
  });

  it("keep it when the item is still there", () => {
    const t = setup();
    t.select({ type: "event", id: "war" });
    t.editor.patch({ name: "Peace" });
    t.editor.undo();
    expect(t.selection).toEqual({ type: "event", id: "war" });
    t.editor.redo();
    expect(t.selection).toEqual({ type: "event", id: "war" });
  });

  it("Delete on an item the document no longer has changes nothing", () => {
    const t = setup();
    const before = t.getDoc();
    t.select({ type: "event", id: "gone" });
    t.editor.key(key("Delete"));
    expect(t.getDoc()).toBe(before);
    expect(t.toasts).toEqual([]);
    expect(t.editor.canUndo).toBe(false);
  });
});

describe("pressing the canvas while a form field has the focus", () => {
  it("applies what was typed to the item it was typed for, then selects the pressed one", () => {
    const t = setup();
    t.select({ type: "event", id: "war" });
    t.typing(() => t.editor.patch({ name: "Long war" }, true));
    t.editor.down({ type: "era", id: "age" } as Hit, 920, 0, pointer());
    expect(t.getDoc().events[0].name).toBe("Long war");
    expect(t.getDoc().eras![0].name).toBe("An age");
    expect(t.selection).toEqual({ type: "era", id: "age" });
  });

  it("applies it before a press on an empty lane too", () => {
    const t = setup();
    t.select({ type: "event", id: "war" });
    t.typing(() => t.editor.patch({ summary: "It was long." }));
    expect(t.editor.down({ type: "lane", track: "b" }, 920, 150, pointer())).toBeNull();
    expect(t.getDoc().events[0].summary).toBe("It was long.");
  });

  it("follows a new item whose id its first name just changed, and drags it with that name", () => {
    const t = setup();
    t.editor.dblclick({ type: "lane", track: "b" }, 912);
    t.typing(() => t.editor.patch({ name: "Siege" }, true));
    const g = t.editor.down({ type: "event", id: "new-event" } as Hit, 912, 150, pointer())!;
    expect(t.selection).toEqual({ type: "event", id: "siege" });
    g.up(915, 150, true);
    expect(t.getDoc().events.at(-1)).toMatchObject({ id: "siege", name: "Siege", start: "915PA" });
  });
});

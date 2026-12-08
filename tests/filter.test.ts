import { describe, expect, it } from "vitest";
import { filterCounts, filterFromLists, filterKeys, isFiltering, legendEntries, matcher, NONE, NO_FILTER, only, prune, toggleOnly } from "../src/core/filter";
import type { TimelineDoc, TimelineEvent } from "../src/core/types";

const ev = (id: string, track?: string, category?: string): TimelineEvent => ({ id, name: id, start: "1", track, category });

const doc: TimelineDoc = {
  version: 1,
  id: "t",
  title: "T",
  calendars: [{ id: "c", name: "C", kind: "fixed", months: [{ days: 10 }] }],
  defaultCalendar: "c",
  tracks: [
    { id: "north", name: "North" },
    { id: "south", name: "South" },
  ],
  categories: [
    { id: "war", name: "War" },
    { id: "faith", name: "Faith" },
  ],
  events: [ev("a", "north", "war"), ev("b", "north", "faith"), ev("c", "south", "war"), ev("d", "south"), ev("e", undefined, "war"), ev("f", "gone", "gone")],
};

const shown = (f: Parameters<typeof matcher>[1]) => doc.events.filter(matcher(doc, f)).map((e) => e.id);

describe("filter", () => {
  it("lists what can be hidden, with a place for events that have no track or category", () => {
    expect(filterKeys(doc)).toEqual({ tracks: ["north", "south", NONE], categories: ["war", "faith", NONE] });
    expect(filterKeys({ ...doc, events: [ev("a", "north", "war")] })).toEqual({ tracks: ["north", "south"], categories: ["war", "faith"] });
  });

  it("shows everything without a filter", () => {
    expect(isFiltering(NO_FILTER)).toBe(false);
    expect(shown(NO_FILTER)).toEqual(["a", "b", "c", "d", "e", "f"]);
  });

  it("hides tracks and categories, and both together", () => {
    expect(shown({ tracks: new Set(["south"]), categories: new Set() })).toEqual(["a", "b", "e", "f"]);
    expect(shown({ tracks: new Set(), categories: new Set(["war"]) })).toEqual(["b", "d", "f"]);
    expect(shown({ tracks: new Set(["south"]), categories: new Set(["war"]) })).toEqual(["b", "f"]);
  });

  it("treats an unknown track or category as none", () => {
    expect(shown({ tracks: new Set([NONE]), categories: new Set() })).toEqual(["a", "b", "c", "d"]);
    expect(shown({ tracks: new Set(), categories: new Set([NONE]) })).toEqual(["a", "b", "c", "e"]);
  });

  it("focuses one entry and brings the rest back the second time", () => {
    const all = filterKeys(doc).tracks;
    const focused = toggleOnly(new Set(), all, "north");
    expect([...focused]).toEqual(["south", NONE]);
    expect(toggleOnly(focused, all, "north").size).toBe(0);
    expect([...toggleOnly(focused, all, "south")]).toEqual(["north", NONE]);
    expect([...only(all, ["north", "south"])]).toEqual([NONE]);
  });

  it("counts each track under the category filter and each category under the track filter", () => {
    const c = filterCounts(doc, { tracks: new Set(["south"]), categories: new Set(["faith"]) });
    expect(c.total).toBe(6);
    expect(c.shown).toBe(3);
    expect(Object.fromEntries(c.tracks)).toEqual({ north: 1, south: 2, [NONE]: 2 });
    expect(Object.fromEntries(c.categories)).toEqual({ war: 2, faith: 1, [NONE]: 1 });
  });

  it("forgets what the document no longer has", () => {
    const f = { tracks: new Set(["south", "removed"]), categories: new Set(["war"]) };
    const pruned = prune(f, doc);
    expect([...pruned.tracks]).toEqual(["south"]);
    expect([...pruned.categories]).toEqual(["war"]);
    const same = { tracks: new Set(["south"]), categories: new Set<string>() };
    expect(prune(same, doc)).toBe(same);
  });

  it("reads the lists of an address as what to show", () => {
    const f = filterFromLists(doc, "north, nowhere", "war");
    expect([...f.tracks]).toEqual(["south", NONE]);
    expect([...f.categories]).toEqual(["faith", NONE]);
    expect(isFiltering(filterFromLists(doc, "nowhere", null))).toBe(false);
    expect(isFiltering(filterFromLists(doc, null, ""))).toBe(false);
  });

  it("lists the colours events are drawn in: own colour, else category, else track", () => {
    const coloured: TimelineDoc = {
      ...doc,
      tracks: [
        { id: "north", name: "North", color: "#111111" },
        { id: "south", name: "South", color: "#222222" },
      ],
      categories: [
        { id: "war", name: "War", color: "#333333" },
        { id: "faith", name: "Faith", color: "#444444" },
        { id: "unused", name: "Unused", color: "#555555" },
      ],
      events: [ev("a", "north", "war"), { ...ev("b", "north", "faith"), color: "#666666" }, ev("c", "south")],
    };
    expect(legendEntries(coloured)).toEqual([
      { group: "categories", key: "war", name: "War", color: "#333333" },
      { group: "tracks", key: "south", name: "South", color: "#222222" },
    ]);
    // A category without a colour falls through to the track; ids that do not exist count as none.
    const fallThrough: TimelineDoc = {
      ...coloured,
      categories: [{ id: "plain", name: "Plain" }],
      events: [ev("a", "north", "plain"), ev("b", "gone", "gone")],
    };
    expect(legendEntries(fallThrough)).toEqual([{ group: "tracks", key: "north", name: "North", color: "#111111" }]);
    expect(legendEntries({ ...coloured, events: [ev("x", "gone", "gone")] })).toEqual([]);
    expect(legendEntries(doc)).toEqual([]);
  });
});

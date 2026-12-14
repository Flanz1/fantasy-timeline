// Search events: which events a query finds, in what order, and how many the filter keeps back.

import { describe, expect, it } from "vitest";
import { matcher, NO_FILTER, only } from "../src/core/filter";
import { resolveDoc } from "../src/core/model";
import type { TimelineEvent } from "../src/core/types";
import { SEARCH_CAP, searchEvents, searchSummary } from "../src/ui/search";
import { docWith } from "./view-harness";

const ev = (id: string, name: string, start: string, more: Partial<TimelineEvent> = {}): TimelineEvent => ({ id, name, start, ...more });
const doc = docWith({
  tracks: [
    { id: "north", name: "North" },
    { id: "south", name: "South" },
  ],
  categories: [{ id: "war", name: "War" }],
  events: [
    ev("late", "The Academy of Visdack is founded in Weisch", "904PA", { track: "north" }),
    ev("early", "Reanport ACADEMY opens", "850PA", { track: "south", category: "war" }),
    ev("same-b", "Academy b", "870PA", { track: "north" }),
    ev("same-a", "Academy a", "870PA", { track: "north" }),
    ev("other", "Battle of Cefran", "915PA", { track: "north", category: "war" }),
  ],
});
const r = resolveDoc(doc);
const all = matcher(doc, NO_FILTER);
const ids = (query: string, shows = all, cap?: number) => searchEvents(r.events, shows, query, cap).hits.map((e) => e.ev.id);

describe("searching event names", () => {
  it("finds a part of a name, whatever the case, in order of time", () => {
    expect(ids("academy")).toEqual(["early", "same-a", "same-b", "late"]);
    expect(ids("VISDACK is")).toEqual(["late"]);
    expect(ids("  cefran ")).toEqual(["other"]);
  });

  it("finds nothing for an empty query, or one no name has", () => {
    expect(searchEvents(r.events, all, "   ")).toEqual({ hits: [], total: 0, hidden: 0 });
    expect(searchEvents(r.events, all, "zzz")).toEqual({ hits: [], total: 0, hidden: 0 });
  });

  it("leaves out what the filter hides, and counts it", () => {
    const northOnly = matcher(doc, { tracks: only(["north", "south"], ["north"]), categories: new Set() });
    const found = searchEvents(r.events, northOnly, "academy");
    expect(found.hits.map((e) => e.ev.id)).toEqual(["same-a", "same-b", "late"]);
    expect([found.total, found.hidden]).toEqual([3, 1]);
    const warOnly = matcher(doc, { tracks: new Set(), categories: only(["war", ""], ["war"]) });
    expect(searchEvents(r.events, warOnly, "visdack")).toEqual({ hits: [], total: 0, hidden: 1 });
  });

  it("shows the first 40 and says how many there are", () => {
    const many = resolveDoc(docWith({ events: Array.from({ length: 55 }, (_, i) => ev(`e${String(i).padStart(2, "0")}`, `Siege ${i}`, `${900 - i}PA`)) }));
    const found = searchEvents(many.events, () => true, "siege");
    expect(SEARCH_CAP).toBe(40);
    expect(found.hits).toHaveLength(40);
    expect(found.total).toBe(55);
    // The earliest come first, so the cut is at the late end.
    expect(found.hits[0].ev.id).toBe("e54");
    expect(searchEvents(many.events, () => true, "siege", 3).hits.map((e) => e.ev.id)).toEqual(["e54", "e53", "e52"]);
  });

  it("sums up what it shows", () => {
    expect(searchSummary(1, 1)).toBe("1 event");
    expect(searchSummary(7, 7)).toBe("7 events");
    expect(searchSummary(40, 112)).toBe("First 40 of 112 events");
  });
});

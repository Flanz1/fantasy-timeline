// The undo history of edit mode, the date shift of a drag, and the name check Save relies on.

import { describe, expect, it } from "vitest";
import { buildCalendars, parseDate, spanOf } from "../src/core/calendar";
import type { TimelineDoc } from "../src/core/types";
import { HISTORY_LIMIT, History } from "../src/edit/history";
import { unnamed } from "../src/edit/names";
import { shiftDate } from "../src/edit/shift";
import inara from "../content/timelines/inara.timeline.json";

describe("History", () => {
  it("starts with nothing to undo or redo", () => {
    const h = new History<string>();
    expect([h.canUndo, h.canRedo]).toEqual([false, false]);
    expect(h.undo("a")).toBeUndefined();
    expect(h.redo("a")).toBeUndefined();
  });

  it("undoes and redoes in order, handing back what to show", () => {
    const h = new History<string>();
    h.push("a"); // a -> b
    h.push("b"); // b -> c
    expect(h.undo("c")).toBe("b");
    expect(h.undo("b")).toBe("a");
    expect(h.canUndo).toBe(false);
    expect(h.redo("a")).toBe("b");
    expect(h.redo("b")).toBe("c");
    expect(h.canRedo).toBe(false);
  });

  it("drops redo when a new change is made", () => {
    const h = new History<string>();
    h.push("a");
    h.undo("b");
    expect(h.canRedo).toBe(true);
    h.push("a");
    expect(h.canRedo).toBe(false);
  });

  it("forgets the oldest entries past the limit", () => {
    const h = new History<number>();
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) h.push(i);
    let last = -1;
    let n = 0;
    for (let cur = -2; ; n++) {
      const prev = h.undo(cur);
      if (prev === undefined) break;
      last = prev;
      cur = prev;
    }
    expect(n).toBe(HISTORY_LIMIT);
    expect(last).toBe(5);
  });

  it("clear empties both stacks", () => {
    const h = new History<string>();
    h.push("a");
    h.undo("b");
    h.clear();
    expect([h.canUndo, h.canRedo]).toEqual([false, false]);
  });
});

describe("unnamed", () => {
  const doc = (events: object[], eras?: object[]) => ({ id: "t", title: "t", calendars: [], events, eras }) as unknown as TimelineDoc;
  it("lists events and eras with a missing or blank name", () => {
    expect(unnamed(doc([{ id: "a", name: "A" }, { id: "b" }, { id: "c", name: "  " }], [{ id: "e", name: "" }, { id: "f", name: "F" }]))).toEqual(["b", "c", "e"]);
  });
  it("is empty when every name is filled", () => {
    expect(unnamed(doc([{ id: "a", name: "A" }]))).toEqual([]);
  });
});

describe("shiftDate", () => {
  const d = inara as unknown as TimelineDoc;
  const set = buildCalendars(d.calendars, d.defaultCalendar);
  const shift = (text: string, delta: number, unit: "year" | "month" | "day", edge?: "start" | "end") => {
    const p = parseDate(text, set);
    return shiftDate(text, p, spanOf(p), delta, unit, set.defaultCal, edge);
  };

  it("moves a year by whole years, rounding the distance", () => {
    expect(shift("900PA", 5 * 400, "year")).toBe("905PA");
    expect(shift("900PA", -3 * 400 + 100, "year")).toBe("897PA");
  });

  it("keeps the date as written when nothing moved", () => {
    expect(shift("900PA", 100, "year")).toBe("900PA");
    expect(shift("927-3-14PA", 0, "day")).toBe("927-3-14PA");
  });

  it("snaps to days and months when asked", () => {
    expect(shift("927-3-14PA", 2, "day")).toBe("927-3-16PA");
    expect(shift("927-3PA", 40, "month")).toBe("927-4PA");
  });

  it("moves an end from the last day or month it covers, not the first", () => {
    expect(shift("910PA", 3, "day", "end")).toBe("911-1-3PA");
    expect(shift("910PA", -3, "day", "end")).toBe("910-10-37PA");
    expect(shift("910-3PA", 3, "day", "end")).toBe("910-4-3PA");
    expect(shift("910PA", 40, "month", "end")).toBe("911-1PA");
    expect(shift("910PA", -40, "month", "end")).toBe("910-9PA");
    expect(shift("910-3PA", 40, "month", "end")).toBe("910-4PA");
    expect(shift("910-3-14PA", 2, "day", "end")).toBe("910-3-16PA");
    expect(shift("910PA", 2 * 400, "year", "end")).toBe("912PA");
  });

  it("keeps an end as written when nothing moved", () => {
    for (const unit of ["year", "month", "day"] as const) {
      expect(shift("910PA", 0, unit, "end")).toBe("910PA");
      expect(shift("910-3PA", 0, unit, "end")).toBe("910-3PA");
    }
  });
});

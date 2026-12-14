// Packing events into lanes, rows and groups, label fitting and event colours, on a view with no page (tests/view-harness.ts).

import { describe, expect, it } from "vitest";
import type { TimelineDoc, TimelineEvent } from "../src/core/types";
import { formatSpanCompact, formatYearsCompact } from "../src/core/format";
import { resolveDoc } from "../src/core/model";
import { HEAD_BARE, LANE_PAD, MAX_LABEL, MAX_LABEL_NARROW, PERIOD_GAP, ROWS, ROWS_COARSE, GROUP_GAP, FONT_EVENT } from "../src/view/metrics";
import type { ScaleKind } from "../src/view/scale";
import inara from "../content/timelines/inara.timeline.json";
import { CHAR_W, THEME, docWith, fakeView, type FakeView } from "./view-harness";

const TRACKS = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Beta", color: "#225588" },
];

function packed(doc: TimelineDoc, opts: { w?: number; h?: number; scale?: ScaleKind } = {}): FakeView {
  const v = fakeView(doc, { scale: "linear", ...opts });
  v.pack();
  return v;
}

const place = (v: FakeView, id: string) => v.placed.find((p) => p.r.ev.id === id)!;
const point = (id: string, start: string, more: Partial<TimelineEvent> = {}): TimelineEvent => ({ id, name: id, start, ...more });
const period = (id: string, start: string, end: string, more: Partial<TimelineEvent> = {}): TimelineEvent => ({ id, name: id, start, end, ...more });
const ids = (list: { ev: { id: string } }[]) => list.map((r) => r.ev.id);

/**
 * Every shown event is exactly one of: drawn, behind one "+N events" button, in its lane's list of periods, or in a
 * collapsed lane. Returns how many are in each, after checking that `placementOf` agrees.
 */
function accountFor(v: FakeView): { drawn: number; grouped: number; listed: number; collapsed: number } {
  const seen = new Map<string, string>();
  const put = (id: string, where: string) => {
    expect(seen.has(id), `${id} is both ${seen.get(id)} and ${where}`).toBe(false);
    seen.set(id, where);
  };
  for (const p of v.placed) put(p.r.ev.id, "drawn");
  for (const lane of v.lanes) {
    for (const g of lane.groups) for (const r of g.hidden) put(r.ev.id, "group");
    for (const r of lane.periods) put(r.ev.id, "periods");
    if (lane.collapsed) for (const r of lane.events) put(r.ev.id, "collapsed");
  }
  const shown = v.shownEvents();
  expect(seen.size).toBe(shown.length);
  for (const r of shown) expect(v.placementOf(r.ev.id)?.type, r.ev.id).toBe(seen.get(r.ev.id));
  const count = (where: string) => [...seen.values()].filter((x) => x === where).length;
  return { drawn: count("drawn"), grouped: count("group"), listed: count("periods"), collapsed: count("collapsed") };
}

/** No two things in a row of a lane run into each other, and no two "+N events" buttons do. */
function expectNoOverlap(v: FakeView): void {
  const rows = new Map<string, { a: number; b: number; id: string }[]>();
  for (const p of v.placed) {
    const key = `${p.lane}|${p.period}|${p.row}`;
    rows.set(key, [...(rows.get(key) ?? []), { a: p.xa, b: p.xr, id: p.r.ev.id }]);
  }
  for (const row of rows.values()) {
    row.sort((x, y) => x.a - y.a);
    for (let i = 1; i < row.length; i++) expect(row[i].a, `${row[i - 1].id} runs into ${row[i].id}`).toBeGreaterThanOrEqual(row[i - 1].b);
  }
  for (const lane of v.lanes) {
    const g = [...lane.groups].sort((x, y) => x.x - y.x);
    for (let i = 1; i < g.length; i++) expect(g[i].x).toBeGreaterThanOrEqual(g[i - 1].x + g[i - 1].w + GROUP_GAP);
    for (const one of g) {
      expect(one.text).toBe(`+${one.hidden.length} ${one.hidden.length === 1 ? "event" : "events"}`);
      expect(one.w).toBe(one.text.length * CHAR_W + 20);
      expect(ids(one.hidden)).toEqual(ids([...one.hidden].sort((x, y) => x.start - y.start || (x.ev.id < y.ev.id ? -1 : 1))));
    }
  }
}

describe("lanes", () => {
  it("gives each track a lane in order, then one for events without a track, stacked under the axis without gaps", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [point("x", "905PA", { track: "a" }), point("y", "906PA")] }));
    expect(v.lanes.map((l) => [l.track, l.name])).toEqual([
      ["a", "Alpha"],
      ["b", "Beta"],
      [null, "No track"],
    ]);
    expect(v.lanes[0].y).toBe(v.bodyTop);
    for (let i = 1; i < v.lanes.length; i++) expect(v.lanes[i].y).toBe(v.lanes[i - 1].y + v.lanes[i - 1].h);
    const last = v.lanes[v.lanes.length - 1];
    expect(v.contentH).toBe(last.y + last.h + v.bottomPad);
  });

  it("makes a lane as tall as its heading and the rows it uses, and no taller", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [period("war", "901PA", "920PA", { track: "a" }), point("x", "905PA", { track: "a" })] }));
    expect(v.lanes[0].h).toBe(ROWS.head + ROWS.period + PERIOD_GAP + ROWS.event + LANE_PAD);
    // An empty track keeps its heading, so it can still be named, collapsed and dropped on.
    expect(v.lanes[1].h).toBe(ROWS.head + LANE_PAD);
  });

  it("has no lane for events without a track unless one is there or edit mode asks for it", () => {
    const doc = docWith({ tracks: TRACKS, events: [point("x", "905PA", { track: "a" })] });
    expect(packed(doc).lanes.map((l) => l.track)).toEqual(["a", "b"]);
    const v = fakeView(doc, { scale: "linear" });
    v.showLooseLane = true;
    v.pack();
    expect(v.lanes.map((l) => l.track)).toEqual(["a", "b", null]);
  });

  it("draws one nameless lane for a timeline without tracks, with no heading while there is nothing to put in one", () => {
    const v = packed(docWith({ tracks: [], events: [point("x", "905PA")] }));
    expect(v.lanes.map((l) => [l.track, l.name])).toEqual([[null, ""]]);
    expect(v.lanes[0].head).toBe(HEAD_BARE);
    expect(v.rowY(place(v, "x"))).toBe(v.lanes[0].y + HEAD_BARE + ROWS.event / 2);
  });

  it("drops a hidden track's lane, except while the selected event is in it", () => {
    const doc = docWith({ tracks: TRACKS, events: [point("x", "905PA", { track: "a" }), point("y", "906PA", { track: "b" })] });
    const v = fakeView(doc, { scale: "linear" });
    v.select({ type: "event", id: "y" });
    v.filter = { tracks: new Set(["b"]), categories: new Set() };
    v.filterVersion++;
    v.pack();
    expect(v.lanes.map((l) => l.track)).toEqual(["a", "b"]);
    v.select(null);
    v.pack();
    expect(v.lanes.map((l) => l.track)).toEqual(["a"]);
  });

  it("only counts the rows that hold something in view, so a lane shrinks where its track is quiet", () => {
    const crowd = Array.from({ length: 3 }, (_, i) => point(`c${i}`, "902PA", { track: "a" }));
    const v = packed(docWith({ tracks: TRACKS, events: [...crowd, point("far", "990PA", { track: "a" })] }));
    v.showDays(v.resolved.events.find((e) => e.ev.id === "c0")!.start - 2000, v.resolved.events.find((e) => e.ev.id === "c0")!.start + 2000, false);
    v.pack();
    const rows = v.placed.map((p) => [p.r.ev.id, p.row]);
    expect(v.lanes[0].eventH).toBe(3 * ROWS.event);
    // Pan to the lone event: the same rows, a lower lane.
    const far = v.resolved.events.find((e) => e.ev.id === "far")!.start;
    v.showDays(far - 2000, far + 2000, false);
    v.pack();
    expect(v.placed.map((p) => [p.r.ev.id, p.row])).toEqual(rows);
    expect(v.lanes[0].eventH).toBe(ROWS.event);
  });

  it("uses taller rows on a touch screen", () => {
    const v = fakeView(docWith({ tracks: TRACKS, events: [period("war", "901PA", "920PA", { track: "a" }), point("x", "905PA", { track: "a" })] }), { scale: "linear" });
    v.coarse = true;
    v.pack();
    expect(v.lanes[0].h).toBe(ROWS_COARSE.head + ROWS_COARSE.period + PERIOD_GAP + ROWS_COARSE.event + LANE_PAD);
    expect(v.rowY(place(v, "x"))).toBe(v.lanes[0].y + ROWS_COARSE.head + ROWS_COARSE.period + PERIOD_GAP + ROWS_COARSE.event / 2);
  });
});

describe("rows", () => {
  it("keeps periods in their own rows above the events of the lane", () => {
    const v = packed(
      docWith({
        tracks: TRACKS,
        events: [period("war", "901PA", "920PA", { track: "a" }), point("battle", "905PA", { track: "a" }), period("late", "925PA", "926PA", { track: "a" })],
      }),
    );
    expect([place(v, "war").period, place(v, "late").period, place(v, "battle").period]).toEqual([true, true, false]);
    // The two periods are apart, so they share the first row of periods; the event is in the first row of events.
    expect([place(v, "war").row, place(v, "late").row, place(v, "battle").row]).toEqual([0, 0, 0]);
    const lane = v.lanes[0];
    expect(v.rowY(place(v, "war"))).toBe(lane.y + ROWS.head + ROWS.period / 2);
    expect(v.rowY(place(v, "battle"))).toBe(lane.y + ROWS.head + ROWS.period + PERIOD_GAP + ROWS.event / 2);
  });

  it("stacks periods that overlap", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [period("war", "901PA", "920PA", { track: "a" }), period("siege", "905PA", "915PA", { track: "a" })] }));
    expect(place(v, "siege").row).not.toBe(place(v, "war").row);
    expect(v.rowY(place(v, "siege")) - v.rowY(place(v, "war"))).toBe((place(v, "siege").row - place(v, "war").row) * ROWS.period);
  });

  it("places the most important events first, then the earliest, then by id", () => {
    const same = { track: "a" };
    const v = packed(
      docWith({
        tracks: TRACKS,
        events: [point("d-plain", "905PA", same), point("c-minor", "905PA", { ...same, importance: 1 }), point("b-major", "905PA", { ...same, importance: 5 }), point("a-plain", "905PA", same)],
      }),
    );
    expect(["b-major", "a-plain", "d-plain"].map((id) => place(v, id).row)).toEqual([0, 1, 2]);
    expect(v.placementOf("c-minor")?.type).toBe("group");
    // Among periods of the same importance, the shorter one goes first.
    const w = packed(docWith({ tracks: TRACKS, events: [period("long", "901PA", "920PA", same), period("short", "905PA", "907PA", same)] }));
    expect([place(w, "short").row, place(w, "long").row]).toEqual([0, 1]);
  });

  it("does not depend on where the view is panned to", () => {
    const doc = docWith({
      tracks: TRACKS,
      events: [
        ...Array.from({ length: 60 }, (_, i) => point(`e${i}`, `${900 + (i % 7)}PA`, { track: i % 2 ? "a" : "b", importance: 1 + (i % 5) })),
        ...Array.from({ length: 12 }, (_, i) => period(`p${i}`, `${900 + i}PA`, `${903 + i}PA`, { track: i % 2 ? "a" : "b" })),
      ],
    });
    const v = packed(doc);
    const state = () => ({
      placed: v.placed.map((p) => [p.r.ev.id, p.lane, p.row, p.labelMode, p.xa, p.label]),
      groups: v.lanes.map((l) => l.groups.map((g) => [g.key, g.x, g.text, ids(g.hidden), ids(g.labelled)])),
      periods: v.lanes.map((l) => ids(l.periods)),
    });
    const before = state();
    expect(before.groups.flat().length).toBeGreaterThan(0);
    v.panBy(-370);
    v.pack();
    expect(v.packKey).not.toBe("");
    expect(state()).toEqual(before);
    v.packKey = "";
    v.pack();
    expect(state()).toEqual(before);
  });
});

describe("when rows run out", () => {
  const crowd = (n: number, more: Partial<TimelineEvent> = {}) => Array.from({ length: n }, (_, i) => point(`e${String(i).padStart(2, "0")}`, "905PA", { track: "a", ...more }));

  it("draws three rows of events and puts the rest behind one button, losing nothing", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [...crowd(24), point("other", "920PA", { track: "a" })] }));
    expect(accountFor(v)).toEqual({ drawn: 4, grouped: 21, listed: 0, collapsed: 0 });
    expect(v.placed.filter((p) => p.r.ev.id !== "other").map((p) => p.row)).toEqual([0, 1, 2]);
    const [g] = v.lanes[0].groups;
    expect(v.lanes[0].groups).toHaveLength(1);
    expect(g.text).toBe("+21 events");
    expect(ids(g.hidden)).toEqual(crowd(24).slice(3).map((e) => e.id));
    // The events of the same years that are drawn come with the group, so a list of it can show them all.
    expect(ids(g.labelled)).toEqual(["e00", "e01", "e02"]);
    expect([g.track, g.trackName]).toEqual(["a", "Alpha"]);
    // About 40 px a year here: five years is the shortest whole step wide enough for a button.
    expect(formatSpanCompact(v.resolved.axisCal, g.start, g.end)).toBe("905 – 909 PA");
    expect(v.lanes[0].overH).toBe(ROWS.overflow);
    expect(v.groupOf("e10")).toBe(g);
    expect(v.groupOf("e00")).toBeNull();
    // The page finds the group again by its lane and its days (to go back to its list from the details).
    expect(ids(v.groupAt("a", g.start, g.end)!.hidden)).toEqual(ids(g.hidden));
    expect(v.groupAt("a", g.end + 1, g.end + 400)).toBeNull();
    expect(v.groupAt("b", g.start, g.end)).toBeNull();
    // Selecting one of its events draws that one; the group is still there, with the same events in all.
    v.select({ type: "event", id: "e10" });
    const again = v.groupAt("a", g.start, g.end)!;
    expect(ids(again.labelled)).toContain("e10");
    expect(again.hidden.length + again.labelled.length).toBe(24);
    expectNoOverlap(v);
  });

  it("tells the page when the groups may have changed: on a zoom, a filter or a lane's state, not on a selection or a pan", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [...crowd(24), point("other", "920PA", { track: "b" })] }));
    let told = 0;
    v.onRepack = () => told++;
    const after = (act: () => void) => {
      const before = told;
      act();
      v.pack();
      return told - before;
    };
    expect(after(() => v.select({ type: "event", id: "e10" }))).toBe(0);
    expect(after(() => v.panBy(40))).toBe(0);
    expect(after(() => v.scrollBy(20))).toBe(0);
    expect(after(() => v.zoomBy(0.5))).toBe(1);
    expect(after(() => v.focusTrack("a"))).toBe(1);
    expect(after(() => v.toggleRows("a"))).toBe(1);
    expect(after(() => v.toggleCollapsed("a"))).toBe(1);
    expect(after(() => v.setDoc(docWith({ tracks: TRACKS, events: crowd(5) })))).toBe(1);
  });

  it("gives four rows on a narrow view, and shorter titles", () => {
    const name = "A title that is much too long to fit in the room a phone has for it";
    const v = packed(docWith({ tracks: TRACKS, events: crowd(10, { name }) }), { w: 375 });
    expect(new Set(v.placed.map((p) => p.row))).toEqual(new Set([0, 1, 2, 3]));
    expect(Math.max(...v.placed.map((p) => p.labelW))).toBeLessThanOrEqual(MAX_LABEL_NARROW);
    expect(Math.max(...v.placed.map((p) => p.labelW))).toBeGreaterThan(MAX_LABEL_NARROW - 2 * CHAR_W);
  });

  it("places the more important event and leaves the others to the group", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [...crowd(5, { importance: 2 }), point("major", "905PA", { track: "a", importance: 5 })] }));
    expect(place(v, "major").row).toBe(0);
    expect(place(v, "major").font).toBe(`600 ${FONT_EVENT}`);
    expect(v.lanes[0].groups[0].hidden).toHaveLength(3);
  });

  it("makes room for the selected event when it would not be drawn, and otherwise moves nothing", () => {
    const v = packed(docWith({ tracks: TRACKS, events: crowd(8) }));
    const before = v.placed.map((p) => [p.r.ev.id, p.row]);
    expect(v.placementOf("e06")?.type).toBe("group");
    v.select({ type: "event", id: "e06" });
    v.pack();
    expect(place(v, "e06").row).toBe(0);
    expect(v.placementOf("e06")).toEqual({ type: "drawn", track: "a" });
    // It left its group, and the event it pushed out joined it.
    const [g] = v.lanes[0].groups;
    expect(ids(g.hidden)).not.toContain("e06");
    expect(g.text).toBe("+5 events");
    expect(accountFor(v)).toEqual({ drawn: 3, grouped: 5, listed: 0, collapsed: 0 });

    v.select({ type: "event", id: "e01" });
    v.pack();
    expect(v.placed.map((p) => [p.r.ev.id, p.row])).toEqual(before);
  });

  it("gives a lane eight rows of events and six of periods when asked for more rows", () => {
    const periods = Array.from({ length: 9 }, (_, i) => period(`p${i}`, "902PA", "908PA", { track: "a" }));
    const v = packed(docWith({ tracks: TRACKS, events: [...crowd(12), ...periods] }));
    expect(accountFor(v)).toEqual({ drawn: 5, grouped: 9, listed: 7, collapsed: 0 });
    expect(v.lanes[0].crowded).toBe(true);
    expect(v.hasMoreRows("a")).toBe(false);
    v.toggleRows("a");
    v.pack();
    expect(v.hasMoreRows("a")).toBe(true);
    expect(accountFor(v)).toEqual({ drawn: 14, grouped: 4, listed: 3, collapsed: 0 });
    expect(v.lanes[0].h).toBe(ROWS.head + 6 * ROWS.period + PERIOD_GAP + 8 * ROWS.event + ROWS.overflow + LANE_PAD);
    expect(v.lanes[1].moreRows).toBe(false);
    v.toggleRows("a");
    v.pack();
    expect(accountFor(v).drawn).toBe(5);
  });

  it("packs nothing in a collapsed lane, which is then only its heading", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [...crowd(6), point("other", "905PA", { track: "b" })] }));
    v.toggleCollapsed("a");
    v.pack();
    expect(v.isCollapsed("a")).toBe(true);
    expect(accountFor(v)).toEqual({ drawn: 1, grouped: 0, listed: 0, collapsed: 6 });
    expect(v.lanes[0].h).toBe(ROWS.head + 2);
    expect(v.lanes[0].groups).toEqual([]);
    expect(v.placementOf("e03")).toEqual({ type: "collapsed", track: "a" });
    v.toggleCollapsed("a");
    v.pack();
    expect(accountFor(v).collapsed).toBe(0);
  });

  it("keeps a lane's state while its track is still in the document", () => {
    const doc = docWith({ tracks: TRACKS, events: crowd(6) });
    const v = packed(doc);
    v.toggleCollapsed("a");
    v.toggleRows("b");
    v.toggleRows(null);
    v.setDoc({ ...doc, tracks: [TRACKS[1]] });
    expect([v.isCollapsed("a"), v.hasMoreRows("b"), v.hasMoreRows(null)]).toEqual([false, true, true]);
  });

  it("packs what the filter leaves", () => {
    const v = fakeView(docWith({ tracks: TRACKS, categories: [{ id: "war", name: "War" }], events: [...crowd(6, { category: "war" }), ...crowd(2).map((e) => ({ ...e, id: `k${e.id}` }))] }), { scale: "linear" });
    v.setFilter({ tracks: new Set(), categories: new Set(["war"]) });
    v.pack();
    expect(accountFor(v)).toEqual({ drawn: 2, grouped: 0, listed: 0, collapsed: 0 });
  });
});

describe("groups", () => {
  const many = (n: number, years: number, more: (i: number) => Partial<TimelineEvent> = () => ({})) =>
    Array.from({ length: n }, (_, i) => point(`e${String(i).padStart(3, "0")}`, `${800 + ((i * 37) % years)}PA`, { track: i % 3 ? "a" : "b", ...more(i) }));

  it("stand for whole steps of years, as the axis writes them", () => {
    const v = packed(docWith({ tracks: TRACKS, events: many(400, 120) }));
    const cal = v.resolved.axisCal;
    const all = v.lanes.flatMap((l) => l.groups);
    expect(all.length).toBeGreaterThan(4);
    for (const g of all) {
      expect(g.start).toBe(cal.yearStart(cal.yearOf(g.start)));
      expect(g.end).toBe(cal.yearStart(cal.yearOf(g.end) + 1) - 1);
      for (const r of [...g.hidden, ...g.labelled]) {
        const mid = Math.floor((r.start + r.end + 1) / 2);
        expect(mid).toBeGreaterThanOrEqual(g.start);
        expect(mid).toBeLessThanOrEqual(g.end);
      }
    }
    // At this zoom twenty years are wide enough for a button and ten are not.
    const tenYears = v.dayToX(cal.yearStart(909)) - v.dayToX(cal.yearStart(899));
    expect(tenYears * 2).toBeGreaterThanOrEqual(88);
    expect(tenYears).toBeLessThan(88);
    for (const g of all) {
      expect(cal.yearNumber(cal.yearOf(g.start)).n % 20).toBe(0);
      expect(cal.yearNumber(cal.yearOf(g.end)).n % 20).toBe(19);
    }
    expect(all.some((g) => formatYearsCompact(cal, g.start, g.end) === "820 – 839 PA")).toBe(true);
    expect(accountFor(v).grouped).toBe(all.reduce((n, g) => n + g.hidden.length, 0));
    expectNoOverlap(v);
  });

  it.each(["linear", "log"] as const)("never overlap and never lose an event, at any zoom on the %s scale", (scale) => {
    const v = packed(docWith({ tracks: TRACKS, events: [...many(600, 300, (i) => ({ importance: 1 + (i % 5) })), ...Array.from({ length: 40 }, (_, i) => period(`p${i}`, `${800 + ((i * 37) % 300)}PA`, `${801 + ((i * 37) % 300) + (i % 30)}PA`, { track: i % 3 ? "a" : "b" }))] }), { scale });
    for (let step = 0; step < 14; step++) {
      v.pack();
      const n = accountFor(v);
      expect(n.drawn + n.grouped + n.listed).toBe(640);
      expectNoOverlap(v);
      v.zoomBy(0.55, 700);
    }
  });

  it("merge with the button before them rather than run into it", () => {
    // Zoomed far in, groups are columns of 96 px; a count with many digits makes a button wider than its column.
    const events = [
      ...Array.from({ length: 1200 }, (_, i) => point(`a${i}`, "905-1-3PA", { track: "a" })),
      ...Array.from({ length: 5 }, (_, i) => point(`b${i}`, "905-1-9PA", { track: "a" })),
      ...Array.from({ length: 5 }, (_, i) => point(`c${i}`, "905-3-20PA", { track: "a" })),
    ];
    const v = packed(docWith({ tracks: TRACKS, events }));
    const day = v.resolved.events.find((e) => e.ev.id === "a0")!.start;
    // 16 px a day: the two crowds of the first month are 96 px apart, in neighbouring columns.
    v.showDays(day - 10, day - 10 + v.w / 16, false);
    v.pack();
    const groups = v.lanes[0].groups;
    expect(groups.map((g) => g.text)).toEqual(["+1199 events", "+2 events"]);
    expect(groups[0].buckets.size).toBe(2);
    const b0 = v.resolved.events.find((e) => e.ev.id === "b0")!.start;
    expect(groups[0].start).toBeLessThanOrEqual(day);
    expect(groups[0].end).toBeGreaterThanOrEqual(b0);
    expect(v.groupOf("b4")).toBe(groups[0]);
    expectNoOverlap(v);
    expect(accountFor(v)).toEqual({ drawn: 9, grouped: 1201, listed: 0, collapsed: 0 });
  });

  it("account for every event of a real timeline, on both scales and when zoomed in", () => {
    for (const scale of ["log", "linear"] as const) {
      const v = fakeView(inara as unknown as TimelineDoc, { scale, w: 1440, h: 900 });
      for (let step = 0; step < 8; step++) {
        v.pack();
        const n = accountFor(v);
        expect(n.drawn + n.grouped + n.listed).toBe(v.resolved.events.length);
        expectNoOverlap(v);
        v.zoomBy(0.4, 1200);
      }
    }
  });

  it("work in a calendar of the document's own", () => {
    const doc = docWith({ tracks: TRACKS, events: Array.from({ length: 300 }, (_, i) => point(`e${i}`, `${1500 + ((i * 7) % 40)}@zuhuri`, { track: "a" })) });
    const axis = { ...doc, view: { ...doc.view, axis: { calendar: "zuhuri" } } };
    expect(resolveDoc(axis).axisCal.id).toBe("zuhuri");
    const v = packed(axis);
    const cal = v.resolved.axisCal;
    expect(v.lanes[0].groups.length).toBeGreaterThan(2);
    for (const g of v.lanes[0].groups) expect(g.start).toBe(cal.yearStart(cal.yearOf(g.start)));
    expect(accountFor(v).drawn + accountFor(v).grouped).toBe(300);
    expectNoOverlap(v);
  });
});

describe("periods", () => {
  it("writes a name inside a bar wide enough for it, with its years when those fit too, and after a narrow bar", () => {
    const v = packed(
      docWith({
        tracks: TRACKS,
        events: [period("war", "901PA", "920PA", { name: "War", track: "a" }), period("skirmish", "924PA", "924PA", { name: "A skirmish with a long name", track: "b" }), point("battle", "925PA", { track: "a" })],
      }),
    );
    expect([place(v, "war").labelMode, place(v, "war").dates]).toEqual(["inside", "901 – 920 PA"]);
    expect([place(v, "skirmish").labelMode, place(v, "skirmish").dates]).toEqual(["right", "924 PA"]);
    const s = place(v, "skirmish");
    expect(s.xr).toBe(s.xb + 6 + s.labelW + 8 + s.datesW);
    expect(place(v, "battle").labelMode).toBe("right");
    expect(place(v, "battle").xb - place(v, "battle").xa).toBe(10);
  });

  it("leaves the years out of a bar with room for the name only", () => {
    // About 36 px a year: three years hold "A name of some length" (126 px with its padding) but not the years as well.
    const v = packed(docWith({ tracks: TRACKS, events: [period("p", "905PA", "909PA", { name: "A name of some length", track: "a" }), point("x", "901PA"), point("y", "926PA")] }));
    expect([place(v, "p").labelMode, place(v, "p").dates]).toEqual(["inside", ""]);
  });

  it("cuts the name short inside a bar when there is no room to write it after the bar", () => {
    const name = "The long war of the two neighbouring kingdoms";
    const blocker = period("next", "909PA", "912PA", { name: "N", track: "a", importance: 4 });
    const v = packed(docWith({ tracks: TRACKS, events: [period("p", "905PA", "908PA", { name, track: "a" }), blocker, period("over", "905PA", "912PA", { name: "O", track: "a", importance: 5 }), point("x", "901PA"), point("y", "926PA")] }));
    // Both rows are taken to its right, so the name cannot go after the bar; the bar is wide enough to take a cut name.
    const p = place(v, "p");
    // It shares a row with the period that starts where it ends.
    expect([place(v, "over").row, place(v, "next").row, p.row]).toEqual([0, 1, 1]);
    expect(p.labelMode).toBe("cut");
    expect(p.label.endsWith("…")).toBe(true);
    expect(p.labelW).toBeLessThanOrEqual(p.xb - p.xa - 18);
    expect(p.dates).toBe("");
    expect(p.xr).toBe(p.xb);
  });

  it("says since when for a period that is still going on, and marks an approximate one", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [{ id: "plague", name: "Plague", start: "922PA", ongoing: true, track: "a" }, period("old", "~901PA", "910PA", { track: "b" }), point("x", "890PA")] }));
    expect(place(v, "plague").period).toBe(true);
    expect(place(v, "plague").dates).toBe("since 922 PA");
    expect(place(v, "old").dates).toBe("c. 901 – 910 PA");
  });

  it("lists the periods with no row instead of drawing them, and draws them when given more rows", () => {
    const events = Array.from({ length: 5 }, (_, i) => period(`p${i}`, "902PA", `${910 + i}PA`, { track: "a", importance: i === 4 ? 5 : 3 }));
    const v = packed(docWith({ tracks: TRACKS, events: [...events, point("x", "930PA")] }));
    // The most important one first, then the shortest.
    expect(v.placed.filter((p) => p.period).map((p) => p.r.ev.id)).toEqual(["p4", "p0"]);
    expect(ids(v.lanes[0].periods)).toEqual(["p1", "p2", "p3"]);
    expect(v.placementOf("p2")).toEqual({ type: "periods", track: "a" });
    expect(v.lanes[0].crowded).toBe(true);
    // These are the ones "More rows" is offered for.
    expect(ids(v.lanes[0].rowless)).toEqual(["p1", "p2", "p3"]);
    v.toggleRows("a");
    v.pack();
    expect(v.lanes[0].periods).toEqual([]);
  });

  it("does not draw a period wider than the view, unless it is selected", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [period("age", "600PA", "990PA", { track: "a" }), point("x", "905PA", { track: "a" }), point("y", "915PA", { track: "a" })] }));
    v.showDays(v.resolved.events.find((e) => e.ev.id === "x")!.start, v.resolved.events.find((e) => e.ev.id === "y")!.start, false);
    v.pack();
    expect(v.placed.some((p) => p.r.ev.id === "age")).toBe(false);
    expect(ids(v.lanes[0].periods)).toEqual(["age"]);
    // It is not one that more rows would bring out.
    expect(v.lanes[0].crowded).toBe(false);
    expect(v.lanes[0].rowless).toEqual([]);
    expect(v.lanes[0].periodH).toBe(0);
    v.select({ type: "event", id: "age" });
    v.pack();
    expect(place(v, "age").labelMode).toBe("inside");
    expect(v.lanes[0].periods).toEqual([]);
    expect(accountFor(v)).toEqual({ drawn: 3, grouped: 0, listed: 0, collapsed: 0 });
  });

  it("tells the page which undrawn periods touch the window, the most important first", () => {
    const events = [
      period("early", "700PA", "720PA", { track: "a" }),
      period("b", "600PA", "990PA", { track: "a" }),
      period("a", "650PA", "980PA", { track: "a" }),
      period("great", "640PA", "985PA", { track: "a", importance: 5 }),
      point("x", "905PA", { track: "a" }),
    ];
    const v = packed(docWith({ tracks: TRACKS, events }));
    const x = v.resolved.events.find((e) => e.ev.id === "x")!.start;
    v.showDays(x - 3000, x + 3000, false);
    const info = v.periodsInView("a")!;
    expect(ids(info.periods)).toEqual(["great", "b", "a"]);
    expect([info.track, info.trackName]).toEqual(["a", "Alpha"]);
    expect([info.start, info.end]).toEqual([v.visibleDays().start, v.visibleDays().end]);
    expect(v.periodsInView("b")!.periods).toEqual([]);
    expect(v.periodsInView("nope")).toBeNull();
  });
});

describe("labels", () => {
  it("cuts a long title to the label width with an ellipsis, keeping as much as fits", () => {
    const name = "The very long and winding name of an event nobody could fit on one line";
    const v = packed(docWith({ tracks: TRACKS, events: [point("x", "905PA", { name, track: "a" })] }));
    const p = place(v, "x");
    expect(p.label.endsWith("…")).toBe(true);
    expect(p.labelW).toBeLessThanOrEqual(MAX_LABEL);
    expect(p.labelW).toBe(p.label.length * CHAR_W);
    // The next longer cut would not fit.
    const kept = p.label.length - 1;
    let j = kept + 1;
    while (name.slice(0, j).trimEnd().length <= kept) j++;
    expect((name.slice(0, j).trimEnd().length + 1) * CHAR_W).toBeGreaterThan(MAX_LABEL);
  });

  it("leaves a name that fits as it is", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [point("x", "905PA", { name: "Short", track: "a" })] }));
    expect(v.fitText("Short", MAX_LABEL)).toEqual({ text: "Short", w: 5 * CHAR_W });
  });

  it("keeps room for the whole title, so no title runs into the next event", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [point("first with a long name", "905PA", { track: "a" }), point("second", "907PA", { track: "a" })] }));
    // Two years apart is about 66 px here: no room for the first one's title before the second.
    expect([place(v, "first with a long name").row, place(v, "second").row]).toEqual([0, 1]);
    expectNoOverlap(v);
  });
});

describe("colours", () => {
  const doc = docWith({
    tracks: TRACKS,
    categories: [{ id: "war", name: "War", color: "#aa0000" }, { id: "plain", name: "Plain" }],
    events: [
      point("own", "901PA", { track: "b", category: "war", color: "#00aa00" }),
      point("cat", "902PA", { track: "b", category: "war" }),
      point("track", "903PA", { track: "b", category: "plain" }),
      point("none", "904PA", { track: "a" }),
    ],
  });

  it("gives a period its own colour, else its category's, else its track's, else a neutral one", () => {
    const v = packed(doc);
    expect(["own", "cat", "track", "none"].map((id) => v.colorOf(v.resolved.events.find((e) => e.ev.id === id)!))).toEqual(["#00aa00", "#aa0000", "#225588", THEME.muted]);
    const w = packed(docWith({ tracks: TRACKS, events: [period("war", "901PA", "920PA", { track: "b" })] }));
    expect([place(w, "war").color, place(w, "war").hollow]).toEqual(["#225588", false]);
  });

  it("gives an event a dot in its own or its category's colour, and a ring when it has neither", () => {
    const v = packed(doc);
    expect(["own", "cat", "track", "none"].map((id) => [place(v, id).color, place(v, id).hollow])).toEqual([
      ["#00aa00", false],
      ["#aa0000", false],
      [THEME.muted, true],
      [THEME.muted, true],
    ]);
  });
});

// Packing events into lanes and rows, label fitting and event colours, on a view with no page (tests/view-harness.ts).

import { describe, expect, it } from "vitest";
import type { TimelineDoc, TimelineEvent } from "../src/core/types";
import { AXIS_H, LANE_PAD, LANE_TOP, MAX_LABEL, ROW_H } from "../src/view/metrics";
import { CHAR_W, THEME, docWith, fakeView, type FakeView } from "./view-harness";

const TRACKS = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Beta", color: "#225588" },
];

function packed(doc: TimelineDoc, opts: { h?: number } = {}): FakeView {
  const v = fakeView(doc, { scale: "linear", ...opts });
  v.pack();
  return v;
}

const place = (v: FakeView, id: string) => v.placed.find((p) => p.r.ev.id === id)!;
const point = (id: string, start: string, more: Partial<TimelineEvent> = {}): TimelineEvent => ({ id, name: id, start, ...more });

describe("lanes", () => {
  it("gives each track a lane in order, then one for events without a track, filling the body without gaps", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [point("x", "905PA", { track: "a" }), point("y", "906PA")] }));
    expect(v.lanes.map((l) => [l.track, l.name])).toEqual([
      ["a", "Alpha"],
      ["b", "Beta"],
      [null, "No track"],
    ]);
    expect(v.lanes[0].y).toBe(v.bodyTop);
    for (let i = 1; i < v.lanes.length; i++) expect(v.lanes[i].y).toBeCloseTo(v.lanes[i - 1].y + v.lanes[i - 1].h);
    const last = v.lanes[v.lanes.length - 1];
    expect(last.y + last.h).toBeCloseTo(v.h - AXIS_H);
    expect(v.lanes.every((l) => l.rows >= 1)).toBe(true);
  });

  it("has no lane for events without a track unless one is there or edit mode asks for it", () => {
    const doc = docWith({ tracks: TRACKS, events: [point("x", "905PA", { track: "a" })] });
    expect(packed(doc).lanes.map((l) => l.track)).toEqual(["a", "b"]);
    const v = fakeView(doc, { scale: "linear" });
    v.showLooseLane = true;
    v.pack();
    expect(v.lanes.map((l) => l.track)).toEqual(["a", "b", null]);
  });

  it("draws one nameless lane for a timeline without tracks", () => {
    const v = packed(docWith({ tracks: [], events: [point("x", "905PA")] }));
    expect(v.lanes.map((l) => [l.track, l.name])).toEqual([[null, ""]]);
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

  it("gives a busy lane more rows than a quiet one", () => {
    const busy = Array.from({ length: 9 }, (_, i) => point(`a${i}`, `${901 + i}PA`, { track: "a" }));
    const v = packed(docWith({ tracks: TRACKS, events: [...busy, point("b0", "905PA", { track: "b" })] }));
    expect(v.lanes[0].rows).toBeGreaterThan(v.lanes[1].rows);
  });
});

describe("rows", () => {
  it("stacks events that overlap and lets events apart share a row", () => {
    const v = packed(
      docWith({
        tracks: TRACKS,
        events: [
          { id: "war", name: "War", start: "901PA", end: "920PA", track: "a" },
          point("battle", "905PA", { track: "a" }),
          { id: "late", name: "Late", start: "925PA", end: "926PA", track: "a" },
        ],
      }),
    );
    expect(place(v, "battle").row).not.toBe(place(v, "war").row);
    expect(place(v, "late").row).toBe(place(v, "war").row);
  });

  it("puts the row's centre a row height apart, under the lane's name", () => {
    const v = packed(docWith({ tracks: TRACKS, events: [{ id: "war", name: "War", start: "901PA", end: "920PA", track: "a" }, point("battle", "905PA", { track: "a" })] }));
    const lane = v.lanes[0];
    expect(v.rowY(place(v, "war"))).toBe(lane.y + LANE_TOP + ROW_H / 2);
    expect(v.rowY(place(v, "battle"))).toBe(lane.y + LANE_TOP + ROW_H + ROW_H / 2);
  });

  it("starts the first row at the top of a nameless lane", () => {
    const v = packed(docWith({ tracks: [], events: [point("x", "905PA")] }));
    expect(v.rowY(place(v, "x"))).toBe(v.lanes[0].y + LANE_PAD + ROW_H / 2);
  });

  it("does not depend on where the view is panned to", () => {
    const doc = docWith({
      tracks: TRACKS,
      events: Array.from({ length: 30 }, (_, i) => point(`e${i}`, `${900 + (i % 7)}PA`, { track: i % 2 ? "a" : "b", importance: 1 + (i % 5) })),
    });
    const v = packed(doc);
    const before = v.placed.map((p) => [p.r.ev.id, p.lane, p.row, p.labelMode]);
    v.panBy(-370);
    v.packKey = "";
    v.pack();
    expect(v.placed.map((p) => [p.r.ev.id, p.lane, p.row, p.labelMode])).toEqual(before);
  });
});

describe("when rows run out", () => {
  /** One track, sized for one row. */
  const tight = (events: TimelineEvent[]) => {
    const doc = docWith({ tracks: [TRACKS[0]], events });
    const v = fakeView(doc, { scale: "linear", h: AXIS_H * 2 + LANE_TOP + LANE_PAD + 5 + ROW_H });
    v.pack();
    expect(v.lanes.map((l) => l.rows)).toEqual([1]);
    return v;
  };

  it("places the more important event and leaves the other as a tick at the foot of the lane", () => {
    const v = tight([point("minor", "905PA", { track: "a", importance: 1 }), point("major", "905PA", { track: "a", importance: 5 })]);
    expect(place(v, "major").row).toBe(0);
    expect(place(v, "minor").row).toBe(-1);
  });

  it("makes room for the selected event when it would not be drawn, and otherwise moves nothing", () => {
    const v = tight([point("minor", "905PA", { track: "a", importance: 1 }), point("major", "905PA", { track: "a", importance: 5 })]);
    v.select({ type: "event", id: "minor" });
    v.pack();
    expect(place(v, "minor").row).toBe(0);
    expect(place(v, "major").row).toBe(-1);

    const w = tight([point("one", "901PA", { track: "a" }), point("two", "920PA", { track: "a" })]);
    const before = w.placed.map((p) => [p.r.ev.id, p.row, p.labelMode]);
    w.select({ type: "event", id: "two" });
    w.pack();
    expect(w.placed.map((p) => [p.r.ev.id, p.row, p.labelMode])).toEqual(before);
  });

  it("shows that an event is there before naming its neighbour: both go without labels", () => {
    // Two years apart is about 66 px here: room for both markers, not for the first one's label.
    const v = tight([point("first with a long name", "905PA", { track: "a" }), point("second", "907PA", { track: "a" })]);
    expect([place(v, "first with a long name").row, place(v, "second").row]).toEqual([0, 0]);
    expect([place(v, "first with a long name").labelMode, place(v, "second").labelMode]).toEqual(["none", "none"]);
  });
});

describe("labels", () => {
  it("writes a name inside a bar wide enough for it, and beside a marker or a narrow bar", () => {
    const v = packed(
      docWith({
        tracks: TRACKS,
        events: [
          { id: "war", name: "War", start: "901PA", end: "920PA", track: "a" },
          { id: "skirmish", name: "A skirmish with a long name", start: "901PA", end: "901PA", track: "b" },
          point("battle", "925PA", { track: "a" }),
        ],
      }),
    );
    expect(place(v, "war").labelMode).toBe("inside");
    expect(place(v, "skirmish").labelMode).toBe("right");
    expect(place(v, "battle").labelMode).toBe("right");
    expect(place(v, "battle").xb - place(v, "battle").xa).toBe(12);
  });

  it("cuts a long name to the label width with an ellipsis, keeping as much as fits", () => {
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
});

describe("colorOf", () => {
  it("uses the event's colour, else its category's, else its track's, else the accent", () => {
    const v = packed(
      docWith({
        tracks: TRACKS,
        categories: [{ id: "war", name: "War", color: "#aa0000" }, { id: "plain", name: "Plain" }],
        events: [
          point("own", "901PA", { track: "b", category: "war", color: "#00aa00" }),
          point("cat", "902PA", { track: "b", category: "war" }),
          point("track", "903PA", { track: "b", category: "plain" }),
          point("none", "904PA", { track: "a" }),
        ],
      }),
    );
    expect(["own", "cat", "track", "none"].map((id) => place(v, id).color)).toEqual(["#00aa00", "#aa0000", "#225588", THEME.accent]);
  });
});

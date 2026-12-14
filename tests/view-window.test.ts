// The view's window onto time: where it opens, zoom, pan and their limits, bringing an item into sight, stepping
// through events, snapping, filters and the scale switch. On a view with no page (tests/view-harness.ts), where every
// window change is instant; the animated path is left to the browser check (e2e/).

import { describe, expect, it } from "vitest";
import type { TimelineEvent } from "../src/core/types";
import { MIN_SPAN_DAYS, NARROW, OPENING_WIDTH, openingWindow } from "../src/view/metrics";
import type { Selection } from "../src/view/types";
import { docWith, fakeView, u1, type FakeView } from "./view-harness";

const ev = (id: string, start: string, more: Partial<TimelineEvent> = {}): TimelineEvent => ({ id, name: id, start, ...more });
const EVENTS = [ev("first", "905PA", { track: "a" }), ev("mid", "915PA", { track: "b" }), ev("last", "925PA", { track: "a" })];
const TRACKS = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Beta" },
];

const span = (v: FakeView) => u1(v) - v.u0;

describe("where the view opens", () => {
  it("on the document's view.range, with a little room either side", () => {
    for (const scale of ["linear", "log"] as const) {
      const v = fakeView(docWith({ events: EVENTS, view: { scale, range: { start: "910PA", end: "919PA" } } }), { scale });
      const cal = v.resolved.set.defaultCal;
      const a = cal.yearStart(909);
      const b = cal.yearStart(919);
      const { start, end } = v.visibleDays();
      expect(start).toBeCloseTo(a - (b - a) * 0.04, 3);
      expect(end).toBeCloseTo(b + (b - a) * 0.04, 3);
    }
  });

  it("on the start of that range on a narrow view, at the zoom a wide view would show all of it at", () => {
    // In u coordinates: the same share of the range as the view has of a wide one, from the range's start.
    expect(openingWindow(100, 500, OPENING_WIDTH)).toEqual([100, 500]);
    expect(openingWindow(100, 500, NARROW + 1)).toEqual([100, 500]);
    expect(openingWindow(100, 500, NARROW)).toEqual([100, 100 + 400 * (NARROW / OPENING_WIDTH)]);
    expect(openingWindow(100, 500, 375)).toEqual([100, 225]);
    // No width yet: nothing to go by, so the whole range.
    expect(openingWindow(100, 500, 0)).toEqual([100, 500]);

    for (const scale of ["linear", "log"] as const) {
      const doc = docWith({ events: EVENTS, view: { scale, range: { start: "900PA", end: "927PA" } } });
      const wide = fakeView(doc, { scale, w: 1200 });
      const phone = fakeView(doc, { scale, w: 375 });
      expect(phone.visibleDays().start).toBeCloseTo(wide.visibleDays().start, 6);
      expect(span(phone)).toBeCloseTo(span(wide) * (375 / 1200), 9);
      // The same zoom as the wide view, so the same labels have room.
      expect(phone.ppu).toBeCloseTo(wide.ppu, 9);
      // A link to an event asks for the whole range, whatever the width.
      phone.resetView(true);
      expect(phone.visibleDays().end).toBeCloseTo(wide.visibleDays().end, 6);
      expect(span(phone)).toBeCloseTo(span(wide), 9);
    }
  });

  it("waits for its first width to choose, unless something else chose the window first", () => {
    const doc = docWith({ events: EVENTS, view: { scale: "linear", range: { start: "900PA", end: "927PA" } } });
    const whole = fakeView(doc, { scale: "linear", w: 1200 });
    const v = fakeView(doc, { scale: "linear", w: 0 });
    // The range is kept, in u coordinates, for the first width the view gets.
    expect(v.opening).toEqual([whole.u0, u1(whole)]);
    // Switching the scale re-reads the range in the new scale: the view has still not opened on anything.
    v.setScale("log");
    expect(v.opening).not.toBeNull();
    // ?from= and ?to= (showDays), and a link to an event (an exact reset), are what the view opens on instead.
    v.showDays(v.resolved.extent.min, v.resolved.extent.max, false);
    expect(v.opening).toBeNull();
    const w = fakeView(doc, { scale: "linear", w: 0 });
    w.resetView(true);
    expect(w.opening).toBeNull();
  });

  it("on everything when there is no range, or the range cannot be read", () => {
    for (const view of [{}, { range: { start: "not a date", end: "919PA" } }]) {
      const v = fakeView(docWith({ events: EVENTS, view }), { scale: "linear" });
      const { min, max } = v.resolved.extent;
      const pad = (max + 1 - min) * 0.04;
      expect(v.visibleDays().start).toBeCloseTo(min - pad, 6);
      expect(v.visibleDays().end).toBeCloseTo(max + 1 + pad, 6);
    }
  });

  it("keeps the window when the document changes, unless told not to", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    v.zoomBy(0.25, 100);
    const before = v.visibleDays();
    v.setDoc(docWith({ events: [...EVENTS, ev("more", "926PA")] }));
    expect(v.visibleDays()).toEqual(before);
    v.setDoc(docWith({ events: EVENTS }), { keepView: false });
    expect(v.visibleDays()).not.toEqual(before);
  });
});

describe("jumping to a day", () => {
  it("keeps the zoom and brings the day a quarter of the way in from the left", () => {
    for (const scale of ["linear", "log"] as const) {
      const v = fakeView(docWith({ events: EVENTS, view: { scale, range: { start: "900PA", end: "927PA" } } }), { scale });
      v.zoomBy(0.4, 600);
      const before = span(v);
      const day = v.resolved.set.defaultCal.yearStart(914);
      v.showDay(day, 0.25, false);
      expect(span(v)).toBeCloseTo(before, 9);
      expect(v.dayToX(day)).toBeCloseTo(v.w * 0.25, 6);
      v.showDay(day, 0.5, false);
      expect(v.dayToX(day)).toBeCloseTo(v.w * 0.5, 6);
    }
  });
});

describe("coordinates", () => {
  it("turns screen x into a day and back, on both scales", () => {
    for (const scale of ["linear", "log"] as const) {
      const v = fakeView(docWith({ events: EVENTS }), { scale });
      for (const x of [0, 1, 250, 999.5, 1000]) expect(v.dayToX(v.xToDay(x))).toBeCloseTo(x, 6);
    }
  });
});

describe("zoom and pan", () => {
  it("zooms around the pointer, keeping the day under it in place", () => {
    for (const scale of ["linear", "log"] as const) {
      const v = fakeView(docWith({ events: EVENTS }), { scale });
      const day = v.xToDay(300);
      const before = span(v);
      v.zoomBy(0.5, 300);
      expect(span(v)).toBeCloseTo(before / 2, 6);
      expect(v.dayToX(day)).toBeCloseTo(300, 6);
    }
  });

  it("pans by screen pixels", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    const day = v.xToDay(300);
    v.panBy(100);
    expect(v.dayToX(day)).toBeCloseTo(200, 6);
  });

  it("stops zooming in at a few days across the screen", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    v.zoomBy(1e-9);
    expect(span(v)).toBeCloseTo(MIN_SPAN_DAYS, 9);
  });

  it("stops zooming out a little past everything", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    const { min, max } = v.resolved.extent;
    v.zoomBy(1e9);
    expect(span(v)).toBeCloseTo((max + 1 - min) * 1.6, 6);
  });

  it("does not pan far past either end", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    const { min, max } = v.resolved.extent;
    v.panBy(1e9);
    expect((v.u0 + u1(v)) / 2).toBeCloseTo(max + 1 + span(v) * 0.4, 6);
    v.panBy(-1e12);
    expect((v.u0 + u1(v)) / 2).toBeCloseTo(min - span(v) * 0.4, 6);
  });

  it("switching the scale keeps the same stretch of time in view", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    v.zoomBy(0.3, 700);
    const before = v.visibleDays();
    v.setScale("log");
    expect(v.scaleKind).toBe("log");
    expect(v.visibleDays().start).toBeCloseTo(before.start, 3);
    expect(v.visibleDays().end).toBeCloseTo(before.end, 3);
  });
});

describe("fit and reveal", () => {
  it("fits everything, or under a filter only what shows", () => {
    const v = fakeView(docWith({ tracks: TRACKS, events: EVENTS }), { scale: "linear" });
    v.zoomBy(0.1, 0);
    v.fit(false);
    const all = v.resolved.extent;
    expect(v.visibleDays().start).toBeLessThan(all.min);
    expect(v.visibleDays().end).toBeGreaterThan(all.max);

    v.setFilter({ tracks: new Set(["a"]), categories: new Set() });
    v.fit(false);
    const mid = v.resolved.events.find((e) => e.ev.id === "mid")!;
    const { start, end } = v.visibleDays();
    const pad = (mid.end + 1 - mid.start) * 0.04;
    expect(start).toBeCloseTo(mid.start - Math.max(pad, 1), 6);
    expect(end).toBeCloseTo(mid.end + 1 + Math.max(pad, 1), 6);
  });

  it("leaves the window alone when the item is already well in view", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    const before = v.visibleDays();
    v.reveal({ type: "event", id: "mid" });
    expect(v.visibleDays()).toEqual(before);
  });

  it("brings an item off screen to the middle without zooming", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    v.zoomBy(0.2, 0); // about five years across, so the one-year event fits easily
    const before = span(v);
    v.reveal({ type: "event", id: "last" });
    expect(span(v)).toBeCloseTo(before, 6);
    const last = v.resolved.events.find((e) => e.ev.id === "last")!;
    expect(v.dayToX((last.start + last.end + 1) / 2)).toBeCloseTo(500, 6);
  });

  it("zooms out to an item too long for the window", () => {
    const v = fakeView(docWith({ events: [...EVENTS, ev("long", "905PA", { end: "925PA" })] }), { scale: "linear" });
    v.zoomBy(0.05, 0);
    v.reveal({ type: "event", id: "long" });
    const long = v.resolved.events.find((e) => e.ev.id === "long")!;
    const pad = (long.end + 1 - long.start) * 0.15;
    expect(v.visibleDays().start).toBeCloseTo(long.start - pad, 6);
    expect(v.visibleDays().end).toBeCloseTo(long.end + 1 + pad, 6);
  });

  it("ignores an id that is not there", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    const before = v.visibleDays();
    v.reveal({ type: "era", id: "nope" });
    expect(v.visibleDays()).toEqual(before);
  });
});

describe("reveal and the lanes", () => {
  const crowd = Array.from({ length: 9 }, (_, i) => ev(`c${i}`, "915PA", { track: "b" }));
  const low = () => {
    const v = fakeView(docWith({ tracks: TRACKS, events: [...EVENTS, ...crowd] }), { scale: "linear", h: 150 });
    v.pack();
    return v;
  };
  const row = (v: FakeView, id: string) => v.rowY(v.placed.find((p) => p.r.ev.id === id)!);

  it("scrolls down to the row of an event below the view, and back up to one above it", () => {
    const v = low();
    expect(row(v, "c2")).toBeGreaterThan(v.h);
    v.reveal({ type: "event", id: "c2" });
    expect(v.scrollY).toBeGreaterThan(0);
    expect(row(v, "c2") + 13).toBeLessThanOrEqual(v.h - 4);
    expect(row(v, "c2") - 13).toBeGreaterThanOrEqual(v.bodyTop);
    v.reveal({ type: "event", id: "first" });
    expect(row(v, "first") - 13).toBeGreaterThanOrEqual(v.bodyTop + 4);
    expect(v.revealing).toBeNull();
  });

  it("leaves the lanes where they are when the event is in sight", () => {
    const v = low();
    v.reveal({ type: "event", id: "first" });
    expect(v.scrollY).toBe(0);
  });

  it("scrolls to the button of the group an event is behind", () => {
    const v = low();
    const g = v.groupOf("c7")!;
    expect(g.hidden.map((r) => r.ev.id)).toContain("c7");
    v.reveal({ type: "event", id: "c7" });
    // The row of buttons is the last of the lane, so the lane's foot is in view.
    const lane = v.lanes[1];
    expect(lane.y + lane.h - v.scrollY).toBeLessThanOrEqual(v.h + 8);
    expect(lane.y + lane.h - v.scrollY).toBeGreaterThan(v.h - 20);
  });

  it("opens the lane of an event that is in a collapsed one", () => {
    const v = low();
    v.toggleCollapsed("b");
    v.pack();
    expect(v.placementOf("c1")).toEqual({ type: "collapsed", track: "b" });
    v.reveal({ type: "event", id: "c1" });
    expect(v.isCollapsed("b")).toBe(false);
    expect(v.placementOf("c1")).toEqual({ type: "drawn", track: "b" });
    expect(row(v, "c1") + 13).toBeLessThanOrEqual(v.h - 4);
  });

  it("only moves through time for an era", () => {
    const v = fakeView(docWith({ tracks: TRACKS, eras: [{ id: "age", name: "An age", start: "600PA", end: "610PA" }], events: [...EVENTS, ...crowd] }), { scale: "linear", h: 150 });
    v.pack();
    v.scrollTo(30);
    v.zoomBy(0.05, v.w);
    v.reveal({ type: "era", id: "age" });
    expect(v.scrollY).toBe(30);
    expect(v.dayToX(v.resolved.eras[0].start)).toBeGreaterThan(0);
  });
});

describe("step", () => {
  it("moves the selection to the next and previous event in time, round the ends", () => {
    const v = fakeView(docWith({ events: [EVENTS[2], EVENTS[0], EVENTS[1]] }), { scale: "linear" });
    const seen: Selection[] = [];
    v.onSelect = (s) => void seen.push(s);
    v.select({ type: "event", id: "first" });
    v.step(1);
    v.step(1);
    v.step(1);
    v.step(-1);
    expect(seen.map((s) => s?.id)).toEqual(["first", "mid", "last", "first", "last"]);
  });

  it("starts from the middle of the screen when nothing is selected", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    // Just after the start of "mid" at the middle of the screen.
    const centre = () => v.showDays(v.resolved.events[1].start - 9, v.resolved.events[1].start + 11, false);
    centre();
    v.step(1);
    expect(v.selection?.id).toBe("last");
    v.select(null);
    centre();
    v.step(-1);
    expect(v.selection?.id).toBe("mid");
  });

  it("brings the event it lands on into view", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    v.zoomBy(0.02, 0);
    v.select({ type: "event", id: "mid" });
    v.step(1);
    const last = v.resolved.events.find((e) => e.ev.id === "last")!;
    const x = v.dayToX(last.start);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(v.w);
  });
});

describe("snapping", () => {
  it("snaps to years, months or days by how wide they are on screen", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    const cal = v.resolved.set.defaultCal;
    v.showDays(cal.yearStart(899), cal.yearStart(927), false);
    expect([v.snapUnit(500), v.dateAt(500)]).toEqual(["year", "914PA"]);
    v.showDays(cal.yearStart(904), cal.yearStart(905), false);
    expect([v.snapUnit(500), v.dateAt(500)]).toEqual(["month", "905-6PA"]);
    v.showDays(cal.yearStart(904), cal.yearStart(904) + 40, false);
    expect([v.snapUnit(500), v.dateAt(500)]).toEqual(["day", "905-1-21PA"]);
  });

  it("writes the date at the unit it is asked for", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    const cal = v.resolved.set.defaultCal;
    v.showDays(cal.yearStart(904), cal.yearStart(905), false);
    expect(["year", "month", "day"].map((u) => v.dateAt(500, u as "year"))).toEqual(["905PA", "905-6PA", "905-6-1PA"]);
  });
});

describe("selection and filters", () => {
  it("tells the page about a new selection only when it changes, and not when asked to keep quiet", () => {
    const v = fakeView(docWith({ events: EVENTS }), { scale: "linear" });
    const seen: Selection[] = [];
    v.onSelect = (s) => void seen.push(s);
    v.select({ type: "event", id: "mid" });
    v.select({ type: "event", id: "mid" });
    v.select({ type: "event", id: "last" }, false);
    v.select(null);
    expect(seen).toEqual([{ type: "event", id: "mid" }, null]);
  });

  it("drops the selection when the filter hides it, and keeps it when the filter hides something else", () => {
    const v = fakeView(docWith({ tracks: TRACKS, events: EVENTS }), { scale: "linear" });
    v.select({ type: "event", id: "mid" });
    v.setFilter({ tracks: new Set(["a"]), categories: new Set() });
    expect(v.selection?.id).toBe("mid");
    v.setFilter({ tracks: new Set(["b"]), categories: new Set() });
    expect(v.selection).toBeNull();
    expect(v.shownEvents().map((e) => e.ev.id)).toEqual(["first", "last"]);
  });

  it("always shows the selected event, even one the filter would hide", () => {
    const v = fakeView(docWith({ tracks: TRACKS, events: EVENTS }), { scale: "linear" });
    v.select({ type: "event", id: "mid" });
    v.filter = { tracks: new Set(["b"]), categories: new Set() };
    v.filterVersion++;
    expect(v.shownEvents().map((e) => e.ev.id)).toEqual(["first", "mid", "last"]);
  });

  it("clicking a lane's name shows that track alone, and again shows them all", () => {
    const v = fakeView(docWith({ tracks: TRACKS, events: EVENTS }), { scale: "linear" });
    let changes = 0;
    v.onFilterChange = () => void changes++;
    v.focusTrack("b");
    expect([...v.filter.tracks]).toEqual(["a"]);
    v.focusTrack("b");
    expect(v.filter.tracks.size).toBe(0);
    expect(changes).toBe(2);
  });

  it("forgets filtered tracks the new document does not have", () => {
    const v = fakeView(docWith({ tracks: TRACKS, events: EVENTS }), { scale: "linear" });
    v.setFilter({ tracks: new Set(["b"]), categories: new Set() });
    v.setDoc(docWith({ tracks: [TRACKS[0]], events: [EVENTS[0]] }));
    expect(v.filter.tracks.size).toBe(0);
    expect(v.trackKeys).toEqual(["a"]);
  });
});

// A timeline made to be as crowded and as awkward as one can be: twenty-odd events on one day, periods on top of each
// other, names far too long to write, a period still going on, a track with nothing on it, events with no track, and
// dates in a second calendar. Whatever the scale, the width, the zoom and the state of the lanes, every event the
// filter shows is reachable exactly once, every "+N events" button says exactly how many it stands for, and nothing in
// a row runs into what is beside it, labels included. On a view with no page (tests/view-harness.ts).

import { describe, expect, it } from "vitest";
import type { REvent } from "../src/core/model";
import type { TimelineDoc, TimelineEvent } from "../src/core/types";
import { HEAD_BARE, LANE_PAD, MAX_LABEL, MAX_LABEL_NARROW, MAX_PERIOD_LABEL, ROWS } from "../src/view/metrics";
import { accountFor, docWith, expectNoOverlap, fakeView, ids, type FakeView } from "./view-harness";

const TRACKS = [
  { id: "a", name: "Alpha" },
  { id: "b", name: "Beta", color: "#225588" },
  { id: "empty", name: "Nothing here" },
];
const CATEGORIES = [
  { id: "war", name: "War", color: "#aa3344" },
  { id: "plain", name: "Plain" },
];

const LONG = "The long and thoroughly documented affair of the seven disputed toll bridges of the lower river, as told by three chroniclers who agree on nothing, ".repeat(2).trim();
const pad = (i: number) => String(i).padStart(2, "0");

/** 182 events, 31 of them periods. */
function denseDoc(): TimelineDoc {
  const events: TimelineEvent[] = [
    // Twenty-four on one day and twenty-two in one year, in one track; every importance among them.
    ...Array.from({ length: 24 }, (_, i) => ({ id: `day${pad(i)}`, name: `Same day ${i}`, start: "905-3-12PA", track: "a", importance: 1 + (i % 5), category: i % 2 ? "war" : undefined })),
    ...Array.from({ length: 22 }, (_, i) => ({ id: `year${pad(i)}`, name: i % 4 ? `Same year ${i}` : `${LONG} (${i})`, start: "905PA", track: "a", category: "plain" })),
    // The same crowd in the next track, a little apart, so groups of the two lanes can be told from each other.
    ...Array.from({ length: 30 }, (_, i) => ({ id: `beta${pad(i)}`, name: `Beta ${i}`, start: `${903 + (i % 3)}PA`, track: "b" })),
    // Names nobody can write out, on events and on periods.
    ...Array.from({ length: 8 }, (_, i) => ({ id: `long${i}`, name: `${LONG} [${i}]`, start: `${880 + i * 6}PA`, track: "b", importance: 4 })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `longspan${i}`, name: `${LONG} {${i}}`, start: `${890 + i}PA`, end: `${891 + i * 9}PA`, track: "b" })),
    // Periods on top of each other: twelve that all cover 905 PA, and six that share a start.
    ...Array.from({ length: 12 }, (_, i) => ({ id: `over${pad(i)}`, name: `Overlapping ${i}`, start: `${896 + (i % 5)}PA`, end: `${906 + i * 2}PA`, track: "a", importance: 1 + (i % 5), category: i % 3 ? "war" : "plain" })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: `nest${i}`, name: `Nested ${i}`, start: "902PA", end: `${903 + i}PA`, track: "b" })),
    // Still going on, with and without a track; one of them approximate.
    { id: "ongoing-a", name: "The long winter", start: "922PA", ongoing: true, track: "a" },
    { id: "ongoing-b", name: "The quiet", start: "~860PA", ongoing: true, track: "b", importance: 5 },
    { id: "ongoing-none", name: "A feud nobody ended", start: "915PA", ongoing: true },
    // No track at all: a crowd of events, and periods over them.
    ...Array.from({ length: 25 }, (_, i) => ({ id: `loose${pad(i)}`, name: `Loose ${i}`, start: i < 21 ? "910PA" : `${911 + i}PA`, importance: 1 + (i % 4) })),
    { id: "loose-span0", name: "Loose period", start: "900PA", end: "912PA" },
    { id: "loose-span1", name: "Another loose period", start: "905PA", end: "925PA" },
    { id: "loose-span2", name: "A track that is not there", start: "908PA", end: "909PA", track: "gone" },
    // Dates in the Zuhuri calendar (year 1551 is 927 PA): a crowd in one of its years, days of it, and periods.
    ...Array.from({ length: 21 }, (_, i) => ({ id: `zuh${pad(i)}`, name: `Zuhuri ${i}`, start: "1529@zuhuri", track: "b" })),
    ...Array.from({ length: 20 }, (_, i) => ({ id: `zday${pad(i)}`, name: `Zuhuri day ${i}`, start: `1530-${1 + (i % 40)}-${1 + (i % 10)}@zuhuri`, track: "a" })),
    { id: "zspan0", name: "A Zuhuri reign", start: "1520@zuhuri", end: "1535@zuhuri", track: "a" },
    { id: "zspan1", name: "A Zuhuri fast", start: "1529-3-1@zuhuri", end: "1529-3-9@zuhuri", track: "b" },
    // Far from everything else, so the log scale has something to compress.
    { id: "ancient", name: "The first stone", start: "4000BA", track: "a", importance: 5 },
    { id: "old-age", name: "The age of bronze", start: "3000BA", end: "1200BA", track: "a" },
  ];
  return docWith({ tracks: TRACKS, categories: CATEGORIES, events });
}

const middle = (r: REvent) => Math.floor((r.start + r.end + 1) / 2);

/**
 * Everything the redesign promises about a packed view, in one place. Returns how many events are where.
 */
function expectReadable(v: FakeView, what: string): ReturnType<typeof accountFor> {
  v.pack();
  const shown = v.shownEvents();
  // Exactly once: drawn, behind one button, in the lane's list of periods, or in a collapsed lane.
  const n = accountFor(v);
  expect(n.drawn + n.grouped + n.listed + n.collapsed, what).toBe(shown.length);
  // Nothing in a row runs into its neighbour, labels and dates included; no two buttons overlap; counts are exact.
  expectNoOverlap(v);

  const narrow = v.w <= 700;
  const drawn = new Set(v.placed.map((p) => p.r.ev.id));
  for (const p of v.placed) {
    // What is written is the name, or the start of it cut to length with an ellipsis: never wider than its room.
    expect(p.labelW, `${what}: ${p.r.ev.id}`).toBeLessThanOrEqual(p.period ? MAX_PERIOD_LABEL : narrow ? MAX_LABEL_NARROW : MAX_LABEL);
    if (p.label !== p.r.ev.name) expect(p.r.ev.name.startsWith(p.label.slice(0, -1).trimEnd()) && p.label.endsWith("…"), `${what}: ${p.label}`).toBe(true);
    expect(p.xr, p.r.ev.id).toBeGreaterThanOrEqual(p.xb);
    expect(p.period, p.r.ev.id).toBe(!p.r.point);
    if (p.period && p.labelMode !== "right") expect(p.xa + p.labelW, `${what}: ${p.r.ev.id} is written inside its bar`).toBeLessThanOrEqual(p.xb);
    // Where it is drawn is where it is found, however far the lanes are scrolled, and it is the only thing there.
    const off = v.u0 * v.ppu;
    const x = (p.xa + Math.min(p.xb, p.xa + 12)) / 2 - off;
    if (x < 0 || x > v.w) continue;
    v.scrollTo(v.lanes[p.lane].y - v.bodyTop);
    const hit = v.hitTest(x, v.rowY(p));
    expect([hit.type, hit.id, hit.track], `${what}: ${p.r.ev.id} at ${x}`).toEqual(["event", p.r.ev.id, v.lanes[p.lane].track]);
  }
  v.scrollTo(0);

  let behind = 0;
  for (const lane of v.lanes) {
    const key = lane.track;
    for (const r of lane.events) expect(r.ev.track && TRACKS.some((t) => t.id === r.ev.track) ? r.ev.track : null, r.ev.id).toBe(key);
    for (const g of lane.groups) {
      behind += g.hidden.length;
      expect(g.hidden.length, `${what}: an empty group`).toBeGreaterThan(0);
      expect(Number(/^\+(\d+) events?$/.exec(g.text)![1])).toBe(g.hidden.length);
      expect([g.track, g.trackName]).toEqual([lane.track, lane.name]);
      expect(g.start).toBeLessThanOrEqual(g.end);
      // A group holds events only, of its own lane, each dated inside the days it stands for; what it calls labelled is drawn.
      for (const r of g.hidden) {
        expect(r.point, r.ev.id).toBe(true);
        expect(lane.events, r.ev.id).toContain(r);
        expect(drawn.has(r.ev.id), `${what}: ${r.ev.id} is hidden and drawn`).toBe(false);
        expect(middle(r), r.ev.id).toBeGreaterThanOrEqual(g.start);
        expect(middle(r), r.ev.id).toBeLessThanOrEqual(g.end);
        // The page reaches it through the group: by the event, and by the lane and the days.
        expect(v.groupOf(r.ev.id), r.ev.id).toBe(g);
      }
      for (const r of g.labelled) expect(drawn.has(r.ev.id), `${what}: ${r.ev.id} is called labelled`).toBe(true);
      expect(new Set([...ids(g.hidden), ...ids(g.labelled)]).size).toBe(g.hidden.length + g.labelled.length);
      expect(ids(v.groupAt(lane.track, g.start, g.end)!.hidden)).toEqual(ids(g.hidden));
    }
    // Groups of a lane stand for stretches of time one after the other (zoomed in to days, two may both count the
    // day they meet on), so no two stand for the same days and the page can find each again by its days.
    const spans = [...lane.groups].sort((x, y) => x.x - y.x);
    for (let i = 1; i < spans.length; i++) {
      expect(spans[i].start, `${what}: groups of ${lane.name}`).toBeGreaterThanOrEqual(spans[i - 1].end);
      expect(spans[i].end, `${what}: groups of ${lane.name}`).toBeGreaterThan(spans[i - 1].end);
    }
    // The periods that are not drawn are the lane's own, and the page is given those that touch the window.
    const { start, end } = v.visibleDays();
    const listed = ids(v.periodsInView(lane.track)!.periods);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual(ids(lane.periods.filter((r) => r.start < end && r.end + 1 > start)).sort());
    for (const r of lane.periods) expect(r.point, r.ev.id).toBe(false);
    for (const r of lane.rowless) expect(lane.periods, r.ev.id).toContain(r);
  }
  expect(behind, what).toBe(n.grouped);
  return n;
}

describe.each(["log", "linear"] as const)("a dense timeline on the %s scale", (scale) => {
  const view = (w = 1440, h = 900) => fakeView(denseDoc(), { scale, w, h });
  /** The window on the crowded years, where the labels have room to matter. */
  const crowded = (v: FakeView) => {
    const day = (id: string) => v.resolved.events.find((e) => e.ev.id === id)!;
    v.showDays(day("long0").start, day("ongoing-a").start + 4000, false);
  };

  it("places every event, with nothing that could not be read", () => {
    const v = view();
    // The one thing wrong with it is the one meant to be: an event on a track that is not there.
    expect(v.resolved.issues.filter((i) => i.severity === "error").map((i) => i.id)).toEqual(["loose-span2"]);
    expect(v.resolved.events).toHaveLength(denseDoc().events.length);
    expect(v.resolved.events).toHaveLength(182);
    expect(v.resolved.events.filter((e) => !e.point)).toHaveLength(31);
    // The Zuhuri dates land where the Common ones do: its year 1529 is 905 PA.
    const day = (id: string) => v.resolved.events.find((e) => e.ev.id === id)!;
    expect(v.resolved.axisCal.yearOf(day("zuh00").start)).toBe(v.resolved.axisCal.yearOf(day("year00").start));
  });

  it("gives every track a lane, the empty one included, and one more for the events without a track", () => {
    const v = view();
    crowded(v);
    expectReadable(v, "crowded years");
    expect(v.lanes.map((l) => [l.track, l.name, l.events.length])).toEqual([
      ["a", "Alpha", 82],
      ["b", "Beta", 71],
      ["empty", "Nothing here", 0],
      [null, "No track", 29],
    ]);
    const empty = v.lanes[2];
    expect([empty.groups, empty.periods, empty.crowded]).toEqual([[], [], false]);
    expect(empty.h).toBe(ROWS.head + LANE_PAD);
    expect(empty.head).not.toBe(HEAD_BARE);
    expect(v.periodsInView("empty")!.periods).toEqual([]);
    // An event whose track is not in the timeline is with those that have none.
    expect(v.placementOf("loose-span2")?.track).toBeNull();
    expect(v.placementOf("no-such-event")).toBeNull();
  });

  it("keeps every event reachable exactly once from the whole timeline down to single days", () => {
    const v = view();
    const first = expectReadable(v, "everything");
    expect(first.grouped).toBeGreaterThan(0);
    crowded(v);
    let most = 0;
    for (let step = 0; step < 16; step++) {
      const n = expectReadable(v, `zoom step ${step}`);
      most = Math.max(most, n.drawn);
      // Towards the day everyone shares, so the crowd never leaves the view.
      v.zoomBy(0.55, v.dayToX(v.resolved.events.find((e) => e.ev.id === "day00")!.start));
    }
    expect(most).toBeGreaterThan(first.drawn);
    // Zoomed in to days, the twenty-four of one day still cannot all be written: three are, the rest are one button's.
    const day = v.lanes[0].groups.find((g) => g.hidden.some((r) => r.ev.id.startsWith("day")))!;
    expect(day.hidden.filter((r) => r.ev.id.startsWith("day")).length + day.labelled.filter((r) => r.ev.id.startsWith("day")).length).toBe(24);
    expect(v.placed.filter((p) => p.r.ev.id.startsWith("day")).length).toBe(3);
  });

  it("does so on a phone, with taller rows", () => {
    const v = view(375, 700);
    v.coarse = true;
    crowded(v);
    for (let step = 0; step < 10; step++) {
      expectReadable(v, `phone, zoom step ${step}`);
      v.zoomBy(0.5, 120);
    }
  });

  it("does so with more rows, a collapsed track, a filter and a selection", () => {
    const v = view();
    crowded(v);
    const before = expectReadable(v, "before");
    v.toggleRows("a");
    v.toggleRows(null);
    const more = expectReadable(v, "more rows");
    expect(more.drawn).toBeGreaterThan(before.drawn);
    expect(more.grouped).toBeLessThan(before.grouped);

    v.toggleCollapsed("b");
    const shut = expectReadable(v, "Beta collapsed");
    expect(shut.collapsed).toBe(71);
    expect(v.lanes[1].groups).toEqual([]);
    v.toggleCollapsed("b");

    // Selecting an event with no label gives it one, and takes it out of its group: still exactly once.
    v.toggleRows("a");
    const hidden = v.lanes[0].groups[0].hidden[0].ev.id;
    v.select({ type: "event", id: hidden });
    expectReadable(v, "one selected");
    expect(v.placementOf(hidden)?.type).toBe("drawn");
    // A period with no row, selected, is drawn as well.
    v.pack();
    const listed = v.lanes[0].periods[0]?.ev.id ?? v.lanes[1].periods[0].ev.id;
    v.select({ type: "event", id: listed });
    expectReadable(v, "a listed period selected");
    expect(v.placementOf(listed)?.type).toBe("drawn");
    v.select(null);

    v.setFilter({ tracks: new Set(["a"]), categories: new Set(["war"]) });
    const left = expectReadable(v, "filtered");
    expect(left.drawn + left.grouped + left.listed).toBe(v.resolved.events.filter((e) => e.ev.track !== "a" && e.ev.category !== "war").length);
    expect(v.lanes.map((l) => l.track)).toEqual(["b", "empty", null]);
    expect(v.placementOf("day00")).toBeNull();
  });

  it("writes an ongoing period as since its start, lists one wider than the view, and cuts names that are too long", () => {
    const v = view();
    const day = (id: string) => v.resolved.events.find((e) => e.ev.id === id)!;
    // The last fifteen years or so: wide enough for a bar that takes its name and its dates.
    v.showDays(day("ongoing-none").start - 1200, v.resolved.now + 400, false);
    v.toggleRows("a");
    v.toggleRows(null);
    expectReadable(v, "the last years");
    const placed = (id: string) => v.placed.find((p) => p.r.ev.id === id)!;
    expect([placed("ongoing-a").label, placed("ongoing-a").dates]).toEqual(["The long winter", "since 922 PA"]);
    expect([placed("ongoing-none").label, placed("ongoing-none").dates]).toEqual(["A feud nobody ended", "since 915 PA"]);
    // It ends today, wherever that is on the scale.
    expect(day("ongoing-a").end).toBe(v.resolved.now);
    // One that began long before the window is a band across all of it: listed, and drawn once it is selected.
    expect(v.placementOf("ongoing-b")).toEqual({ type: "periods", track: "b" });
    expect(ids(v.periodsInView("b")!.periods)[0]).toBe("ongoing-b");
    v.select({ type: "event", id: "ongoing-b" });
    expectReadable(v, "the wide one selected");
    expect(placed("ongoing-b").dates).toBe("since c. 860 PA");
    v.select(null);

    crowded(v);
    v.toggleRows("b");
    expectReadable(v, "the crowded years, more rows everywhere");
    const cut = v.placed.filter((p) => p.r.ev.name.startsWith("The long and thoroughly"));
    expect(cut.length).toBeGreaterThan(0);
    for (const p of cut) expect(p.label.endsWith("…")).toBe(true);
    expect(cut.some((p) => p.period)).toBe(true);
    expect(cut.some((p) => !p.period)).toBe(true);
  });
});

describe("the stretches of years on the log scale", () => {
  // On the log scale a year is wider the nearer it is to the present, so of two neighbouring stretches the earlier can
  // need ten years to fit a button where the later needs five: the later must then join the earlier, not sit inside it.
  const crowd = (): TimelineDoc =>
    docWith({
      tracks: [{ id: "a", name: "Alpha" }],
      events: Array.from({ length: 60 }, (_, y) => Array.from({ length: 7 }, (_, i) => ({ id: `y${800 + y}-${i}`, name: `Year ${800 + y}, ${i}`, start: `${800 + y}PA`, track: "a", importance: 1 + (i % 5) }))).flat(),
    });

  it("never lets two buttons stand for the same days, and lists every drawn event of a button's days", () => {
    const v = fakeView(crowd(), { scale: "log", w: 1440, h: 900 });
    let buttons = 0;
    for (let step = 0; step < 90; step++) {
      v.pack();
      accountFor(v);
      expectNoOverlap(v);
      const groups = [...v.lanes[0].groups].sort((x, y) => x.x - y.x);
      buttons += groups.length;
      for (let i = 1; i < groups.length; i++) expect(groups[i].start, `step ${step}: ${groups[i - 1].start}–${groups[i - 1].end} then ${groups[i].start}–${groups[i].end}`).toBeGreaterThanOrEqual(groups[i - 1].end);
      for (const p of v.placed) {
        if (p.period) continue;
        const of = groups.filter((g) => g.start <= middle(p.r) && middle(p.r) <= g.end);
        if (of.length) expect(of.some((g) => g.labelled.includes(p.r)), `step ${step}: ${p.r.ev.id}`).toBe(true);
      }
      v.zoomBy(0.95, v.w * 0.7);
    }
    expect(buttons).toBeGreaterThan(90);
  });
});

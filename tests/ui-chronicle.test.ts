// The Chronicle as plain data: the years and what is listed in each, the order within a year, what a row says, the
// era headings and the lines about skipped years, and the periods under way in a year. How the list looks, scrolls
// and opens a row is checked in the browser (e2e/chronicle.spec.ts).

import { describe, expect, it } from "vitest";
import { resolveDoc, type REvent, type Resolved } from "../src/core/model";
import type { DateValue, TimelineDoc, TimelineEvent } from "../src/core/types";
import { chronicleOf, firstWholeYear, underWay, underWayList, type ChronItem, type ChronYear } from "../src/ui/chronicle";
import { makeScale } from "../src/view/scale";
import { docWith } from "./view-harness";

const TRACKS = [
  { id: "a", name: "Alpha", color: "#111111" },
  { id: "b", name: "Beta" },
];
const CATEGORIES = [
  { id: "war", name: "War", color: "#aa0000" },
  { id: "realm", name: "Realm" },
];
const ev = (id: string, start: DateValue, more: Partial<TimelineEvent> = {}): TimelineEvent => ({ id, name: `Name of ${id}`, start, track: "a", ...more });
const era = (id: string, start: string, end?: string, more: Record<string, unknown> = {}) => ({ id, name: `Age of ${id}`, start, ...(end ? { end } : {}), ...more });

function resolved(events: TimelineEvent[], more: Partial<TimelineDoc> = {}): Resolved {
  return resolveDoc(docWith({ tracks: TRACKS, categories: CATEGORIES, events, ...more }));
}
const years = (items: ChronItem[]): ChronYear[] => items.filter((it): it is ChronYear => it.kind === "year");
const outline = (items: ChronItem[]): string[] => items.map((it) => (it.kind === "year" ? it.label : it.kind === "era" ? `era: ${it.name} (${it.when})` : `gap: ${it.text}`));
const ids = (list: readonly REvent[]): string[] => list.map((e) => e.ev.id);

describe("the list", () => {
  const r = resolved([
    ev("late", "906PA"),
    ev("first", "904PA"),
    ev("second", "904PA", { track: "b" }),
    ev("big", "904PA", { importance: 5, track: "b" }),
    ev("small", "904PA", { importance: 1 }),
    ev("reign", "904PA", { end: "919PA" }),
    ev("going", "906PA", { ongoing: true }),
  ]);
  const data = chronicleOf(r, r.events);

  it("has a section for every year something starts in, oldest first, and holds every event once", () => {
    expect(years(data.items).map((y) => y.label)).toEqual(["904 PA", "906 PA"]);
    expect(years(data.items).flatMap((y) => y.entries.map((e) => e.id)).sort()).toEqual(r.events.map((e) => e.ev.id).sort());
    expect(data.shown).toBe(7);
    expect(data.total).toBe(7);
  });

  it("puts the weightiest first within a year, then the tracks in the timeline's order", () => {
    expect(years(data.items)[0].entries.map((e) => e.id)).toEqual(["big", "first", "reign", "second", "small"]);
    expect(years(data.items)[0].entries.map((e) => e.tone)).toEqual(["strong", "plain", "plain", "plain", "quiet"]);
  });

  it("counts the moments and the periods that begin in a year apart", () => {
    expect(years(data.items).map((y) => [y.events, y.periods])).toEqual([[4, 1], [1, 1]]);
    expect(years(data.items)[0].entries.find((e) => e.id === "reign")!.kind).toBe("period");
    expect(years(data.items)[1].entries.find((e) => e.id === "going")!.kind).toBe("ongoing");
    expect(years(data.items)[1].entries.find((e) => e.id === "late")!.kind).toBe("event");
  });

  it("lists only what the filter leaves, and still says how many there are", () => {
    const some = chronicleOf(r, r.events.filter((e) => e.ev.track === "b"), { filtered: true });
    expect(years(some.items).flatMap((y) => y.entries.map((e) => e.id))).toEqual(["big", "second"]);
    expect([some.shown, some.total]).toEqual([2, 7]);
    expect(chronicleOf(r, []).items).toEqual([]);
  });
});

describe("a row", () => {
  const r = resolved([
    ev("battle", "904PA", { category: "war" }),
    ev("plain", "904PA", { track: undefined }),
    ev("about", "~904PA", { track: "b", category: "gone" }),
    ev("reign", "904PA", { end: "919PA", category: "realm" }),
    ev("short", "904PA", { end: "905PA" }),
    ev("going", "904PA", { ongoing: true, track: "b" }),
    ev("day", "904-3-14PA"),
    ev("said", { year: 904, suffix: "PA", label: "Spring of 904" }),
  ]);
  const row = (id: string) => years(chronicleOf(r, r.events).items)[0].entries.find((e) => e.id === id)!;

  it("gives the full name, then the track and the category: the heading already says the year", () => {
    expect(row("battle")).toEqual({ id: "battle", name: "Name of battle", meta: "Alpha · War", color: "#aa0000", kind: "event", tone: "plain" });
  });

  it("leaves out what an event does not have", () => {
    expect(row("plain").meta).toBe("");
    expect(row("plain").color).toBeNull();
    expect(row("about").meta).toBe("about this year · Beta");
  });

  it("says a period's years and how long it ran, and that one is still going", () => {
    expect(row("reign").meta).toBe("904 – 919 PA · 15 years · Alpha · Realm");
    expect(row("short").meta).toBe("904 – 905 PA · 1 year · Alpha");
    expect(row("going").meta).toBe("still going · Beta");
    // A period takes its track's colour when it has no other, as its bar does on the timeline.
    expect(row("reign").color).toBe("#111111");
  });

  it("writes a date that is finer than a year, and the author's own words", () => {
    expect(row("day").meta).toMatch(/^14 \S.*904PA · Alpha$/);
    expect(row("said").meta).toBe("Spring of 904 · Alpha");
  });
});

describe("eras and skipped years", () => {
  const eras = [era("stone", "1PA", "899PA", { color: "#777777" }), era("steel", "900PA", "909PA"), era("now", "910PA"), era("other", "905PA", "906PA", { band: "side" })];
  const r = resolved([ev("a", "898PA"), ev("b", "900PA"), ev("c", "903PA"), ev("d", "904PA"), ev("e", "920PA"), ev("f", "932PA")], { eras });

  it("heads the list with the era in force, and each era where it begins", () => {
    expect(outline(chronicleOf(r, r.events, { bands: ["eras"] }).items)).toEqual([
      "era: Age of stone (1 – 899 PA)",
      "898 PA",
      "gap: 899 PA: no events",
      "era: Age of steel (900 – 909 PA)",
      "900 PA",
      "gap: 901 – 902 PA: no events",
      "903 PA",
      "904 PA",
      // More than ten years skipped: the headings say it, and an era that began in between still gets its line.
      "era: Age of now (910 PA – present)",
      "920 PA",
      "932 PA",
    ]);
    expect(chronicleOf(r, r.events, { bands: ["eras"] }).items.find((it) => it.kind === "era")).toMatchObject({ id: "stone", color: "#777777" });
  });

  it("shows the eras of the bands asked for: every band unless told, none when the strip is off", () => {
    const all = outline(chronicleOf(r, r.events).items);
    expect(all).toContain("era: Age of other (905 – 906 PA)");
    expect(outline(chronicleOf(r, r.events, { bands: [] }).items).some((line) => line.startsWith("era"))).toBe(false);
  });

  it("names up to ten skipped years, and no more", () => {
    const edge = resolved([ev("a", "900PA"), ev("b", "911PA"), ev("c", "923PA")]);
    expect(outline(chronicleOf(edge, edge.events).items)).toEqual(["900 PA", "gap: 901 – 910 PA: no events", "911 PA", "923 PA"]);
  });

  it("counts across the turn of the calendar, which has no year zero", () => {
    const turn = resolved([ev("a", "3BA"), ev("b", "1PA"), ev("c", "2BA", { end: "2PA" })]);
    expect(outline(chronicleOf(turn, turn.events).items)).toEqual(["3 BA", "2 BA", "gap: 1 BA: no events", "1 PA"]);
    const row = years(chronicleOf(turn, turn.events).items)[1].entries[0];
    expect(row.meta).toBe("2 BA – 2 PA · 3 years · Alpha");
    const y1 = turn.axisCal.yearOf(turn.events.find((e) => e.ev.id === "b")!.start);
    expect(ids(underWay(turn, turn.events, y1).running)).toEqual(["c"]);
    expect(ids(underWay(turn, turn.events, y1 + 1).ending)).toEqual(["c"]);
  });

  it("says a gap is the filter's when one is on", () => {
    const some = chronicleOf(r, r.events.filter((e) => e.ev.id !== "c"), { bands: [], filtered: true });
    expect(outline(some.items)).toEqual(["898 PA", "gap: 899 PA: no events with this filter", "900 PA", "gap: 901 – 903 PA: no events with this filter", "904 PA", "920 PA", "932 PA"]);
  });

  it("does not open on an era that ended before the first year listed", () => {
    const late = r.events.filter((e) => e.start >= r.axisCal.yearStart(r.axisCal.yearOf(r.events.find((q) => q.ev.id === "e")!.start)));
    expect(outline(chronicleOf(r, late, { bands: ["eras"] }).items)).toEqual(["era: Age of now (910 PA – present)", "920 PA", "932 PA"]);
  });
});

describe("the year the list opens on", () => {
  const r = resolved([ev("first", "1PA"), ev("last", "927PA")]);
  const cal = r.axisCal;

  it("is the year the window starts with, though the log scale gives its first day back a hair early or late", () => {
    const scale = makeScale("log", r.now);
    const all = Array.from({ length: 926 }, (_, y) => y);
    const back = all.map((y) => scale.toDay(scale.toU(cal.yearStart(y))));
    // The scale does miss on both sides, or this would prove nothing.
    expect(back.some((day, y) => day > cal.yearStart(y))).toBe(true);
    expect(back.some((day, y) => day < cal.yearStart(y))).toBe(true);
    expect(back.map((day) => firstWholeYear(cal, day))).toEqual(all);
  });

  it("is the next one when the window starts part of the way into a year", () => {
    expect(firstWholeYear(cal, cal.yearStart(461) + 1)).toBe(462);
    expect(firstWholeYear(cal, cal.yearStart(462) - 1)).toBe(462);
    expect(firstWholeYear(cal, cal.yearStart(-3) + 200)).toBe(-2);
  });
});

describe("under way", () => {
  const r = resolved([
    ev("moment", "900PA"),
    ev("old", "880PA", { end: "904PA", category: "war" }),
    ev("long", "890PA", { end: "950PA", category: "realm", importance: 5 }),
    ev("over", "880PA", { end: "903PA" }),
    ev("begins", "904PA", { end: "910PA" }),
    ev("going", "901PA", { ongoing: true, track: "b" }),
    ev("later", "905PA", { end: "906PA" }),
  ]);
  const yearOf = (id: string) => r.axisCal.yearOf(r.events.find((e) => e.ev.id === id)!.start);
  const y904 = yearOf("begins");

  it("is every period that began before the year and has not ended before it", () => {
    const { ending, running } = underWay(r, r.events, y904);
    expect(ids(ending)).toEqual(["old"]);
    // The weightiest first, then the earliest.
    expect(ids(running)).toEqual(["long", "going"]);
  });

  it("leaves out moments, what begins that year and what the filter hides", () => {
    const { ending, running } = underWay(r, r.events.filter((e) => e.ev.track === "a"), y904 + 1);
    expect(ids(ending)).toEqual([]);
    expect(ids(running)).toEqual(["long", "begins"]);
  });

  it("makes a list: what ends that year first, then the rest by category", () => {
    const list = underWayList(r, r.events, y904);
    expect(list.title).toBe("Under way in 904 PA");
    expect(list.subtitle).toBe("3 periods that began earlier and still run");
    expect(list.sections.map((s) => s.title)).toEqual(["Ending in 904 PA (1)", "Realm (1)", "No category (1)"]);
    expect(list.sections.map((s) => s.rows.map((row) => row.meta))).toEqual([["880 – 904 PA · Alpha · War"], ["890 – 950 PA · Alpha"], ["since 901 PA · Beta"]]);
    expect(underWayList(r, [r.events.find((e) => e.ev.id === "long")!], y904).subtitle).toBe("1 period that began earlier and still runs");
  });
});

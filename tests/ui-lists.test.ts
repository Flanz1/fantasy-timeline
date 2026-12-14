// The lists behind a "+N events" button and a lane's "+N periods…" chip, as plain data: their titles, their sections
// and what each row says. How the panel looks and closes is checked in the browser (e2e/).

import { describe, expect, it } from "vitest";
import { resolveDoc, type REvent, type Resolved } from "../src/core/model";
import type { DateValue, TimelineEvent } from "../src/core/types";
import { eventRow, eventWhen, groupList, groupSummary, periodList } from "../src/ui/lists";
import { docWith } from "./view-harness";

const TRACKS = [
  { id: "a", name: "Alpha", color: "#111111" },
  { id: "b", name: "Beta" },
];
const CATEGORIES = [
  { id: "war", name: "War", color: "#aa0000" },
  { id: "realm", name: "Realm" },
  { id: "faith", name: "Faith", color: "#00aa00" },
];
const ev = (id: string, start: DateValue, more: Partial<TimelineEvent> = {}): TimelineEvent => ({ id, name: `Name of ${id}`, start, track: "a", ...more });

function resolved(events: TimelineEvent[]): Resolved {
  return resolveDoc(docWith({ tracks: TRACKS, categories: CATEGORIES, events }));
}
const pick = (r: Resolved, ...ids: string[]): REvent[] => ids.map((id) => r.events.find((e) => e.ev.id === id)!);
const yearSpan = (r: Resolved, from: number, to: number) => ({ start: r.axisCal.yearStart(from - 1), end: r.axisCal.yearStart(to) - 1 });

describe("a row", () => {
  const r = resolved([
    ev("battle", "904PA", { category: "war" }),
    ev("plain", "905PA"),
    ev("own", "906PA", { category: "war", color: "#123456" }),
    ev("reign", "910PA", { end: "919PA", category: "realm" }),
    ev("going", "922PA", { ongoing: true, end: "927PA" }),
    ev("about", "~901PA", { category: "gone" }),
    ev("said", { year: 903, suffix: "PA", label: "Spring of 903" }),
  ]);
  const row = (id: string, opts?: Parameters<typeof eventRow>[2]) => eventRow(r, pick(r, id)[0], opts);

  it("gives the full name, the date and the category", () => {
    expect(row("battle")).toEqual({ id: "battle", name: "Name of battle", meta: "904 PA · War", color: "#aa0000" });
  });

  it("says so when there is no category, or the category does not exist", () => {
    expect(row("plain").meta).toBe("905 PA · No category");
    expect(row("about").meta).toBe("c. 901 PA · No category");
  });

  it("takes the colour the timeline draws with: its own, its category's, and for a period its track's; none is a ring", () => {
    expect(row("own").color).toBe("#123456");
    expect(row("plain").color).toBeNull();
    // A period falls back to its track's colour, as its bar does; an event's dot does not.
    expect(row("reign").color).toBe("#111111");
  });

  it("adds the track for a list that spans tracks, and leaves the category out of a list sorted by it", () => {
    expect(row("battle", { track: true }).meta).toBe("904 PA · Alpha · War");
    expect(row("reign", { category: false }).meta).toBe("910 – 919 PA");
  });

  it("writes when in the calendar of the axis: years, since for what is still going, the author's own words", () => {
    const when = (id: string) => eventWhen(pick(r, id)[0], r.axisCal);
    expect(when("reign")).toBe("910 – 919 PA");
    expect(when("going")).toBe("since 922 PA");
    expect(when("said")).toBe("Spring of 903");
  });
});

describe("the list of a group", () => {
  const r = resolved([ev("h1", "904PA", { category: "war" }), ev("h2", "905PA"), ev("l1", "904PA", { category: "faith" })]);

  it("is titled by track and range, counts what starts there, and lists the unlabelled before the labelled", () => {
    const list = groupList(r, { trackName: "Alpha", ...yearSpan(r, 904, 905), hidden: pick(r, "h1", "h2"), labelled: pick(r, "l1") });
    expect(list.title).toBe("Alpha · 904 – 905 PA");
    expect(list.subtitle).toBe("3 events start here");
    expect(list.sections.map((s) => s.title)).toEqual(["Without a label on the track (2)", "Labelled on the track (1)"]);
    expect(list.sections.map((s) => s.rows.map((row) => row.id))).toEqual([["h1", "h2"], ["l1"]]);
    expect(list.sections[0].rows[0].meta).toBe("904 PA · War");
  });

  it("writes a single year as one, and leaves out a section with nothing in it", () => {
    const list = groupList(r, { trackName: "Alpha", ...yearSpan(r, 904, 904), hidden: pick(r, "h1"), labelled: [] });
    expect(list.title).toBe("Alpha · 904 PA");
    expect(list.subtitle).toBe("1 event starts here");
    expect(list.sections.map((s) => s.title)).toEqual(["Without a label on the track (1)"]);
  });

  it("has no dot in its title for a lane without a name", () => {
    expect(groupList(r, { trackName: "", ...yearSpan(r, 904, 904), hidden: pick(r, "h1"), labelled: [] }).title).toBe("904 PA");
  });

  it("sums up as a range and a count, for the way back from the details", () => {
    expect(groupSummary(r, { trackName: "Alpha", ...yearSpan(r, 904, 905), hidden: pick(r, "h1", "h2"), labelled: pick(r, "l1") })).toBe("904 – 905 PA, 3 events");
    expect(groupSummary(r, { trackName: "Alpha", ...yearSpan(r, 904, 904), hidden: pick(r, "h1"), labelled: [] })).toBe("904 PA, 1 event");
  });
});

describe("the list of a lane's periods", () => {
  const r = resolved([
    ev("faith1", "600PA", { end: "990PA", category: "faith" }),
    ev("war1", "700PA", { end: "950PA", category: "war" }),
    ev("none1", "650PA", { end: "940PA" }),
    ev("war2", "800PA", { end: "960PA", category: "war" }),
    ev("gone1", "810PA", { end: "930PA", category: "gone" }),
  ]);

  it("sorts them by category in the document's order, each with its count, those without one last", () => {
    const window = yearSpan(r, 900, 927);
    const list = periodList(r, { trackName: "Alpha", start: window.start, end: window.end + 1, periods: pick(r, "faith1", "war1", "none1", "war2", "gone1") });
    expect(list.title).toBe("Alpha · periods");
    expect(list.subtitle).toBe("5 running through 900 – 927 PA, not drawn at this zoom");
    expect(list.sections.map((s) => s.title)).toEqual(["War (2)", "Faith (1)", "No category (2)"]);
    // The order they came in (most important first, then by time) is kept inside a category.
    expect(list.sections.map((s) => s.rows.map((row) => row.id))).toEqual([["war1", "war2"], ["faith1"], ["none1", "gone1"]]);
    // The heading already names the category.
    expect(list.sections[0].rows[0].meta).toBe("700 – 950 PA");
  });

  it("names a window no wider than the timeline itself", () => {
    const list = periodList(r, { trackName: "Alpha", start: r.extent.min - 5000, end: r.extent.max + 5000, periods: pick(r, "war1") });
    expect(list.subtitle).toBe("1 running through 600 – 990 PA, not drawn at this zoom");
  });
});

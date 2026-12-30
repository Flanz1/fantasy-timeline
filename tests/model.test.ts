import { describe, expect, it } from "vitest";
import { buildCalendars } from "../src/core/calendar";
import { formatDuration } from "../src/core/format";
import { resolveDoc, slug, uniqueId } from "../src/core/model";
import type { Calendar, TimelineDoc } from "../src/core/types";
import { timelineProblems } from "../worker/src/check";

const cal: Calendar = { id: "c", name: "C", kind: "fixed", months: [{ days: 30, repeat: 12 }] };
const base = (over: Partial<TimelineDoc> = {}): TimelineDoc =>
  ({ version: 1, id: "t", title: "T", defaultCalendar: "c", calendars: [cal], events: [], ...over }) as TimelineDoc;
const ev = (id: string, extra: object = {}) => ({ id, name: id, start: "10", ...extra });
const era = (id: string, start: string, end?: string, band?: string) => ({ id, name: id, start, ...(end ? { end } : {}), ...(band ? { band } : {}) });
const warnings = (d: TimelineDoc) => resolveDoc(d).issues.filter((i) => i.severity === "warning");

describe("warnings", () => {
  it("flags an info box calendar, era strip band and globe calendar that do not exist", () => {
    const d = base({
      view: { infoBox: { calendars: ["c", "nope"] }, eraStrip: { bands: ["eras", "ghost"] } },
      integrations: { globe: { baseUrl: "https://x.test", year: { calendar: "gone" } } },
      eras: [era("e1", "1", "5")],
    } as Partial<TimelineDoc>);
    const w = warnings(d).map((i) => i.message);
    expect(w).toHaveLength(3);
    expect(w.join(" ")).toMatch(/"nope"/);
    expect(w.join(" ")).toMatch(/"ghost"/);
    expect(w.join(" ")).toMatch(/"gone"/);
    expect(resolveDoc(d).issues.every((i) => i.severity === "warning")).toBe(true);
  });

  it("flags overlapping eras in one band only", () => {
    const d = base({ eras: [era("a", "1", "50"), era("b", "40", "80"), era("c", "40", "80", "other"), era("d", "90", "95")] });
    expect(warnings(d).map((i) => i.id)).toEqual(["b"]);
  });

  it("flags parent loops, each event on the loop once", () => {
    const d = base({ events: [ev("a", { parent: "b" }), ev("b", { parent: "c" }), ev("c", { parent: "a" }), ev("d", { parent: "a" }), ev("ok", { parent: "d" })] });
    expect(warnings(d).map((i) => i.id).sort()).toEqual(["a", "b", "c"]);
  });

  it("does not stop the Worker saving, but errors still do", () => {
    const d = base({ view: { infoBox: { calendars: ["nope"] } } } as Partial<TimelineDoc>);
    expect(timelineProblems(d, "t")).toEqual([]);
    expect(timelineProblems(base({ events: [ev("a", { track: "x" })] }), "t")).toHaveLength(1);
  });
});

describe("parent loops at scale", () => {
  it("handles a 20,000 event chain and a tail feeding a loop quickly", () => {
    const n = 20_000;
    const events = Array.from({ length: n }, (_, i) => ev(`e${i}`, i < n - 1 ? { parent: `e${i + 1}` } : {}));
    const t0 = performance.now();
    expect(warnings(base({ events }))).toEqual([]);
    // Tail e0..e9 feeds the loop e10 -> e11 -> e12 -> e10.
    const tail = Array.from({ length: 13 }, (_, i) => ev(`e${i}`, { parent: i === 12 ? "e10" : `e${i + 1}` }));
    const rest = events.slice(13).map((e) => ({ ...e, parent: undefined }));
    expect(warnings(base({ events: [...tail, ...rest] })).map((i) => i.id)).toEqual(["e10", "e11", "e12"]);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe("era overlap boundaries", () => {
  it("allows adjacent inclusive spans", () => {
    expect(warnings(base({ eras: [era("a", "1", "10"), era("b", "11", "20")] }))).toEqual([]);
  });
  it("flags spans that share one day", () => {
    expect(warnings(base({ eras: [era("a", "1", "10"), era("b", "10", "20")] })).map((i) => i.id)).toEqual(["b"]);
  });
  it("counts an open-ended era's full starting period in extent and default now", () => {
    const r = resolveDoc(base({ eras: [era("open", "20")] }));
    expect(r.eras[0].end).toBe(20 * 360 - 1);
    expect(r.now).toBe(20 * 360 - 1);
    expect(r.extent.max).toBe(20 * 360 - 1);
    const afterNow = resolveDoc(base({ now: "10", eras: [era("future", "20")] }));
    expect(afterNow.eras[0].end).toBe(20 * 360 - 1);
    expect(afterNow.extent.max).toBe(20 * 360 - 1);
  });
});

describe("no usable calendar", () => {
  it("resolves to an empty timeline with an issue instead of throwing", () => {
    const d = base({ calendars: [], events: [ev("a")] });
    const r = resolveDoc(d);
    expect(r.usable).toBe(false);
    expect(r.events).toEqual([]);
    expect(r.eras).toEqual([]);
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]).toMatchObject({ severity: "error", kind: "calendar" });
    expect(r.issues[0].message).not.toBe("");
  });

  it("is still refused by the Worker check", () => {
    expect(timelineProblems(base({ calendars: [] }), "t")).toHaveLength(1);
  });

  it("is usable with a working calendar", () => {
    expect(resolveDoc(base()).usable).toBe(true);
  });
});

describe("slug", () => {
  it("is always one the schema takes, or empty", () => {
    expect(["(old)", "Époque", "Ages of Man", "--", "Эпоха"].map((s) => slug(s))).toEqual(["old", "epoque", "ages-of-man", "", ""]);
    expect(slug(`${"a".repeat(63)} b`, 64)).toBe("a".repeat(63));
  });
});

describe("uniqueId", () => {
  it("makes a slug", () => expect(uniqueId("Battle of Greyfields!", [])).toBe("battle-of-greyfields"));
  it("strips accents", () => expect(uniqueId("Café Ünï", [])).toBe("cafe-uni"));
  it("falls back to item", () => expect(uniqueId("???", [])).toBe("item"));
  it("numbers a taken id", () => {
    expect(uniqueId("a b", ["a-b"])).toBe("a-b-2");
    expect(uniqueId("a b", ["a-b", "a-b-2"])).toBe("a-b-3");
  });
  it("keeps ids within 48 characters", () => {
    const long = "x".repeat(100);
    expect(uniqueId(long, [])).toHaveLength(48);
    const taken = uniqueId(long, []);
    expect(uniqueId(long, [taken]).length).toBeLessThanOrEqual(48);
  });
});

describe("formatDuration", () => {
  const set = buildCalendars([cal], "c"); // 360-day year, 30-day months
  const c = set.defaultCal;
  it("counts days inclusively", () => {
    expect(formatDuration(c, 0, 0)).toBe("1 day");
    expect(formatDuration(c, 0, 9)).toBe("10 days");
  });
  it("uses months from two up", () => expect(formatDuration(c, 0, 89)).toBe("3 months"));
  it("says 1 year and N years", () => {
    expect(formatDuration(c, 0, 359)).toBe("1 year");
    expect(formatDuration(c, 0, 360 * 5 - 1)).toBe("5 years");
  });
  it("groups thousands", () => expect(formatDuration(c, 0, 360 * 2000 - 1)).toBe("2,000 years"));
});

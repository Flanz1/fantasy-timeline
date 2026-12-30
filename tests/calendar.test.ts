import { describe, expect, it } from "vitest";
import { buildCalendars, leapCycle, leapTokens, parseDate, spanOf, type CalendarSet } from "../src/core/calendar";
import { formatDay, formatRange, formatSpanCompact, formatYear, formatYearsCompact, toDateString } from "../src/core/format";
import { resolveDoc } from "../src/core/model";
import type { Calendar, TimelineDoc } from "../src/core/types";
import inara from "../content/timelines/inara.timeline.json";

const doc = inara as unknown as TimelineDoc;
const set = buildCalendars(doc.calendars, doc.defaultCalendar);
const day = (s: string, cs: CalendarSet = set) => spanOf(parseDate(s, cs));
const cal = (id: string) => set.cals.get(id)!;

describe("the Common Calendar", () => {
  it("builds without problems", () => {
    expect(set.problems).toEqual([]);
  });

  it("has 400-day years and no year zero", () => {
    expect(day("1PA")).toMatchObject({ start: 0, end: 399 });
    expect(day("1BA")).toMatchObject({ start: -400, end: -1 });
    expect(day("927PA").start).toBe(926 * 400);
    expect(() => day("0PA")).toThrow(/no year 0/);
  });

  it("reads months and days", () => {
    expect(day("927-3PA")).toMatchObject({ start: 926 * 400 + 80, end: 926 * 400 + 119 });
    expect(day("927-3-14PA").start).toBe(926 * 400 + 80 + 13);
    expect(() => day("927-11PA")).toThrow(/10 months/);
    expect(() => day("927-3-41PA")).toThrow(/40 days/);
  });

  it("reads the wiki's own notation", () => {
    expect(day("2.8M BA").start).toBe(-2_800_000 * 400);
    expect(day("~2.8M BA").approx).toBe(true);
    expect(day("700000BA").start).toBe(-700_000 * 400);
    expect(day("644PA@common").start).toBe(643 * 400);
  });

  it("rejects what is not a date", () => {
    expect(() => day("sometime in spring")).toThrow(/not a date/);
    expect(() => day("12XY")).toThrow(/not a year suffix/);
    expect(() => day("12PA@nowhere")).toThrow(/no calendar/);
  });

  it("formats years the way the wiki writes them", () => {
    const c = cal("common");
    expect(formatYear(c, c.yearOf(day("644PA").start))).toBe("644PA");
    expect(formatYear(c, c.yearOf(day("1BA").start))).toBe("1BA");
    expect(formatYear(c, c.yearOf(day("2.8M BA").start))).toBe("2.8M BA");
    expect(formatDay(c, day("927-3-14PA").start, "day")).toBe("14 Month 3, 927PA");
  });
});

describe("other calendars", () => {
  it("counts 927PA as Zuhuri year 1551", () => {
    const z = cal("zuhuri");
    expect(formatYear(z, z.yearOf(day("927PA").start))).toBe("1551");
    expect(day("1551@zuhuri")).toEqual({ ...day("927PA"), approx: false });
    expect(formatDay(z, day("927-1-11PA").start, "month")).toBe("Ray 2, 1551");
  });

  it("puts the Elven intercalary days last", () => {
    const months = cal("elven").monthsIn(0);
    expect(months.map((m) => m.days)).toEqual([90, 90, 90, 90, 40]);
    expect(months[4]).toMatchObject({ start: 360, intercalary: true });
  });

  it("walks lunar months without gaps or overlaps", () => {
    const a = cal("alder");
    let expected = a.yearStart(-3);
    for (let y = -3; y < 6; y++) {
      expect(a.yearStart(y)).toBe(expected);
      for (const m of a.monthsIn(y)) {
        expect(a.yearStart(y) + m.start).toBe(expected);
        expect([39, 40]).toContain(m.days);
        expected += m.days;
      }
    }
    expect(a.yearOf(a.yearStart(4) - 1)).toBe(3);
    expect(a.yearOf(a.yearStart(4))).toBe(4);
  });

  it("flags an unanchored observed year as approximate", () => {
    const r = cal("rakhian");
    expect(day("0@rakhian").start).toBe(day("881BA").start);
    expect(day("0@rakhian").approx).toBe(false);
    expect(day("5@rakhian")).toMatchObject({ start: day("881BA").start + 5 * 3104, approx: true });
    expect(r.yearOf(day("881BA").start + 5 * 3104 - 1)).toBe(4);
    expect(() => day("5-2@rakhian")).toThrow(/no months/);
  });

  it("interpolates between observed anchors", () => {
    const defs: Calendar[] = [
      doc.calendars[0],
      {
        id: "obs",
        name: "Observed",
        kind: "observed",
        epoch: "1PA",
        yearCount: { zeroYear: true },
        nominalYearDays: 1000,
        anchors: [{ year: 10, at: "31PA" }],
      },
    ];
    const s = buildCalendars(defs, "common");
    expect(s.problems).toEqual([]);
    const o = s.cals.get("obs")!;
    expect(o.yearStart(10)).toBe(30 * 400);
    expect(o.yearStart(5)).toBe(15 * 400);
    expect(o.yearStart(11)).toBe(30 * 400 + 1000);
    for (const y of [-4, 0, 3, 10, 17]) expect(o.yearOf(o.yearStart(y))).toBe(y);
    expect(spanOf(parseDate("10@obs", s)).approx).toBe(false);
  });

  it("applies leap rules against the written year", () => {
    const defs: Calendar[] = [
      {
        id: "greg",
        name: "Gregorian-like",
        kind: "fixed",
        yearCount: { after: { suffix: "AD" }, before: { suffix: "BC" } },
        months: [{ id: "jan", days: 31 }, { id: "feb", days: 28 }, { days: 306 }],
        leap: [{ month: "feb", days: 1, rule: "4,!100,400" }],
      },
    ];
    const s = buildCalendars(defs, "greg");
    const g = s.cals.get("greg")!;
    const len = (n: number) => g.yearStart(n) - g.yearStart(n - 1); // length of year n AD
    expect([len(1), len(4), len(100), len(400), len(2024), len(1900)]).toEqual([365, 366, 365, 366, 366, 365]);
    expect(g.yearStart(400) - g.yearStart(0)).toBe(146097);
    expect(spanOf(parseDate("4-feb-29AD", s)).start).toBe(g.yearStart(3) + 31 + 28);
    expect(() => spanOf(parseDate("5-feb-29AD", s))).toThrow(/28 days/);
    for (const d of [-800000, -1, 0, 59, 146096, 146097, 739000]) {
      const p = g.partsOf(d);
      expect(g.yearStart(p.y) + p.month!.start + p.dayOfMonth! - 1).toBe(d);
    }
  });

  it("works out how long leap rules take to repeat, up to a cap", () => {
    expect(leapTokens("4,!100,400")).toEqual([{ n: 4, off: false }, { n: 100, off: true }, { n: 400, off: false }]);
    expect(leapCycle([4, 100, 400], 1_000)).toBe(400);
    expect(leapCycle([4, 0, NaN, 1.5, 6], 1_000)).toBe(12);
    expect(leapCycle([7, 11, 13, 17], 1_000)).toBe(1001); // Stops at the first value over the cap.
    expect(leapCycle([3], 100, 4)).toBe(12);
    // The engine's own cap: a cycle of exactly 1,000,000 years builds, one past it does not.
    const leapEvery = (rule: string) => buildCalendars([{ id: "c", name: "C", kind: "fixed", months: [{ days: 1 }], leap: [{ month: 1, days: 1, rule }] }], "c");
    expect(leapEvery("1000000").problems).toEqual([]);
    expect(() => leapEvery("1000000,3")).toThrow('Calendar "c": leap rules repeat only every 3000000 years, which is too long.');
    expect(() => leapEvery("4,0")).toThrow('Calendar "c": leap rule "4,0" is not valid.');
  });

  it("reports calendars that cannot be placed", () => {
    const loop = buildCalendars(
      [
        doc.calendars[0],
        { id: "a", name: "A", kind: "fixed", epoch: "1@b", months: [{ days: 10 }] },
        { id: "b", name: "B", kind: "fixed", epoch: "1@a", months: [{ days: 10 }] },
      ],
      "common",
    );
    expect(loop.problems.join(" ")).toMatch(/loop/);
    expect([...loop.cals.keys()]).toEqual(["common"]);
  });

  it("rejects sub-day lunar/observed periods and overly dense observed anchors", () => {
    const subLunar = buildCalendars([doc.calendars[0], { id: "l", name: "L", kind: "lunar", epoch: "1PA", lunation: 0.5, monthsPerYear: 12 }], "common");
    expect(subLunar.cals.has("l")).toBe(false);
    expect(subLunar.problems.join(" ")).toMatch(/at least 1 day/);

    const subObs = buildCalendars([doc.calendars[0], { id: "o", name: "O", kind: "observed", epoch: "1PA", nominalYearDays: 0.5 }], "common");
    expect(subObs.cals.has("o")).toBe(false);
    expect(subObs.problems.join(" ")).toMatch(/at least 1 day/);

    const dense = buildCalendars(
      [
        doc.calendars[0],
        { id: "o", name: "O", kind: "observed", epoch: "1PA", yearCount: { zeroYear: true }, nominalYearDays: 100, anchors: [{ year: 1000, at: "2PA" }] },
      ],
      "common",
    );
    expect(dense.cals.has("o")).toBe(false);
    expect(dense.problems.join(" ")).toMatch(/fewer than one day per year/);
  });

  it("rejects out-of-range years and terminates on extreme days", () => {
    expect(() => day("100000000000000000000PA")).toThrow(/whole number/);
    expect(() => spanOf(parseDate({ year: 1e20 }, set))).toThrow(/whole number/);
    expect(() => spanOf(parseDate({ year: Number.MAX_SAFE_INTEGER }, set))).toThrow(/out of range/);
    expect(() => cal("alder").yearOf(Number.POSITIVE_INFINITY)).toThrow(/out of range/);
    expect(() => cal("rakhian").yearOf(Number.NaN)).toThrow(/out of range/);
    expect(Number.isFinite(cal("alder").yearOf(1e18))).toBe(true);
    expect(Number.isFinite(cal("rakhian").yearOf(1e18))).toBe(true);
  });

  it("keeps negative multiplier dates distinct from a calendar's after suffix", () => {
    const s = buildCalendars(
      [
        {
          id: "m",
          name: "M",
          kind: "fixed",
          yearCount: { after: { suffix: "M" } },
          months: [{ days: 100 }],
        },
      ],
      "m",
    );
    const c = s.defaultCal;
    const before = toDateString(c, c.yearStart(-2_000_000), "year", { defaultCal: c });
    expect(before).toBe("-2M");
    expect(spanOf(parseDate(before, s)).start).toBe(c.yearStart(-2_000_000));
    expect(spanOf(parseDate("500M", s)).start).toBe(c.yearStart(499));

    const sb = buildCalendars(
      [
        {
          id: "mb",
          name: "MB",
          kind: "fixed",
          yearCount: { before: { suffix: "M" } },
          months: [{ days: 100 }],
        },
      ],
      "mb",
    );
    const cb = sb.defaultCal;
    const after = toDateString(cb, cb.yearStart(1_999_999), "year", { defaultCal: cb });
    expect(after).toBe("2000000");
    expect(spanOf(parseDate(after, sb)).start).toBe(cb.yearStart(1_999_999));
  });

  it("rejects invalid fixed month counts, days, leap days, and cycle overflow", () => {
    const check = (calDef: Calendar) => buildCalendars([doc.calendars[0], calDef], "common");
    expect(check({ id: "z", name: "Z", kind: "fixed", epoch: "1PA", months: [{ days: 0 }] }).cals.has("z")).toBe(false);
    expect(check({ id: "f", name: "F", kind: "fixed", epoch: "1PA", months: [{ days: 10.5 }] }).cals.has("f")).toBe(false);
    expect(check({ id: "r0", name: "R0", kind: "fixed", epoch: "1PA", months: [{ days: 10, repeat: 0 }] }).cals.has("r0")).toBe(false);
    expect(check({ id: "huge", name: "Huge", kind: "fixed", epoch: "1PA", months: [{ days: 10, repeat: 1e9 }] }).cals.has("huge")).toBe(false);
    expect(
      check({ id: "neg", name: "Neg", kind: "fixed", epoch: "1PA", months: [{ days: 10 }], leap: [{ month: 1, days: -10, rule: "2" }] }).cals.has("neg"),
    ).toBe(false);
    expect(
      check({
        id: "ovf",
        name: "Ovf",
        kind: "fixed",
        epoch: "1PA",
        months: [{ days: Number.MAX_SAFE_INTEGER }, { days: 1 }],
      }).cals.has("ovf"),
    ).toBe(false);
  });

  it("rejects observed anchors with both negative year and suffix or conflicting epoch year", () => {
    const negSuffix = buildCalendars(
      [
        doc.calendars[0],
        {
          id: "o",
          name: "O",
          kind: "observed",
          epoch: "1PA",
          yearCount: { after: { suffix: "A" } },
          nominalYearDays: 100,
          anchors: [{ year: -5, suffix: "A", at: "10PA" }],
        },
      ],
      "common",
    );
    expect(negSuffix.cals.has("o")).toBe(false);
    expect(negSuffix.problems.join(" ")).toMatch(/both a negative year and a suffix/);

    const conflict = buildCalendars(
      [
        doc.calendars[0],
        {
          id: "o",
          name: "O",
          kind: "observed",
          epoch: "1PA",
          yearCount: { zeroYear: true },
          nominalYearDays: 100,
          anchors: [{ year: 0, at: "2PA" }],
        },
      ],
      "common",
    );
    expect(conflict.cals.has("o")).toBe(false);
    expect(conflict.problems.join(" ")).toMatch(/epoch year to a different day/);

    const matching = buildCalendars(
      [
        doc.calendars[0],
        {
          id: "o",
          name: "O",
          kind: "observed",
          epoch: "1PA",
          yearCount: { zeroYear: true },
          nominalYearDays: 100,
          anchors: [{ year: 0, at: "1PA" }],
        },
      ],
      "common",
    );
    expect(matching.cals.has("o")).toBe(true);
    expect(matching.problems).toEqual([]);
  });
});

describe("date strings", () => {
  it("round-trip through toDateString", () => {
    for (const id of ["common", "zuhuri", "elven", "alder"]) {
      const c = cal(id);
      for (const d of [-1_120_000_000, -352_401, -1, 0, 1, 370_493, 370_799]) {
        for (const precision of ["year", "month", "day"] as const) {
          const s = toDateString(c, d, precision, { defaultCal: set.defaultCal });
          const span = spanOf(parseDate(s, set));
          expect(span.start, `${id} ${d} ${precision} → ${s}`).toBeLessThanOrEqual(d);
          expect(span.end, `${id} ${d} ${precision} → ${s}`).toBeGreaterThanOrEqual(d);
          if (precision === "day") expect(span.start).toBe(d);
        }
      }
    }
  });

  it("formats a range in another calendar", () => {
    const s = day("644PA");
    const e = day("652PA");
    expect(formatRange(cal("common"), s.start, e.end, "year")).toBe("644PA – 652PA");
    expect(formatRange(cal("zuhuri"), s.start, e.end, "year")).toBe("1268 – 1276");
    expect(formatRange(cal("rakhian"), s.start, e.end, "day")).toMatch(/^\d+ – \d+$/);
  });

  it("writes the years of a period compactly, saying which side of the count once", () => {
    const c = cal("common");
    expect(formatYearsCompact(c, day("910PA").start, day("919PA").end)).toBe("910 – 919 PA");
    expect(formatYearsCompact(c, day("922PA").start, day("922-3PA").end)).toBe("922 PA");
    expect(formatYearsCompact(c, day("30BA").start, day("12BA").end)).toBe("30 – 12 BA");
    expect(formatYearsCompact(c, day("30BA").start, day("12PA").end)).toBe("30 BA – 12 PA");
    // A calendar that writes no suffix after its years.
    expect(formatYearsCompact(cal("zuhuri"), day("644PA").start, day("652PA").end)).toBe("1268 – 1276");
  });

  it("shortens millions of years only when no digit is lost", () => {
    const c = cal("common");
    const span = (a: string, b: string) => formatYearsCompact(c, day(a).start, day(b).end);
    expect(span("2800000BA", "2800000BA")).toBe("2.8M BA");
    expect(span("2799000BA", "2799000BA")).toBe("2.799M BA");
    expect(span("2799990BA", "2799990BA")).toBe("2799990 BA");
    expect(span("2800000BA", "2798000BA")).toBe("2.8M – 2.798M BA");
  });

  it("writes a stretch of years as years, and part of one year by its days", () => {
    const c = cal("common");
    expect(formatSpanCompact(c, day("900PA").start, day("909PA").end)).toBe("900 – 909 PA");
    expect(formatSpanCompact(c, day("905PA").start, day("905PA").end)).toBe("905 PA");
    expect(formatSpanCompact(c, day("905-1-3PA").start, day("905-1-9PA").end)).toBe(formatRange(c, day("905-1-3PA").start, day("905-1-9PA").end, "day"));
    expect(formatSpanCompact(c, day("905-6-3PA").start, day("908-2-9PA").end)).toBe("905 – 908 PA");
  });
});

describe("resolving the sample", () => {
  const r = resolveDoc(doc);
  // Errors only: the sample is a live timeline, and one with warnings can be saved (tests/model-rules.test.ts prints them).
  it("has no errors", () => {
    expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(r.events).toHaveLength(doc.events.length);
    expect(r.eras).toHaveLength(doc.eras!.length);
  });

  it("closes open eras and ongoing events at now", () => {
    expect(r.now).toBe(927 * 400 - 1);
    expect(r.eras.find((e) => e.era.id === "modern-age")).toMatchObject({ end: r.now, open: true });
    expect(r.events.find((e) => e.ev.id === "garmish-civil-war")).toMatchObject({ end: r.now, point: false });
    expect(r.events.find((e) => e.ev.id === "wolfsplague")).toMatchObject({ point: true, start: 909 * 400, end: 910 * 400 - 1 });
  });

  it("reports bad content without throwing", () => {
    const bad: TimelineDoc = {
      ...doc,
      events: [
        ...doc.events,
        { id: "x", name: "X", start: "never" },
        { id: "y", name: "Y", start: "900PA", end: "800PA" },
        { id: "z", name: "Z", start: "900PA", track: "nowhere" },
      ],
    };
    const rb = resolveDoc(bad);
    expect(rb.issues.filter((i) => i.severity === "error").map((i) => i.id)).toEqual(["x", "y", "z"]);
    expect(rb.events).toHaveLength(doc.events.length + 1);
  });
});

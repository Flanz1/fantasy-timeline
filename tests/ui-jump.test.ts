// Jump to year: what counts as a year, and which day it stands for.

import { describe, expect, it } from "vitest";
import { resolveDoc } from "../src/core/model";
import { parseYear } from "../src/ui/jump";
import { docWith } from "./view-harness";

const r = resolveDoc(docWith({ events: [{ id: "x", name: "X", start: "905PA" }] }));
const cal = r.axisCal;
const day = (text: string) => parseYear(text, r.set, cal);
/** The year a text is read as, as the axis writes it. */
const year = (text: string) => {
  const d = day(text);
  return d === null ? null : cal.yearNumber(cal.yearOf(d));
};

describe("reading a year", () => {
  it("takes a bare number as a year counted forward, and the calendar's suffixes either way round", () => {
    expect(year("904")).toEqual({ n: 904, side: "after" });
    expect(year("904 PA")).toEqual({ n: 904, side: "after" });
    expect(year("904PA")).toEqual({ n: 904, side: "after" });
    expect(year("12 BA")).toEqual({ n: 12, side: "before" });
    expect(year("12 ba")).toEqual({ n: 12, side: "before" });
  });

  it("gives the first day of that year", () => {
    expect(day("904")).toBe(cal.yearStart(cal.yearOf(day("904")!)));
    expect(day("904 PA")).toBe(day("904"));
  });

  it("forgives spaces, a circa mark and a minus sign", () => {
    expect(day("  904   PA ")).toBe(day("904PA"));
    expect(day("~904PA")).toBe(day("904PA"));
    expect(day("~ 904 PA")).toBe(day("904PA"));
    expect(year("-12")).toEqual({ n: 12, side: "before" });
    expect(year("−12")).toEqual({ n: 12, side: "before" });
  });

  it("reads a month or a day too, as a timeline's dates are written", () => {
    expect(day("904-3PA")!).toBeGreaterThan(day("904PA")!);
    expect(cal.yearOf(day("904-3-14PA")!)).toBe(cal.yearOf(day("904PA")!));
  });

  it("is null for anything that is not a date", () => {
    for (const text of ["", "   ", "banana", "904 XX", "9o4", "904 PA BA", "904.5", "PA", "904@nowhere"]) expect(day(text), text).toBeNull();
  });
});

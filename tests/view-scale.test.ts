// The two time scales the view pans and zooms in, and the text colour picked for a data colour.

import { describe, expect, it } from "vitest";
import { makeScale } from "../src/view/scale";
import { contrastOn } from "../src/view/metrics";

const NOW = 371_000; // Any day will do; the log scale is measured back from it.
const YEAR = 400;

describe("makeScale", () => {
  it("linear: u is the day", () => {
    const s = makeScale("linear", NOW);
    for (const d of [-1e9, -5, 0, 12.5, NOW, 1e7]) {
      expect(s.toU(d)).toBe(d);
      expect(s.toDay(d)).toBe(d);
    }
  });

  it("log: puts now at 0 and reads back every day it maps, past and future", () => {
    const s = makeScale("log", NOW);
    expect(s.toU(NOW)).toBe(0);
    for (const d of [NOW - 1e12, NOW - 1e9, NOW - 1e6, NOW - 8000, NOW - 1, NOW, NOW + 1, NOW + 1e6]) {
      // Exact up to floating point, relative to how far the day is from now.
      expect(Math.abs(s.toDay(s.toU(d)) - d)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(d - NOW)));
    }
  });

  it("log: keeps time in order", () => {
    const s = makeScale("log", NOW);
    const days = [NOW - 1e12, NOW - 1e9, NOW - 1e6, NOW - 1e4, NOW - 10, NOW, NOW + 10, NOW + 1e6];
    const us = days.map((d) => s.toU(d));
    for (let i = 1; i < us.length; i++) expect(us[i]).toBeGreaterThan(us[i - 1]);
  });

  it("log: is close to linear over the recent past and in the future", () => {
    const s = makeScale("log", NOW);
    expect(s.toU(NOW - 100)).toBeCloseTo(-100, -1);
    expect(s.toU(NOW - 100) / -100).toBeGreaterThan(0.99);
    expect(s.toU(NOW + 5000)).toBe(5000);
  });

  it("log: squeezes the deep past, so a million years back takes little more room than a thousand", () => {
    const s = makeScale("log", NOW);
    const recent = s.toU(NOW) - s.toU(NOW - 1000 * YEAR);
    const deep = s.toU(NOW - 1000 * YEAR) - s.toU(NOW - 1_000_000 * YEAR);
    // Linear, the deep stretch would be 999 times as long.
    expect(deep / recent).toBeLessThan(2);
  });
});

describe("contrastOn", () => {
  it("picks dark text on a light colour and light text on a dark one", () => {
    const onLight = contrastOn("#f5f0c0");
    const onDark = contrastOn("#1a1440");
    expect(onLight).not.toBe(onDark);
    expect(onDark).toBe("#ffffff");
  });

  it("falls back to white for a colour it cannot read", () => {
    expect(contrastOn("not a colour")).toBe("#ffffff");
  });
});

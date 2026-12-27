// Axis ticks: which years get a label, and when months and days appear. Inara's Common Calendar: 400 days a year,
// ten months of forty, no year 0. Internally year y is written y + 1 PA, so 900PA starts at yearStart(899).

import { describe, expect, it } from "vitest";
import { buildCalendars, type CalendarRt } from "../src/core/calendar";
import type { Calendar } from "../src/core/types";
import { makeScale } from "../src/view/scale";
import { makeTicks, type Tick } from "../src/view/ticks";
import inara from "../content/timelines/inara.timeline.json";

const cal: CalendarRt = buildCalendars(inara.calendars as Calendar[], "common").defaultCal;
const W = 1000;
const LABEL_GAP = 78;

/** Ticks for a linear view showing days a to b across W pixels. */
function linear(a: number, b: number): Tick[] {
  return makeTicks(cal, (d) => ((d - a) * W) / (b - a), (x) => a + (x * (b - a)) / W, W);
}

const labels = (ticks: Tick[]) => ticks.filter((t) => t.label).sort((p, q) => p.x - q.x);

describe("makeTicks", () => {
  it("labels round years with room between them, and marks the years in between", () => {
    const ticks = linear(cal.yearStart(899), cal.yearStart(927)); // 900PA to 927PA, about 36 px a year
    expect(labels(ticks).map((t) => t.label)).toEqual(["900 PA", "905 PA", "910 PA", "915 PA", "920 PA", "925 PA", "930 PA"]);
    // Every year has a tick, labelled or not, and nothing else is drawn this far out.
    expect(ticks.every((t) => t.major && !t.day)).toBe(true);
    const xs = new Set(ticks.map((t) => Math.round(t.x * 1000)));
    for (let y = 899; y <= 927; y++) expect(xs.has(Math.round(((cal.yearStart(y) - cal.yearStart(899)) * W * 1000) / (cal.yearStart(927) - cal.yearStart(899))))).toBe(true);
  });

  it("keeps ticks to the canvas and a label's width either side", () => {
    const ticks = linear(cal.yearStart(899), cal.yearStart(927));
    for (const t of ticks) {
      expect(t.x).toBeGreaterThanOrEqual(-LABEL_GAP);
      expect(t.x).toBeLessThanOrEqual(W + LABEL_GAP);
    }
  });

  it("adds month ticks when one year fills the view, named when there is room", () => {
    const ticks = linear(cal.yearStart(899), cal.yearStart(900)); // 900PA alone, 100 px a month
    expect(labels(ticks.filter((t) => t.major)).map((t) => t.label)).toEqual(["900 PA", "901 PA"]);
    const months = ticks.filter((t) => !t.major && t.x >= 0).sort((p, q) => p.x - q.x);
    // The first month starts with the year, so its tick is the year's.
    expect(months.map((t) => t.label)).toEqual(["Month 2", "Month 3", "Month 4", "Month 5", "Month 6", "Month 7", "Month 8", "Month 9", "Month 10"]);
    expect(months.map((t) => Math.round(t.x))).toEqual([100, 200, 300, 400, 500, 600, 700, 800, 900]);
    expect(ticks.some((t) => t.day)).toBe(false);
  });

  it("adds day ticks within a month, every fifth day at 25 px a day", () => {
    const a = cal.yearStart(899);
    const days = linear(a, a + 40).filter((t) => t.day); // the first month of 900PA
    expect(days.map((t) => t.label)).toEqual(["5", "10", "15", "20", "25", "30", "35", "40"]);
    expect(days.map((t) => t.x)).toEqual([100, 225, 350, 475, 600, 725, 850, 975]);
  });

  it("ticks every day when a day is wide enough", () => {
    const a = cal.yearStart(899);
    const days = linear(a, a + 20).filter((t) => t.day); // 50 px a day; day 21 starts on the right edge
    expect(days.map((t) => t.label)).toEqual(Array.from({ length: 20 }, (_, i) => String(i + 2)));
  });

  it("marks the turn of the count: 1BA is followed by 1PA, with no year 0", () => {
    const ticks = linear(cal.yearStart(-3), cal.yearStart(3));
    expect(labels(ticks).map((t) => t.label)).toEqual(["3 BA", "2 BA", "1 BA", "1 PA", "2 PA", "3 PA", "4 PA"]);
    expect(ticks.find((t) => t.label === "1 PA")!.x).toBe(500);
  });

  it("gives every labelled year its own label, millions of years back too", () => {
    const ticks = labels(linear(cal.yearStart(-2_800_000), cal.yearStart(-2_799_900)));
    expect(ticks.length).toBeGreaterThan(5);
    expect(new Set(ticks.map((t) => t.label)).size).toBe(ticks.length);
  });

  it("never crowds labels, even on a log scale reaching millions of years back", () => {
    const now = cal.yearStart(927);
    const s = makeScale("log", now);
    const u0 = s.toU(now - 3_000_000 * 400);
    const u1 = s.toU(now + 400);
    const ticks = makeTicks(cal, (d) => ((s.toU(d) - u0) * W) / (u1 - u0), (x) => s.toDay(u0 + (x * (u1 - u0)) / W), W);
    const xs = labels(ticks).map((t) => t.x);
    expect(xs.length).toBeGreaterThan(5);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(LABEL_GAP * 0.7);
  });
});

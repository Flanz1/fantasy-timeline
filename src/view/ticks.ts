// Axis ticks for any calendar on any monotonic scale.

import type { CalendarRt } from "../core/calendar";
import { formatYearCompact } from "../core/format";

export interface Tick {
  x: number;
  label?: string;
  /** Year ticks are major; month and day ticks are minor. */
  major: boolean;
  /** A day-of-month number; drawn on its own row above the month and year labels. */
  day?: boolean;
}

const STEPS = [
  1e6, 5e5, 2e5, 1e5, 5e4, 2e4, 1e4, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1,
];
const LABEL_GAP = 78;
const MINOR_GAP = 7;

export function makeTicks(cal: CalendarRt, xOfDay: (d: number) => number, dayOfX: (x: number) => number, width: number): Tick[] {
  const ticks: Tick[] = [];
  const yL = cal.yearOf(Math.floor(dayOfX(-LABEL_GAP)));
  const yR = cal.yearOf(Math.ceil(dayOfX(width + LABEL_GAP)));
  const off = cal.zeroYear ? 0 : 1;
  const xOfYear = (y: number) => xOfDay(cal.yearStart(y));
  const written = (y: number) => (y >= 0 ? y + off : -y);
  // The finest step whose labels have room around year y. On a log scale this
  // changes along the axis, so it is worked out tick by tick.
  const labelStep = (y: number): number => {
    for (let i = STEPS.length - 1; i >= 0; i--) {
      if (xOfYear(y + STEPS[i]) - xOfYear(y) >= LABEL_GAP) return STEPS[i];
    }
    return Infinity;
  };
  const seen = new Set<number>();
  const labelled: number[] = [];

  for (const s of STEPS) {
    // Written year numbers divisible by s, walking from the right edge leftwards.
    // Spacing only shrinks toward the past, so stop once ticks crowd together.
    const years: number[] = [];
    for (let k = Math.floor((yR + off) / s); ; k--) {
      const y = k * s - off;
      if (y < Math.max(yL, 0) || k < (cal.zeroYear ? 0 : 1)) break;
      years.push(y);
      if (years.length > 3000) break;
    }
    for (let k = Math.max(1, Math.ceil(-Math.min(yR, -1) / s)); ; k++) {
      const y = -k * s;
      if (y < yL) break;
      years.push(y);
      if (years.length > 6000) break;
    }
    let prev = Infinity;
    for (const y of years) {
      const x = xOfYear(y);
      const gap = prev - x;
      prev = x;
      if (gap < MINOR_GAP) break;
      if (seen.has(y) || x < -LABEL_GAP || x > width + LABEL_GAP) continue;
      seen.add(y);
      const step = labelStep(y);
      const label = written(y) % step === 0 && labelled.every((t) => Math.abs(t - x) >= LABEL_GAP * 0.7);
      if (label) labelled.push(x);
      if (label || s * 10 >= step) ticks.push({ x, label: label ? formatYearCompact(cal, y) : undefined, major: true });
    }
  }
  // The first counted year always gets a tick: it is where the count turns over.
  if (yL <= 0 && yR >= 0 && !seen.has(0)) {
    const x = xOfYear(0);
    const free = labelled.every((t) => Math.abs(t - x) >= LABEL_GAP * 0.7);
    ticks.push({ x, label: free ? formatYearCompact(cal, 0) : undefined, major: true });
  }

  // Zoomed in far enough for a single year to be wide: add months, then days.
  if (!cal.hasMonths) return ticks;
  const yMid = cal.yearOf(Math.round(dayOfX(width / 2)));
  const yearPx = xOfDay(cal.yearStart(yMid + 1)) - xOfDay(cal.yearStart(yMid));
  if (yearPx < 260 || yR - yL > 40) return ticks;
  for (let y = yL; y <= yR; y++) {
    const ys = cal.yearStart(y);
    for (const m of cal.monthsIn(y)) {
      const x0 = xOfDay(ys + m.start);
      const mPx = xOfDay(ys + m.start + m.days) - x0;
      if (x0 > width || x0 + mPx < 0) continue;
      if (m.index > 0) ticks.push({ x: x0, major: false, label: mPx >= 64 ? m.name : mPx >= 26 ? String(m.index + 1) : undefined });
      const dayPx = mPx / m.days;
      const every = dayPx >= 26 ? 1 : dayPx >= 9 ? 5 : dayPx >= 4 ? 10 : 0;
      if (!every) continue;
      for (let d = every === 1 ? 2 : every; d <= m.days; d += every) {
        const x = xOfDay(ys + m.start + d - 1);
        if (x >= 0 && x <= width) ticks.push({ x, major: false, day: true, label: dayPx * every >= 22 ? String(d) : undefined });
      }
    }
  }
  return ticks;
}

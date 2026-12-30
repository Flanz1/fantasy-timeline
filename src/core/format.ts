// Writing dates and periods for people: years, days, ranges and durations, plus the
// date strings that `parseDate` reads back. Everything here only reads a settled
// calendar; nothing changes one.

import type { CalendarRt, Precision } from "./calendar";

function bigNumber(n: number): string {
  if (n >= 1_000_000 && n % 100_000 === 0) return `${n / 1_000_000}M`;
  return String(n);
}

/** "644PA", "2.8M BA", "1551". */
export function formatYear(cal: CalendarRt, y: number): string {
  const { n, side } = cal.yearNumber(y);
  const num = bigNumber(n);
  const suffix = side === "after" ? cal.after : cal.before;
  if (!suffix) return side === "before" ? `−${num}` : num;
  return /[a-zA-Z]$/.test(num) ? `${num} ${suffix}` : `${num}${suffix}`;
}

/** Shorter year for axis labels: "2.8M BA", "50k BA", "910 PA". */
export function formatYearCompact(cal: CalendarRt, y: number): string {
  const { n, side } = cal.yearNumber(y);
  let num: string;
  if (n >= 1_000_000 && n % 1_000 === 0) num = `${n / 1_000_000}M`;
  else if (n >= 10_000 && n % 1_000 === 0) num = `${n / 1_000}k`;
  else num = String(n);
  const suffix = side === "after" ? cal.after : cal.before;
  if (!suffix) return side === "before" ? `−${num}` : num;
  return `${num} ${suffix}`;
}

/** The years a period covers, short enough to write on its bar: "910 – 919 PA", "30 BA – 12 PA", "922 PA". */
export function formatYearsCompact(cal: CalendarRt, start: number, end: number): string {
  const ya = cal.yearOf(start);
  const yb = cal.yearOf(end);
  const b = formatYearCompact(cal, yb);
  if (ya === yb) return b;
  const a = formatYearCompact(cal, ya);
  const side = cal.yearNumber(ya).side;
  const suffix = side === "after" ? cal.after : cal.before;
  // Both on the same side of the count: say which side once.
  if (suffix && side === cal.yearNumber(yb).side) return `${a.slice(0, -suffix.length - 1)} – ${b}`;
  return `${a} – ${b}`;
}

/** A date for reading, at the given precision. */
export function formatDay(cal: CalendarRt, day: number, precision: Precision): string {
  const parts = cal.partsOf(day);
  const year = formatYear(cal, parts.y);
  if (precision === "year" || !parts.month) return year;
  if (precision === "month") return `${parts.month.name}, ${year}`;
  return `${parts.dayOfMonth} ${parts.month.name}, ${year}`;
}

/** A period for reading, in any calendar: "644PA – 652PA", "1551". */
export function formatRange(cal: CalendarRt, start: number, end: number, precision: Precision): string {
  const p: Precision = cal.hasMonths ? precision : "year";
  const a = formatDay(cal, start, p);
  const b = formatDay(cal, end, p);
  return a === b ? a : `${a} – ${b}`;
}

/** A stretch of days, short: its years ("910 – 919 PA", "905 PA"), or its days when it is only part of one year. */
export function formatSpanCompact(cal: CalendarRt, start: number, end: number): string {
  const y = cal.yearOf(start);
  const whole = start === cal.yearStart(y) && end === cal.yearStart(y + 1) - 1;
  return y !== cal.yearOf(end) || whole ? formatYearsCompact(cal, start, end) : formatRange(cal, start, end, "day");
}

/** A date string that parses back to the same period: "927-3-14PA". */
export function toDateString(
  cal: CalendarRt,
  day: number,
  precision: Precision,
  opts: { circa?: boolean; defaultCal?: CalendarRt } = {},
): string {
  const parts = cal.partsOf(day);
  const { n, side } = cal.yearNumber(parts.y);
  const suffix = side === "after" ? cal.after : cal.before;
  let s = opts.circa ? "~" : "";
  if (side === "before" && !suffix) s += "-";
  const abbrev = bigNumber(n);
  const mult = /[kM]$/.exec(abbrev)?.[0];
  // Avoid emitting "2M" without an after suffix when the calendar has "M" as a suffix (it would parse as that suffix).
  s += mult && !suffix && side === "after" && cal.hasSuffix(mult) ? String(n) : abbrev;
  if (precision !== "year" && parts.month) {
    s += `-${parts.month.id ?? parts.month.index + 1}`;
    if (precision === "day") s += `-${parts.dayOfMonth}`;
  }
  if (suffix) s += /M$/.test(s) ? ` ${suffix}` : suffix;
  if (opts.defaultCal && opts.defaultCal !== cal) s += `@${cal.id}`;
  return s;
}

/** How long a period is, in the given calendar's own units. */
export function formatDuration(cal: CalendarRt, start: number, end: number): string {
  const days = end - start + 1;
  const y = cal.yearOf(start);
  const years = days / cal.yearLength(y);
  if (years >= 1.95) return `${Math.round(years).toLocaleString("en")} years`;
  if (years >= 0.95) return "1 year";
  if (cal.hasMonths) {
    const months = Math.round(days / cal.avgMonthDays(y));
    if (months >= 2) return `${months} ${cal.monthTerm.toLowerCase()}s`;
  }
  return days === 1 ? "1 day" : `${days} days`;
}

/** "8 years" for the whole years between two days: people count the difference, not both ends. */
export function formatYearSpan(cal: CalendarRt, start: number, end: number): string {
  const years = cal.yearOf(end) - cal.yearOf(start);
  return years === 1 ? "1 year" : `${years.toLocaleString("en")} years`;
}

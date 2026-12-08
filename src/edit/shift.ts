// Moving a date by a number of days while an item is dragged. No DOM, so it can be tested alone.

import { toDateString, type CalendarRt, type DaySpan, type ParsedDate, type Precision } from "../core/calendar";
import type { DateValue } from "../core/types";

const RANK: Record<Precision, number> = { year: 0, month: 1, day: 2 };

/** Moves a date by `delta` days, snapped to `unit`, keeping any finer detail it had. */
export function shiftDate(value: DateValue, p: ParsedDate, span: DaySpan, delta: number, unit: Precision, defaultCal: CalendarRt): DateValue {
  const cal = p.cal;
  const opts = { circa: p.circa, defaultCal };
  const yearLen = cal.yearStart(p.y + 1) - cal.yearStart(p.y);
  let day: number;
  let precision = p.precision;
  if (unit === "year" || !cal.hasMonths) {
    const y = p.y + Math.round(delta / yearLen);
    day = cal.yearStart(y);
    if (p.month !== undefined) {
      const months = cal.monthsIn(y);
      const m = months[Math.min(p.month, months.length - 1)];
      day += m.start + Math.min(p.day ?? 1, m.days) - 1;
    }
  } else if (unit === "month") {
    const months = cal.monthsIn(p.y);
    const m = months[p.month ?? 0];
    const monthStart = cal.yearStart(p.y) + m.start;
    const t = cal.partsOf(Math.round(monthStart + delta + m.days / 2));
    day = cal.yearStart(t.y) + t.month!.start + Math.min(p.day ?? 1, t.month!.days) - 1;
    if (RANK[precision] < RANK.month) precision = "month";
  } else {
    day = Math.round(span.start + delta);
    precision = "day";
  }
  // Nothing moved at this snap: keep the date exactly as it was written.
  if (day === span.start) return value;
  return toDateString(cal, day, precision, opts);
}

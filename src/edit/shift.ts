// Moving a date by a number of days while an item is dragged. No DOM, so it can be tested alone.

import type { CalendarRt, DaySpan, ParsedDate, Precision } from "../core/calendar";
import { toDateString } from "../core/format";
import type { DateValue } from "../core/types";

const RANK: Record<Precision, number> = { year: 0, month: 1, day: 2 };

/**
 * Moves a date by `delta` days, snapped to `unit`, keeping any finer detail it had. A date coarser than `unit` moves
 * from its first day or month as a start, and from its last as an end: an end of 910PA covers all of 910.
 */
export function shiftDate(
  value: DateValue,
  p: ParsedDate,
  span: DaySpan,
  delta: number,
  unit: Precision,
  defaultCal: CalendarRt,
  edge: "start" | "end" = "start",
): DateValue {
  const cal = p.cal;
  const opts = { circa: p.circa, defaultCal };
  const yearLen = cal.yearLength(p.y);
  /** The day it moves from: `day` comes out the same when nothing moved. */
  let from = span.start;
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
    const m = months[p.month ?? (edge === "end" ? months.length - 1 : 0)];
    const monthStart = cal.yearStart(p.y) + m.start;
    from = monthStart + (p.day ?? 1) - 1;
    const t = cal.partsOf(Math.round(monthStart + delta + m.days / 2));
    day = cal.yearStart(t.y) + t.month!.start + Math.min(p.day ?? 1, t.month!.days) - 1;
    if (RANK[precision] < RANK.month) precision = "month";
  } else {
    if (edge === "end") from = span.end;
    day = Math.round(from + delta);
    precision = "day";
  }
  // Nothing moved at this snap: keep the date exactly as it was written.
  if (day === from) return value;
  return toDateString(cal, day, precision, opts);
}

// Calendar engine. Every date in every calendar resolves to an integer
// "absolute day". Day 0 is the zero point of the root calendar (the one with
// no epoch). Inside a calendar, years are tracked by a continuous index y =
// whole years since that calendar's zero point, so there is never a gap at a
// missing year zero.

import type { Calendar, DateObject, DateValue } from "./types";

export type Precision = "year" | "month" | "day";

export class DateError extends Error {}

export interface ParsedDate {
  cal: CalendarRt;
  y: number;
  /** 0-based position in the year's months. */
  month?: number;
  /** 1-based day of the month. */
  day?: number;
  circa: boolean;
  label?: string;
  precision: Precision;
}

/** First and last absolute day a date covers, both inclusive. */
export interface DaySpan {
  start: number;
  end: number;
  approx: boolean;
}

export interface MonthRt {
  index: number;
  id?: string;
  name: string;
  /** Days from the first day of the year to the first day of this month. */
  start: number;
  days: number;
  intercalary: boolean;
}

const floorDiv = (a: number, b: number) => Math.floor(a / b);
const mod = (a: number, b: number) => ((a % b) + b) % b;
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const MAX_LEAP_CYCLE = 1_000_000;

interface BaseMonth {
  id?: string;
  name?: string;
  days: number;
  intercalary: boolean;
}

export class CalendarRt {
  readonly id: string;
  readonly kind: Calendar["kind"];
  readonly zeroYear: boolean;
  readonly before?: string;
  readonly after?: string;
  readonly monthTerm: string;
  /** Absolute day of the zero point. Set by buildCalendars. */
  zero = 0;
  /** True when the zero point itself is only approximately known. */
  approx = false;
  resolved = false;

  private baseMonths: BaseMonth[] = [];
  private leaps: { month: number; days: number; tokens: { n: number; off: boolean }[] }[] = [];
  private cycle = 1;
  private cycleDays = 0;
  private prefix: number[] = [0];

  private lunation = 0;
  private mpy = 0;

  private nominal = 0;
  /** Sorted by y. Filled by buildCalendars for observed calendars. */
  anchorPoints: { y: number; day: number }[] = [];

  constructor(readonly def: Calendar) {
    this.id = def.id;
    this.kind = def.kind;
    this.zeroYear = def.yearCount?.zeroYear ?? false;
    this.before = def.yearCount?.before?.suffix;
    this.after = def.yearCount?.after?.suffix;
    this.monthTerm = def.monthTerm ?? "Month";

    if (def.kind === "fixed") {
      for (const m of def.months ?? []) {
        const n = m.repeat ?? 1;
        for (let i = 0; i < n; i++) {
          this.baseMonths.push({
            id: n === 1 ? m.id : undefined,
            name: n === 1 ? m.name : undefined,
            days: m.days,
            intercalary: m.intercalary ?? false,
          });
        }
      }
      if (!this.baseMonths.length) throw new DateError(`Calendar "${def.id}" has no months.`);
      for (const rule of def.leap ?? []) {
        const month = this.monthIndexByToken(String(rule.month));
        const tokens = rule.rule.split(",").map((t) => {
          const off = t.startsWith("!");
          return { n: Number(off ? t.slice(1) : t), off };
        });
        if (tokens.some((t) => !Number.isInteger(t.n) || t.n < 1)) {
          throw new DateError(`Calendar "${def.id}": leap rule "${rule.rule}" is not valid.`);
        }
        for (const t of tokens) {
          this.cycle = (this.cycle * t.n) / gcd(this.cycle, t.n);
          // Checked as it grows, so a long list of rules can't run the number up first.
          if (this.cycle > MAX_LEAP_CYCLE) {
            throw new DateError(`Calendar "${def.id}": leap rules repeat only every ${this.cycle} years, which is too long.`);
          }
        }
        this.leaps.push({ month, days: rule.days, tokens });
      }
      let total = 0;
      for (let y = 0; y < this.cycle; y++) {
        this.prefix[y] = total;
        total += this.fixedYearLength(y);
      }
      this.cycleDays = total;
    } else if (def.kind === "lunar") {
      this.lunation = def.lunation ?? 0;
      this.mpy = def.monthsPerYear ?? 0;
      if (!(this.lunation > 0) || !(this.mpy >= 1)) {
        throw new DateError(`Calendar "${def.id}" needs a lunation and months per year.`);
      }
    } else {
      this.nominal = def.nominalYearDays ?? 0;
      if (!(this.nominal > 0)) throw new DateError(`Calendar "${def.id}" needs a nominal year length.`);
    }
  }

  // ---- year numbering -----------------------------------------------------

  /** The number leap rules are read against: continuous, 1 for the first year unless there is a year zero. */
  private countNumber(y: number): number {
    return this.zeroYear ? y : y + 1;
  }

  /** The year as people write it. */
  yearNumber(y: number): { n: number; side: "before" | "after" } {
    if (y >= 0) return { n: this.zeroYear ? y : y + 1, side: "after" };
    return { n: -y, side: "before" };
  }

  yearIndex(n: number, side: "before" | "after"): number {
    if (!Number.isInteger(n) || n < 0) throw new DateError(`"${n}" is not a whole year.`);
    if (side === "after") {
      if (!this.zeroYear && n < 1) throw new DateError(`The ${this.def.name} has no year 0.`);
      return this.zeroYear ? n : n - 1;
    }
    if (n < 1) throw new DateError(`Years before the start of the ${this.def.name} count from 1.`);
    return -n;
  }

  sideOfSuffix(suffix: string): "before" | "after" {
    const s = suffix.toLowerCase();
    if (this.after && this.after.toLowerCase() === s) return "after";
    if (this.before && this.before.toLowerCase() === s) return "before";
    const known = [this.before, this.after].filter(Boolean).join(" or ");
    throw new DateError(
      known ? `"${suffix}" is not a year suffix of the ${this.def.name} (use ${known}).` : `The ${this.def.name} has no year suffixes.`,
    );
  }

  hasSuffix(suffix: string): boolean {
    const s = suffix.toLowerCase();
    return this.after?.toLowerCase() === s || this.before?.toLowerCase() === s;
  }

  // ---- years --------------------------------------------------------------

  private isLeap(tokens: { n: number; off: boolean }[], y: number): boolean {
    const num = this.countNumber(y);
    let leap = false;
    for (const t of tokens) if (mod(num, t.n) === 0) leap = !t.off;
    return leap;
  }

  /** Days in a year without its leap days, summed once: the constructor asks for every year of the leap cycle. */
  private baseDays = -1;

  private fixedYearLength(y: number): number {
    if (this.baseDays < 0) this.baseDays = this.baseMonths.reduce((n, m) => n + m.days, 0);
    let days = this.baseDays;
    for (const l of this.leaps) if (this.isLeap(l.tokens, y)) days += l.days;
    return days;
  }

  private lunarMonthStart(m: number): number {
    return this.zero + Math.floor(m * this.lunation);
  }

  private lunarMonthOf(day: number): number {
    let m = Math.floor((day - this.zero) / this.lunation);
    while (this.lunarMonthStart(m + 1) <= day) m++;
    while (this.lunarMonthStart(m) > day) m--;
    return m;
  }

  /** Absolute day of the first day of year y. */
  yearStart(y: number): number {
    if (this.kind === "fixed") {
      return this.zero + floorDiv(y, this.cycle) * this.cycleDays + this.prefix[mod(y, this.cycle)];
    }
    if (this.kind === "lunar") return this.lunarMonthStart(y * this.mpy);
    const a = this.anchorPoints;
    if (!a.length) return this.zero + Math.round(y * this.nominal);
    const first = a[0];
    const last = a[a.length - 1];
    if (y <= first.y) return first.day + Math.round((y - first.y) * this.nominal);
    if (y >= last.y) return last.day + Math.round((y - last.y) * this.nominal);
    let i = 0;
    while (a[i + 1].y <= y) i++;
    const p = a[i];
    const q = a[i + 1];
    return p.day + Math.round(((y - p.y) * (q.day - p.day)) / (q.y - p.y));
  }

  /** Year index of the year that contains an absolute day. */
  yearOf(day: number): number {
    if (this.kind === "fixed") {
      const rel = day - this.zero;
      const c = floorDiv(rel, this.cycleDays);
      const r = rel - c * this.cycleDays;
      let lo = 0;
      let hi = this.cycle - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (this.prefix[mid] <= r) lo = mid;
        else hi = mid - 1;
      }
      return c * this.cycle + lo;
    }
    if (this.kind === "lunar") return floorDiv(this.lunarMonthOf(day), this.mpy);
    // observed: yearStart is monotonic, so bracket and bisect.
    let lo = Math.floor((day - this.zero) / this.nominal);
    let hi = lo + 1;
    let step = 1;
    while (this.yearStart(lo) > day) {
      lo -= step;
      step *= 2;
    }
    step = 1;
    while (this.yearStart(hi) <= day) {
      hi += step;
      step *= 2;
    }
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (this.yearStart(mid) <= day) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Whether year y of an observed calendar starts on a recorded day. */
  isAnchored(y: number): boolean {
    return this.kind !== "observed" || this.anchorPoints.some((a) => a.y === y);
  }

  // ---- months -------------------------------------------------------------

  get hasMonths(): boolean {
    return this.kind !== "observed";
  }

  monthsIn(y: number): MonthRt[] {
    if (this.kind === "fixed") {
      const out: MonthRt[] = [];
      let start = 0;
      this.baseMonths.forEach((m, index) => {
        let days = m.days;
        for (const l of this.leaps) if (l.month === index && this.isLeap(l.tokens, y)) days += l.days;
        out.push({ index, id: m.id, name: m.name ?? `${this.monthTerm} ${index + 1}`, start, days, intercalary: m.intercalary });
        start += days;
      });
      return out;
    }
    if (this.kind === "lunar") {
      const out: MonthRt[] = [];
      const ys = this.yearStart(y);
      for (let index = 0; index < this.mpy; index++) {
        const s = this.lunarMonthStart(y * this.mpy + index);
        const e = this.lunarMonthStart(y * this.mpy + index + 1);
        out.push({
          index,
          name: this.def.monthNames?.[index] ?? `${this.monthTerm} ${index + 1}`,
          start: s - ys,
          days: e - s,
          intercalary: false,
        });
      }
      return out;
    }
    return [];
  }

  private monthIndexByToken(token: string): number {
    if (/^\d+$/.test(token)) {
      const i = Number(token) - 1;
      const count = this.kind === "lunar" ? this.mpy : this.baseMonths.length;
      if (i < 0 || i >= count) throw new DateError(`The ${this.def.name} has ${count} months; there is no month ${token}.`);
      return i;
    }
    const i = this.baseMonths.findIndex((m) => m.id === token);
    if (i < 0) throw new DateError(`The ${this.def.name} has no month "${token}".`);
    return i;
  }

  monthIndex(token: string | number): number {
    if (!this.hasMonths) throw new DateError(`The ${this.def.name} has no months; give a year only.`);
    return this.monthIndexByToken(String(token));
  }

  /** Year, month and day of the month that contain an absolute day. */
  partsOf(day: number): { y: number; month?: MonthRt; dayOfMonth?: number } {
    const y = this.yearOf(day);
    if (!this.hasMonths) return { y };
    const offset = day - this.yearStart(y);
    const months = this.monthsIn(y);
    let month = months[months.length - 1];
    for (const m of months) {
      if (offset < m.start + m.days) {
        month = m;
        break;
      }
    }
    return { y, month, dayOfMonth: offset - month.start + 1 };
  }
}

// ---- building ---------------------------------------------------------------

export interface CalendarSet {
  cals: Map<string, CalendarRt>;
  defaultCal: CalendarRt;
  problems: string[];
}

/**
 * Builds every calendar and works out where each one's zero point falls.
 * Calendars that cannot be built are left out and reported in `problems`.
 */
export function buildCalendars(defs: Calendar[], defaultId: string): CalendarSet {
  const cals = new Map<string, CalendarRt>();
  const problems: string[] = [];
  for (const def of defs) {
    if (cals.has(def.id)) {
      problems.push(`Two calendars share the id "${def.id}".`);
      continue;
    }
    try {
      cals.set(def.id, new CalendarRt(def));
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
    }
  }
  const roots = [...cals.values()].filter((c) => !c.def.epoch);
  if (roots.length === 0) problems.push("No calendar is the root: exactly one calendar must have no epoch.");
  if (roots.length > 1) {
    problems.push(`Only one calendar may have no epoch, but ${roots.map((c) => `"${c.id}"`).join(" and ")} have none.`);
  }
  for (const r of roots) {
    if (r.kind !== "fixed") problems.push(`The root calendar "${r.id}" must be a fixed calendar.`);
  }

  const set: CalendarSet = { cals, defaultCal: undefined as unknown as CalendarRt, problems };
  const fallback = cals.get(defaultId) ?? roots[0] ?? [...cals.values()][0];
  if (!cals.has(defaultId)) problems.push(`The default calendar "${defaultId}" does not exist.`);
  if (!fallback) throw new DateError(problems[0] ?? "The timeline has no usable calendar.");
  set.defaultCal = fallback;

  const visiting = new Set<string>();
  const settle = (cal: CalendarRt): void => {
    if (cal.resolved) return;
    if (visiting.has(cal.id)) throw new DateError(`Calendar epochs refer to each other in a loop (${[...visiting].join(" → ")} → ${cal.id}).`);
    visiting.add(cal.id);
    try {
      if (cal.def.epoch !== undefined) {
        const p = parseDate(cal.def.epoch, set);
        if (p.cal === cal) throw new DateError(`The epoch of "${cal.id}" must be a date in another calendar (add @calendar).`);
        settle(p.cal);
        cal.zero = spanOf(p).start;
        cal.approx = p.circa || p.cal.approx;
      }
      if (cal.kind === "observed") {
        const points = [{ y: 0, day: cal.zero }];
        for (const a of cal.def.anchors ?? []) {
          const side = a.suffix ? cal.sideOfSuffix(a.suffix) : a.year < 0 ? "before" : "after";
          const y = cal.yearIndex(Math.abs(a.year), side);
          const at = parseDate(a.at, set);
          if (at.cal === cal) throw new DateError(`An anchor of "${cal.id}" must be dated in another calendar.`);
          settle(at.cal);
          if (y !== 0) points.push({ y, day: spanOf(at).start });
        }
        points.sort((p, q) => p.y - q.y);
        for (let i = 1; i < points.length; i++) {
          if (points[i].y === points[i - 1].y) throw new DateError(`Calendar "${cal.id}" anchors the same year twice.`);
          if (points[i].day <= points[i - 1].day) throw new DateError(`Calendar "${cal.id}": anchors must run forward in time.`);
        }
        cal.anchorPoints = points;
      }
      cal.resolved = true;
    } finally {
      visiting.delete(cal.id);
    }
  };

  for (const cal of [...cals.values()]) {
    try {
      settle(cal);
    } catch (e) {
      problems.push(e instanceof Error ? e.message : String(e));
      cals.delete(cal.id);
    }
  }
  if (!cals.size) throw new DateError(problems[0] ?? "The timeline has no usable calendar.");
  if (!cals.has(set.defaultCal.id)) set.defaultCal = [...cals.values()][0];
  return set;
}

// ---- parsing ----------------------------------------------------------------

const DATE_RE = /^(~)?(-)?(\d+(?:\.\d+)?)([kM])?(?:-([a-z0-9]+)(?:-(\d+))?)? ?([A-Za-z]*)(?:@([a-z0-9][a-z0-9-]*))?$/;

function calendarOf(set: CalendarSet, id: string | undefined): CalendarRt {
  if (!id) return set.defaultCal;
  const cal = set.cals.get(id);
  if (!cal) throw new DateError(`There is no calendar "${id}".`);
  return cal;
}

export function parseDate(value: DateValue, set: CalendarSet): ParsedDate {
  if (typeof value === "string") return parseDateString(value, set);
  return parseDateObject(value, set);
}

function parseDateString(text: string, set: CalendarSet): ParsedDate {
  const m = DATE_RE.exec(text.trim());
  if (!m) throw new DateError(`"${text}" is not a date. Write it like 903PA, ~2.8M BA or 927-3-14PA.`);
  const [, circa, neg, digits, multRaw, monthTok, dayTok, suffixRaw, calId] = m;
  const cal = calendarOf(set, calId);
  let mult = multRaw;
  let suffix = suffixRaw;
  // "500ME" in a calendar whose suffix is ME: the M belongs to the suffix.
  if (mult && !cal.hasSuffix(suffix) && cal.hasSuffix(mult + suffix)) {
    suffix = mult + suffix;
    mult = "";
  }
  const scaled = Number(digits) * (mult === "M" ? 1_000_000 : mult === "k" ? 1_000 : 1);
  const n = Math.round(scaled);
  if (Math.abs(n - scaled) > 1e-6) throw new DateError(`"${text}": the year must be a whole number.`);
  if (neg && suffix) throw new DateError(`"${text}": use either a minus sign or a suffix, not both.`);
  const side = suffix ? cal.sideOfSuffix(suffix) : neg ? "before" : "after";
  const y = cal.yearIndex(n, side);
  return finishParse(cal, y, monthTok, dayTok === undefined ? undefined : Number(dayTok), !!circa, undefined);
}

function parseDateObject(o: DateObject, set: CalendarSet): ParsedDate {
  const cal = calendarOf(set, o.calendar);
  if (o.year < 0 && o.suffix) throw new DateError("Use either a negative year or a suffix, not both.");
  const side = o.suffix ? cal.sideOfSuffix(o.suffix) : o.year < 0 ? "before" : "after";
  const n = Math.abs(o.year);
  if (!Number.isInteger(n)) throw new DateError("The year must be a whole number.");
  return finishParse(cal, cal.yearIndex(n, side), o.month, o.day, o.circa ?? false, o.label);
}

function finishParse(
  cal: CalendarRt,
  y: number,
  monthTok: string | number | undefined,
  day: number | undefined,
  circa: boolean,
  label: string | undefined,
): ParsedDate {
  if (monthTok === undefined) return { cal, y, circa, label, precision: "year" };
  const month = cal.monthIndex(monthTok);
  if (day === undefined) return { cal, y, month, circa, label, precision: "month" };
  if (!Number.isInteger(day) || day < 1) throw new DateError(`Day ${day} does not exist.`);
  return { cal, y, month, day, circa, label, precision: "day" };
}

/** The days a parsed date covers. Needs the date's calendar to be settled. */
export function spanOf(p: ParsedDate): DaySpan {
  const { cal } = p;
  if (!cal.resolved) throw new DateError(`Calendar "${cal.id}" could not be placed in time.`);
  const approx = p.circa || cal.approx || !cal.isAnchored(p.y);
  const ys = cal.yearStart(p.y);
  if (p.month === undefined) return { start: ys, end: cal.yearStart(p.y + 1) - 1, approx };
  const m = cal.monthsIn(p.y)[p.month];
  const ms = ys + m.start;
  if (p.day === undefined) return { start: ms, end: ms + m.days - 1, approx };
  if (p.day > m.days) throw new DateError(`${m.name} has ${m.days} days; there is no day ${p.day}.`);
  const d = ms + p.day - 1;
  return { start: d, end: d, approx };
}

// ---- formatting -------------------------------------------------------------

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
  if (n >= 1_000_000) num = `${+(n / 1_000_000).toFixed(2)}M`;
  else if (n >= 10_000 && n % 1_000 === 0) num = `${n / 1_000}k`;
  else num = String(n);
  const suffix = side === "after" ? cal.after : cal.before;
  if (!suffix) return side === "before" ? `−${num}` : num;
  return `${num} ${suffix}`;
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
  s += n >= 1_000_000 && n % 100_000 === 0 ? `${n / 1_000_000}M` : String(n);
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
  const yearLen = cal.yearStart(y + 1) - cal.yearStart(y);
  const years = days / yearLen;
  if (years >= 1.95) return `${Math.round(years).toLocaleString("en")} years`;
  if (years >= 0.95) return "1 year";
  if (cal.hasMonths) {
    const monthLen = yearLen / cal.monthsIn(y).length;
    const months = Math.round(days / monthLen);
    if (months >= 2) return `${months} ${cal.monthTerm.toLowerCase()}s`;
  }
  return days === 1 ? "1 day" : `${days} days`;
}

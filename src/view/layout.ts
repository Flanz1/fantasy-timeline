// Layout: text measuring, event colours, packing events into lanes and rows, and how tall each lane is for the window
// in view. These functions run as methods of `TimelineView` (see timeline.ts, which delegates to them).

import type { TimelineView } from "./timeline";
import { NONE } from "../core/filter";
import { formatYearCompact, formatYearsCompact } from "../core/format";
import type { REvent } from "../core/model";
import type { Scale } from "./scale";
import type { Group, Lane, Placed, Placement } from "./types";
import {
  DOT,
  EVENT_ROWS,
  EVENT_ROWS_MORE,
  EVENT_ROWS_NARROW,
  FONT,
  FONT_EVENT,
  FONT_GROUP,
  FONT_SMALL,
  GROUP_COL,
  GROUP_GAP,
  GROUP_MIN,
  HEAD_BARE,
  LANE_EASE,
  LANE_PAD,
  MAX_LABEL,
  MAX_LABEL_NARROW,
  MAX_PERIOD_LABEL,
  MIN_CUT_BAR,
  NARROW,
  PERIOD_GAP,
  PERIOD_ROWS,
  PERIOD_ROWS_MORE,
  VIEW_MARGIN,
  bold,
} from "./metrics";

/** Space between a period's bar and the name after it, and between an event's dot and its title. */
const TEXT_GAP = 6;
/** Space between a period's name and its dates. */
const DATES_GAP = 8;
/** Inside a bar: room for the start cap before the name, and after the name. */
const BAR_PAD_LEFT = 10;
const BAR_PAD_RIGHT = 8;
/** Space kept free after an event's title, and after the text written after a period's bar. Bars themselves may touch: one reign ends where the next begins. */
const AFTER_EVENT = 10;
const AFTER_PERIOD = 6;

/** Year steps a group can stand for: 1, 2, 5, 10, 20, 50 and so on. */
const GROUP_STEPS: number[] = [];
for (let p = 1; p <= 1e6; p *= 10) GROUP_STEPS.push(p, 2 * p, 5 * p);

export function measure(this: TimelineView, text: string, font = FONT): number {
  const key = font + text;
  let w = this.textW.get(key);
  if (w === undefined) {
    this.ctx.font = font;
    w = this.ctx.measureText(text).width;
    this.textW.set(key, w);
  }
  return w;
}

export function fitText(this: TimelineView, text: string, max: number, font = FONT): { text: string; w: number } {
  const w = this.measure(text, font);
  if (w <= max) return { text, w };
  // Cutting a title is a search over its prefixes; packing asks for the same cuts on every frame of a zoom.
  const key = `${font}\n${max}\n${text}`;
  const known = this.fits.get(key);
  if (known) return known;
  if (this.fits.size > 8000) this.fits.clear();
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (this.measure(text.slice(0, mid).trimEnd() + "…", font) <= max) lo = mid;
    else hi = mid - 1;
  }
  const cut = text.slice(0, lo).trimEnd() + "…";
  const fitted = { text: cut, w: this.measure(cut, font) };
  this.fits.set(key, fitted);
  return fitted;
}

/** The colour of a period's bar: its own, its category's, its track's, else a neutral one. */
export function colorOf(this: TimelineView, r: REvent): string {
  const doc = this.resolved.doc;
  return (
    r.ev.color ??
    doc.categories?.find((c) => c.id === r.ev.category)?.color ??
    doc.tracks?.find((t) => t.id === r.ev.track)?.color ??
    this.theme.muted
  );
}

const DATES = new WeakMap<REvent, string>();

/** The years written on a period: "910 – 919 PA", "since 922 PA". */
export function periodDates(r: REvent): string {
  let text = DATES.get(r);
  if (text === undefined) {
    const cal = r.startP.cal;
    const circa = r.approx ? "c. " : "";
    text = r.ev.ongoing ? `since ${circa}${formatYearCompact(cal, cal.yearOf(r.start))}` : circa + formatYearsCompact(cal, r.start, r.end);
    DATES.set(r, text);
  }
  return text;
}

/**
 * What packing needs to know about one event that does not change with the zoom: where it is on the scale, the year
 * its middle is in, and its text cut to length. Kept per event, because packing runs on every frame of a zoom.
 */
interface Facts {
  scale: Scale;
  /** Start, end and middle in u coordinates. */
  ua: number;
  ub: number;
  um: number;
  /** The year of the axis calendar the middle is in. */
  year: number;
  max: number;
  font: string;
  name: { text: string; w: number };
  dates: string;
  datesW: number;
}
const FACTS = new WeakMap<REvent, Facts>();

function factsOf(this: TimelineView, r: REvent, max: number): Facts {
  let f = FACTS.get(r);
  if (!f || f.scale !== this.scale || f.max !== max) {
    const big = importance(r) >= 4;
    const font = r.point ? (big ? bold(FONT_EVENT) : FONT_EVENT) : big ? bold(FONT) : FONT;
    const dates = r.point ? "" : periodDates(r);
    const mid = (r.start + r.end + 1) / 2;
    f = {
      scale: this.scale,
      ua: this.scale.toU(r.start),
      ub: this.scale.toU(r.end + 1),
      um: this.scale.toU(mid),
      year: this.resolved.axisCal.yearOf(Math.floor(mid)),
      max,
      font,
      name: this.fitText(r.ev.name, max, font),
      dates,
      datesW: dates ? this.measure(dates, FONT_SMALL) : 0,
    };
    FACTS.set(r, f);
  }
  return f;
}

export const groupText = (n: number): string => `+${n} ${n === 1 ? "event" : "events"}`;

const importance = (r: REvent): number => r.ev.importance ?? 3;
const byId = (a: REvent, b: REvent): number => (a.ev.id < b.ev.id ? -1 : a.ev.id > b.ev.id ? 1 : 0);
const byTime = (a: REvent, b: REvent): number => a.start - b.start || byId(a, b);

/** The rows of one kind in one lane: what is taken in each, sorted by where it starts. */
class RowSet {
  private rows: { a: number; b: number }[][] = [];
  constructor(private max: number) {}

  /** Takes [a, b] in the first row where it is free and says which; -1 when no row has room. */
  place(a: number, b: number): number {
    for (let i = 0; i < this.max; i++) {
      const row = (this.rows[i] ??= []);
      let lo = 0;
      let hi = row.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (row[mid].a < a) lo = mid + 1;
        else hi = mid;
      }
      if ((lo === 0 || row[lo - 1].b <= a) && (lo === row.length || row[lo].a >= b)) {
        row.splice(lo, 0, { a, b });
        return i;
      }
    }
    return -1;
  }
}

/**
 * Packs when something it depends on changed (the document, the filter, the zoom, the width, what is selected, a
 * lane's state), then sets the height of every lane for the window in view. The rows never depend on where the view
 * is panned to; only the heights do.
 */
export function pack(this: TimelineView): void {
  // The zoom is rounded: panning moves both ends of the window, which shifts their difference by a rounding error.
  const key = `${this.docVersion}|${this.w}|${this.ppu.toPrecision(9)}|${this.scale.kind}|${this.selId("event") ?? ""}|${this.showLooseLane}|${this.filterVersion}|${this.laneVersion}`;
  if (key !== this.packKey) {
    this.packKey = key;
    repack.call(this);
    // What a "+N events" button stands for changes with the zoom, the filter, the document and the lanes' state, not
    // with the selection or the width: the page is told, so a list it opened from a button does not go stale.
    const zoom = `${this.docVersion}|${this.ppu.toPrecision(9)}|${this.scale.kind}|${this.showLooseLane}|${this.filterVersion}|${this.laneVersion}`;
    if (zoom !== this.zoomKey) {
      const first = !this.zoomKey;
      this.zoomKey = zoom;
      if (!first) this.onRepack();
    }
  }
  layoutLanes.call(this);
}

function repack(this: TimelineView): void {
  const { doc } = this.resolved;
  const events = this.shownEvents();
  const tracks = doc.tracks ?? [];
  const known = new Set(tracks.map((t) => t.id));
  const keyOf = (e: REvent) => (e.ev.track && known.has(e.ev.track) ? e.ev.track : NONE);
  // A hidden track has no lane, unless the selected event (which always shows) is in it.
  const inUse = new Set(events.map(keyOf));
  const hidden = this.filter.tracks;
  const defs: { track: string | null; name: string }[] = tracks
    .filter((t) => !hidden.has(t.id) || inUse.has(t.id))
    .map((t) => ({ track: t.id, name: t.name }));
  const laneIndex = new Map(defs.map((d, i) => [d.track as string, i]));
  const loose = inUse.has(NONE) || (this.showLooseLane && !hidden.has(NONE));
  // With every track hidden there is still one lane to draw on; it has no name.
  if (loose || !defs.length) defs.push({ track: null, name: loose && tracks.length ? "No track" : "" });
  const laneOf = (e: REvent) => laneIndex.get(keyOf(e)) ?? defs.length - 1;

  const lanes: Lane[] = defs.map((d) => {
    const k = d.track ?? NONE;
    return {
      ...d,
      y: 0,
      h: 0,
      head: 0,
      collapsed: this.collapsedLanes.has(k),
      moreRows: this.moreRowLanes.has(k),
      periodH: 0,
      eventH: 0,
      overH: 0,
      events: [],
      periods: [],
      rowless: [],
      groups: [],
      crowded: false,
    };
  });
  for (const e of events) lanes[laneOf(e)].events.push(e);

  const ppu = this.ppu;
  const X = (day: number) => this.scale.toU(day) * ppu;
  const narrow = this.w <= NARROW;
  const maxLabel = narrow ? MAX_LABEL_NARROW : MAX_LABEL;
  const selId = this.selId("event");

  // ---- which stretch of time an event with no room belongs to -----------------
  interface Bucket {
    key: string;
    x: number;
    start: number;
    end: number;
  }
  const cal = this.resolved.axisCal;
  const yearX = (y: number) => X(cal.yearStart(y));
  /** The written number of the first counted year. */
  const first = cal.zeroYear ? 0 : 1;
  const byYear = new Map<number, Bucket | null>();
  const yearBucket = (y: number): Bucket | null => {
    let b = byYear.get(y);
    if (b !== undefined) return b;
    b = null;
    if (yearX(y + 1) - yearX(y) <= 2 * GROUP_COL) {
      for (const s of GROUP_STEPS) {
        // Whole steps of the written year numbers, as the axis labels them: 900 to 909, not 899 to 908.
        const lo = y >= 0 ? Math.max(0, Math.floor((y + first) / s) * s - first) : Math.floor(y / s) * s;
        const hi = y >= 0 ? Math.floor((y + first) / s) * s - first + s : lo + s;
        const xa = yearX(lo);
        if (yearX(hi) - xa < GROUP_MIN) continue;
        b = { key: `y${lo}/${s}`, x: xa, start: cal.yearStart(lo), end: cal.yearStart(hi) - 1 };
        break;
      }
    }
    byYear.set(y, b);
    return b;
  };
  /** The stretch of years around the middle of the event, or a fixed column once one year is wider than two buttons. */
  const bucketOf = (year: number, xm: number): Bucket => {
    const b = yearBucket(year);
    if (b) return b;
    const c = Math.floor(xm / GROUP_COL);
    const start = Math.floor(this.scale.toDay((c * GROUP_COL) / ppu));
    const end = Math.max(start, Math.ceil(this.scale.toDay(((c + 1) * GROUP_COL) / ppu)) - 1);
    return { key: `c${c}`, x: c * GROUP_COL, start, end };
  };

  // ---- one lane -----------------------------------------------------------------
  interface Packed {
    placed: Placed[];
    periods: REvent[];
    rowless: REvent[];
    groups: Group[];
    crowded: boolean;
    where: [string, Placement][];
  }
  /** Packs a lane. `ahead` is an event that goes before all others: the selected one, when it would not be drawn. */
  const packLane = (lane: Lane, li: number, ahead: string | null): Packed => {
    const out: Packed = { placed: [], periods: [], rowless: [], groups: [], crowded: false, where: [] };
    const isAhead = (r: REvent) => Number(r.ev.id === ahead);
    const drawn = (p: Placed) => {
      out.placed.push(p);
      out.where.push([p.r.ev.id, { type: "drawn", track: lane.track }]);
    };

    // Periods, in their own rows above the events. Short ones go first among equals: they are the hardest to see.
    const periodRows = new RowSet(lane.moreRows ? PERIOD_ROWS_MORE : PERIOD_ROWS);
    const spans = lane.events
      .filter((r) => !r.point)
      .map((r) => {
        const f = factsOf.call(this, r, MAX_PERIOD_LABEL);
        const xa = f.ua * ppu;
        return { r, f, xa, xb: Math.max(f.ub * ppu, xa + 6) };
      })
      .sort((a, b) => isAhead(b.r) - isAhead(a.r) || importance(b.r) - importance(a.r) || a.xb - a.xa - (b.xb - b.xa) || byTime(a.r, b.r));
    for (const { r, f, xa, xb } of spans) {
      const bw = xb - xa;
      // Wider than the view: it would be a band across everything, and says nothing at this zoom.
      if (bw > this.w && !isAhead(r)) {
        out.periods.push(r);
        continue;
      }
      const { font, name, dates, datesW } = f;
      const inner = bw - BAR_PAD_LEFT - BAR_PAD_RIGHT;
      let label = name;
      let labelMode: Placed["labelMode"];
      let dated: boolean;
      let row: number;
      if (name.w <= inner) {
        labelMode = "inside";
        dated = name.w + DATES_GAP + datesW <= inner;
        row = periodRows.place(xa, xb);
      } else {
        labelMode = "right";
        dated = true;
        row = periodRows.place(xa, xb + TEXT_GAP + name.w + DATES_GAP + datesW + AFTER_PERIOD);
        if (row < 0 && bw >= MIN_CUT_BAR) {
          labelMode = "cut";
          dated = false;
          label = this.fitText(r.ev.name, inner, font);
          row = periodRows.place(xa, xb);
        }
      }
      if (row < 0) {
        out.periods.push(r);
        out.rowless.push(r);
        out.crowded = true;
        continue;
      }
      const xr = labelMode === "right" ? xb + TEXT_GAP + label.w + DATES_GAP + datesW : xb;
      drawn({ r, lane: li, row, period: true, xa, xb, xr, label: label.text, labelW: label.w, font, dates: dated ? dates : "", datesW: dated ? datesW : 0, labelMode, color: this.colorOf(r), hollow: false });
    }
    for (const r of out.periods) out.where.push([r.ev.id, { type: "periods", track: lane.track }]);

    // Events: the most important first, then the earliest. What finds no row joins the group of its stretch of time.
    const eventRows = new RowSet(lane.moreRows ? EVENT_ROWS_MORE : narrow ? EVENT_ROWS_NARROW : EVENT_ROWS);
    const points = lane.events.filter((r) => r.point).sort((a, b) => isAhead(b) - isAhead(a) || importance(b) - importance(a) || byTime(a, b));
    const groups = new Map<string, Group>();
    const labelled: [REvent, string][] = [];
    for (const r of points) {
      // The dot stays at the middle of the stated period, however long that is.
      const f = factsOf.call(this, r, maxLabel);
      const xm = f.um * ppu;
      const xa = xm - DOT / 2;
      const xb = xm + DOT / 2;
      const { font, name: title } = f;
      const xr = xb + TEXT_GAP + title.w;
      const row = eventRows.place(xa, xr + AFTER_EVENT);
      const bucket = bucketOf(f.year, xm);
      if (row < 0) {
        let g = groups.get(bucket.key);
        if (!g) {
          g = { key: `${lane.track ?? NONE}|${bucket.key}`, lane: li, track: lane.track, trackName: lane.name, start: bucket.start, end: bucket.end, hidden: [], labelled: [], x: bucket.x + 3, w: 0, text: "", buckets: new Set([bucket.key]) };
          groups.set(bucket.key, g);
        }
        g.hidden.push(r);
        continue;
      }
      labelled.push([r, bucket.key]);
      const own = r.ev.color ?? doc.categories?.find((c) => c.id === r.ev.category)?.color;
      drawn({ r, lane: li, row, period: false, xa, xb, xr, label: title.text, labelW: title.w, font, dates: "", datesW: 0, labelMode: "right", color: own ?? this.theme.muted, hollow: !own });
    }

    // Two buttons never overlap: one that would run into the button before it joins that one.
    const size = (g: Group) => {
      g.text = groupText(g.hidden.length);
      g.w = Math.ceil(this.measure(g.text, FONT_GROUP)) + 20;
    };
    for (const g of [...groups.values()].sort((a, b) => a.x - b.x)) {
      const prev = out.groups[out.groups.length - 1];
      // On the log scale a later stretch can take a shorter step of years than the one before it, inside its days:
      // that one joins it too. (Zoomed in to days, two columns may both count the day they meet on; that is no overlap.)
      if (prev && (g.x < prev.x + prev.w + GROUP_GAP || g.start < prev.end)) {
        prev.hidden.push(...g.hidden);
        prev.start = Math.min(prev.start, g.start);
        prev.end = Math.max(prev.end, g.end);
        for (const k of g.buckets) prev.buckets.add(k);
        size(prev);
      } else {
        size(g);
        out.groups.push(g);
      }
    }
    const groupOfBucket = new Map<string, Group>();
    for (const g of out.groups) for (const k of g.buckets) groupOfBucket.set(k, g);
    // A drawn event is listed with the button of its own stretch, else with the one whose days hold it (a button
    // that took in its neighbours stands for the days between them too).
    for (const [r, k] of labelled) {
      const day = Math.floor((r.start + r.end + 1) / 2);
      (groupOfBucket.get(k) ?? out.groups.find((g) => g.start <= day && day <= g.end))?.labelled.push(r);
    }
    for (const g of out.groups) {
      g.hidden.sort(byTime);
      g.labelled.sort(byTime);
      for (const r of g.hidden) out.where.push([r.ev.id, { type: "group", track: lane.track, group: g }]);
    }
    if (out.groups.length) out.crowded = true;
    return out;
  };

  this.placed = [];
  this.where = new Map();
  lanes.forEach((lane, li) => {
    if (lane.collapsed) {
      for (const r of lane.events) this.where.set(r.ev.id, { type: "collapsed", track: lane.track });
      return;
    }
    let res = packLane(lane, li, null);
    // Selecting must not move anything, so the selected event only jumps the queue
    // when it would otherwise find no room and not be drawn at all.
    if (selId && lane.events.some((r) => r.ev.id === selId) && !res.placed.some((p) => p.r.ev.id === selId)) res = packLane(lane, li, selId);
    lane.periods = res.periods;
    lane.rowless = res.rowless;
    lane.groups = res.groups;
    lane.crowded = res.crowded;
    for (const p of res.placed) this.placed.push(p);
    for (const [id, at] of res.where) this.where.set(id, at);
  });
  this.lanes = lanes;
  for (const k of this.zones.keys()) if (!lanes.some((l) => (l.track ?? NONE) === k)) this.zones.delete(k);
}

/**
 * Sets every lane's place and height for the window in view. A lane is only as tall as the rows that hold something
 * there (and a little way past the edges), so an empty stretch of a busy track costs no space. Heights ease, so
 * panning does not make the lanes below jump.
 */
function layoutLanes(this: TimelineView): void {
  const m = this.rows;
  const off = this.u0 * this.ppu;
  const left = off - VIEW_MARGIN;
  const right = off + this.w + VIEW_MARGIN;
  const periodRows = this.lanes.map(() => 0);
  const eventRows = this.lanes.map(() => 0);
  for (const p of this.placed) {
    if (p.xr <= left || p.xa >= right) continue;
    const used = p.period ? periodRows : eventRows;
    if (p.row >= used[p.lane]) used[p.lane] = p.row + 1;
  }
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const now = performance.now();
  let y = this.bodyTop;
  let easing = false;
  this.lanes.forEach((lane, i) => {
    const over = lane.groups.some((g) => g.x + g.w > left && g.x < right);
    const to: Zone["to"] = lane.collapsed ? [0, 0, 0] : [periodRows[i] ? periodRows[i] * m.period + PERIOD_GAP : 0, eventRows[i] * m.event, over ? m.overflow : 0];
    const key = lane.track ?? NONE;
    let z = this.zones.get(key);
    if (!z || calm) {
      z = { from: to, to, t0: now, cur: to };
      this.zones.set(key, z);
    } else {
      if (to.some((v, k) => v !== z!.to[k])) {
        z.from = z.cur;
        z.to = to;
        z.t0 = now;
      }
      const k = Math.min(1, (now - z.t0) / LANE_EASE);
      const e = 1 - (1 - k) ** 2;
      z.cur = k >= 1 ? z.to : [0, 1, 2].map((n) => z!.from[n] + (z!.to[n] - z!.from[n]) * e) as Zone["to"];
      if (k < 1) easing = true;
    }
    [lane.periodH, lane.eventH, lane.overH] = z.cur;
    // A lane with no name only has a heading when there is something to put in it.
    lane.head = lane.name || lane.crowded || lane.periods.length || lane.moreRows ? m.head : HEAD_BARE;
    lane.y = y;
    lane.h = lane.head + lane.periodH + lane.eventH + lane.overH + (lane.collapsed ? 2 : LANE_PAD);
    y += lane.h;
  });
  this.easing = easing;
  this.contentH = y + this.bottomPad;
  this.syncScroll();
}

/** The heights a lane's rows are easing between. */
export interface Zone {
  from: [number, number, number];
  to: [number, number, number];
  t0: number;
  cur: [number, number, number];
}

/** The middle of the row an event or period is drawn in, as a screen y. */
export function rowY(this: TimelineView, p: Placed): number {
  const lane = this.lanes[p.lane];
  const m = this.rows;
  const top = lane.y + lane.head - Math.round(this.scrollY);
  return p.period ? top + p.row * m.period + m.period / 2 : top + lane.periodH + p.row * m.event + m.event / 2;
}

/** The middle of a lane's row of "+N events" buttons, as a screen y. */
export function groupY(this: TimelineView, lane: Lane): number {
  return lane.y + lane.head + lane.periodH + lane.eventH + this.rows.overflow / 2 - Math.round(this.scrollY);
}

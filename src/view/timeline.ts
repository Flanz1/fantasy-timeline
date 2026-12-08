// The timeline itself: one canvas holding the era strip, the event lanes and
// the axis, with pan, zoom, selection and hit-testing. Editing plugs in
// through `delegate`; this file knows nothing about how documents change.

import { formatDay, parseDate, spanOf, toDateString, type Precision } from "../core/calendar";
import { filterKeys, isFiltering, matcher, NONE, NO_FILTER, prune, toggleOnly, type Filter } from "../core/filter";
import { resolveDoc, type REra, type REvent, type Resolved } from "../core/model";
import type { TimelineDoc } from "../core/types";
import { makeScale, type Scale, type ScaleKind } from "./scale";
import { onColour, parseColour } from "../ui/embed-theme";
import { makeTicks } from "./ticks";

export type Selection = { type: "event" | "era"; id: string } | null;

export interface Hit {
  type: "event" | "era" | "lane" | "strip" | "axis";
  id?: string;
  /** Set when the pointer is on the start or end handle of the selected item. */
  edge?: "start" | "end";
  /** Track id of the lane, or null for the lane of events without a track. */
  track?: string | null;
  /** Set when the pointer is on the name of a lane: a click there shows that track alone. */
  label?: boolean;
  band?: string;
}

export interface Gesture {
  move(x: number, y: number): void;
  up(x: number, y: number, moved: boolean): void;
}

/** Edit mode hooks. Returning a gesture from `down` takes the drag away from panning. */
export interface Delegate {
  down(hit: Hit, x: number, y: number, e: PointerEvent): Gesture | null;
  dblclick(hit: Hit, x: number, y: number): boolean;
  key(e: KeyboardEvent): boolean;
}

interface Lane {
  track: string | null;
  name: string;
  color?: string;
  y: number;
  h: number;
  rows: number;
}

interface Placed {
  r: REvent;
  lane: number;
  /** -1: no room at this zoom; drawn as a faint tick at the foot of the lane. */
  row: number;
  /** Extents in zoom space (pixels from u = 0). */
  xa: number;
  xb: number;
  label: string;
  labelW: number;
  labelMode: "inside" | "right" | "none";
  color: string;
}

interface Theme {
  bg: string;
  on: string;
  muted: string;
  line: string;
  accent: string;
  onAccent: string;
  lane: string;
}

const ERA_ROW = 26;
const AXIS_H = 44;
const ROW_H = 24;
const BAR_H = 18;
/** Space at the top of a lane for its name, so the name never sits on an event. */
const LANE_TOP = 20;
const LANE_PAD = 3;
const FOOT = 5;
const FONT = '12px system-ui, "Segoe UI", sans-serif';
const FONT_SMALL = '11px system-ui, "Segoe UI", sans-serif';
const LANE_FONT = `600 ${FONT_SMALL}`;
const MAX_LABEL = 230;
const MIN_SPAN_DAYS = 6;

/** Near-black or white, whichever reads better on a data colour. */
function contrastOn(color: string): string {
  const hex = parseColour(color);
  return hex ? onColour(hex) : "#ffffff";
}

export class TimelineView {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tip: HTMLDivElement;
  private w = 0;
  private h = 0;
  private dpr = 1;

  resolved!: Resolved;
  private scale!: Scale;
  /** Visible window in u coordinates. */
  private u0 = 0;
  private u1 = 1;
  private lanes: Lane[] = [];
  private placed: Placed[] = [];
  private packKey = "";
  private docVersion = 0;
  private filterVersion = 0;
  private shown: REvent[] = [];
  private shownKey = "";
  /** Every track that can be hidden, as the filter names them. */
  private trackKeys: string[] = [];
  private theme!: Theme;
  private frame = 0;
  private textW = new Map<string, number>();

  selection: Selection = null;
  delegate: Delegate | null = null;
  showEras = true;
  /** Always draw a lane for events without a track, so there is somewhere to drop them. */
  showLooseLane = false;
  onSelect: (s: Selection) => void = () => {};
  onViewChange: () => void = () => {};
  /** Hidden tracks and categories. Change it with `setFilter`. */
  filter: Filter = NO_FILTER;
  /** Called when the filter changes, or the document it applies to. */
  onFilterChange: () => void = () => {};

  constructor(private root: HTMLElement) {
    this.canvas = document.createElement("canvas");
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("role", "application");
    this.canvas.setAttribute("aria-label", "Timeline. Drag to pan, scroll to zoom, arrow keys to move.");
    this.ctx = this.canvas.getContext("2d")!;
    this.tip = document.createElement("div");
    this.tip.className = "tip";
    this.tip.hidden = true;
    root.append(this.canvas, this.tip);
    this.readTheme();
    new ResizeObserver(() => this.resize()).observe(root);
    this.bindInput();
  }

  // ---- document and view ----------------------------------------------------

  setDoc(doc: TimelineDoc, opts: { keepView?: boolean } = {}): void {
    const first = !this.resolved;
    const range = first ? null : this.visibleDays();
    this.resolved = resolveDoc(doc);
    this.docVersion++;
    this.trackKeys = filterKeys(doc).tracks;
    this.filter = prune(this.filter, doc);
    const kind: ScaleKind = this.scale?.kind ?? doc.view?.scale ?? "log";
    this.scale = makeScale(kind, this.resolved.now);
    if (range && opts.keepView !== false) this.showDays(range.start, range.end, false);
    else this.resetView();
    this.invalidate();
    this.onFilterChange();
  }

  /** Hides tracks and categories. What is selected stays in sight only if it still shows. */
  setFilter(f: Filter): void {
    this.filter = prune(f, this.resolved.doc);
    this.filterVersion++;
    const sel = this.selection;
    if (sel?.type === "event") {
      const ev = this.resolved.events.find((e) => e.ev.id === sel.id)?.ev;
      if (ev && !matcher(this.resolved.doc, this.filter)(ev)) this.select(null);
    }
    this.invalidate();
    this.onFilterChange();
  }

  /** Shows one track alone; again on the track that already stands alone, shows them all. */
  focusTrack(track: string | null): void {
    this.setFilter({ tracks: toggleOnly(this.filter.tracks, this.trackKeys, track ?? NONE), categories: this.filter.categories });
  }

  /** The events the filter leaves. The selected one always shows, so an event being edited never drops out of sight. */
  private shownEvents(): REvent[] {
    const selId = this.selection?.type === "event" ? this.selection.id : "";
    const key = `${this.docVersion}|${this.filterVersion}|${selId}`;
    if (key !== this.shownKey) {
      this.shownKey = key;
      const ok = matcher(this.resolved.doc, this.filter);
      this.shown = isFiltering(this.filter) ? this.resolved.events.filter((e) => e.ev.id === selId || ok(e.ev)) : this.resolved.events;
    }
    return this.shown;
  }

  /** Opens on the document's `view.range`, or on everything. */
  resetView(): void {
    const r = this.resolved.doc.view?.range;
    if (r) {
      try {
        const a = spanOf(parseDate(r.start, this.resolved.set)).start;
        const b = spanOf(parseDate(r.end, this.resolved.set)).end + 1;
        const pad = (b - a) * 0.04;
        this.showDays(a - pad, b + pad, false);
        return;
      } catch {
        // fall through to fitting everything
      }
    }
    this.fit(false);
  }

  /** Fits everything; under a filter, everything it shows. */
  fit(animate = true): void {
    let { min, max } = this.resolved.extent;
    const shown = this.shownEvents();
    if (isFiltering(this.filter) && shown.length) {
      min = Infinity;
      max = -Infinity;
      for (const e of shown) {
        min = Math.min(min, e.start);
        max = Math.max(max, e.end);
      }
    }
    const a = this.scale.toU(min);
    const b = this.scale.toU(max + 1);
    const pad = Math.max((b - a) * 0.04, 1);
    this.setWindow(a - pad, b + pad, animate);
  }

  showDays(start: number, end: number, animate = true): void {
    this.setWindow(this.scale.toU(start), this.scale.toU(end), animate);
  }

  setScale(kind: ScaleKind): void {
    if (kind === this.scale.kind) return;
    const { start, end } = this.visibleDays();
    this.scale = makeScale(kind, this.resolved.now);
    this.showDays(start, end, false);
    this.packKey = "";
    this.invalidate();
  }

  get scaleKind(): ScaleKind {
    return this.scale.kind;
  }

  visibleDays(): { start: number; end: number } {
    return { start: this.scale.toDay(this.u0), end: this.scale.toDay(this.u1) };
  }

  private anim = 0;
  private setWindow(a: number, b: number, animate: boolean): void {
    cancelAnimationFrame(this.anim);
    [a, b] = this.clampWindow(a, b);
    if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.u0 = a;
      this.u1 = b;
      this.invalidate();
      this.onViewChange();
      return;
    }
    const from = [this.u0, this.u1];
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 260);
      const e = 1 - (1 - k) ** 3;
      this.u0 = from[0] + (a - from[0]) * e;
      this.u1 = from[1] + (b - from[1]) * e;
      this.invalidate();
      if (k < 1) this.anim = requestAnimationFrame(step);
      else this.onViewChange();
    };
    this.anim = requestAnimationFrame(step);
  }

  private clampWindow(a: number, b: number): [number, number] {
    const { min, max } = this.resolved.extent;
    const lo = this.scale.toU(min);
    const hi = this.scale.toU(max + 1);
    const full = Math.max(hi - lo, 1);
    let span = Math.min(Math.max(b - a, MIN_SPAN_DAYS), full * 1.6);
    const mid = Math.min(Math.max((a + b) / 2, lo - span * 0.4), hi + span * 0.4);
    if (this.scale.kind === "log") span = Math.max(span, MIN_SPAN_DAYS);
    return [mid - span / 2, mid + span / 2];
  }

  zoomBy(factor: number, atX = this.w / 2): void {
    const u = this.u0 + (atX / this.w) * (this.u1 - this.u0);
    this.setWindow(u - (u - this.u0) * factor, u + (this.u1 - u) * factor, false);
  }

  panBy(px: number): void {
    const du = (px / this.w) * (this.u1 - this.u0);
    this.setWindow(this.u0 + du, this.u1 + du, false);
  }

  /** Brings an event or era into view, zooming only if it does not fit. */
  reveal(sel: NonNullable<Selection>): void {
    const item = sel.type === "event" ? this.resolved.events.find((e) => e.ev.id === sel.id) : this.resolved.eras.find((e) => e.era.id === sel.id);
    if (!item) return;
    const a = this.dayToX(item.start);
    const b = this.dayToX(item.end + 1);
    if (a >= 40 && b <= this.w - 40) return;
    const ua = this.scale.toU(item.start);
    const ub = this.scale.toU(item.end + 1);
    const span = this.u1 - this.u0;
    if (ub - ua < span * 0.8) {
      const mid = (ua + ub) / 2;
      this.setWindow(mid - span / 2, mid + span / 2, true);
    } else {
      const pad = (ub - ua) * 0.15;
      this.setWindow(ua - pad, ub + pad, true);
    }
  }

  select(sel: Selection, notify = true): void {
    const same = sel?.type === this.selection?.type && sel?.id === this.selection?.id;
    this.selection = sel;
    this.invalidate();
    if (notify && !same) this.onSelect(sel);
  }

  // ---- coordinates ----------------------------------------------------------

  private get ppu(): number {
    return this.w / (this.u1 - this.u0);
  }

  dayToX(day: number): number {
    return (this.scale.toU(day) - this.u0) * this.ppu;
  }

  xToDay(x: number): number {
    return this.scale.toDay(this.u0 + x / this.ppu);
  }

  /** The finest unit worth snapping to at this zoom, around screen position x. */
  snapUnit(x: number): Precision {
    const cal = this.resolved.set.defaultCal;
    const day = Math.round(this.xToDay(x));
    const dayPx = this.dayToX(day + 1) - this.dayToX(day);
    if (!cal.hasMonths) return "year";
    const y = cal.yearOf(day);
    const monthLen = (cal.yearStart(y + 1) - cal.yearStart(y)) / cal.monthsIn(y).length;
    if (dayPx >= 9) return "day";
    if (dayPx * monthLen >= 34) return "month";
    return "year";
  }

  /** A date string in the default calendar for the period under screen position x. */
  dateAt(x: number, unit = this.snapUnit(x)): string {
    return toDateString(this.resolved.set.defaultCal, Math.floor(this.xToDay(x)), unit);
  }

  private get stripH(): number {
    return this.showEras && this.resolved.bands.length ? this.visibleBands().length * ERA_ROW + 6 : 0;
  }

  /** Where the lanes start: under the era strip and the top copy of the axis. */
  private get bodyTop(): number {
    return this.stripH + AXIS_H;
  }

  private visibleBands(): string[] {
    const wanted = this.resolved.doc.view?.eraStrip?.bands;
    return wanted?.length ? wanted.filter((b) => this.resolved.bands.includes(b)) : this.resolved.bands;
  }

  // ---- layout ---------------------------------------------------------------

  private measure(text: string, font = FONT): number {
    const key = font + text;
    let w = this.textW.get(key);
    if (w === undefined) {
      this.ctx.font = font;
      w = this.ctx.measureText(text).width;
      this.textW.set(key, w);
    }
    return w;
  }

  private fitText(text: string, max: number): { text: string; w: number } {
    const w = this.measure(text);
    if (w <= max) return { text, w };
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.measure(text.slice(0, mid).trimEnd() + "…") <= max) lo = mid;
      else hi = mid - 1;
    }
    const cut = text.slice(0, lo).trimEnd() + "…";
    return { text: cut, w: this.measure(cut) };
  }

  /** Text colour on a bar: the theme's own pair for the accent, else whichever of dark and light reads better. */
  private textOn(color: string): string {
    return color === this.theme.accent ? this.theme.onAccent : contrastOn(color);
  }

  private colorOf(r: REvent): string {
    const doc = this.resolved.doc;
    return (
      r.ev.color ??
      doc.categories?.find((c) => c.id === r.ev.category)?.color ??
      doc.tracks?.find((t) => t.id === r.ev.track)?.color ??
      this.theme.accent
    );
  }

  /**
   * Assigns every event a lane and a row. The result depends on the zoom but
   * not on where the view is panned to, so labels never jump while dragging.
   */
  private pack(): void {
    const key = `${this.docVersion}|${this.w}x${this.h}|${this.ppu}|${this.scale.kind}|${this.selection?.id ?? ""}|${this.showLooseLane}|${this.stripH}|${this.filterVersion}`;
    if (key === this.packKey) return;
    this.packKey = key;
    const { doc } = this.resolved;
    const events = this.shownEvents();
    const tracks = doc.tracks ?? [];
    const known = new Set(tracks.map((t) => t.id));
    const keyOf = (e: REvent) => (e.ev.track && known.has(e.ev.track) ? e.ev.track : NONE);
    // A hidden track has no lane, unless the selected event (which always shows) is in it.
    const inUse = new Set(events.map(keyOf));
    const hidden = this.filter.tracks;
    const defs: { track: string | null; name: string; color?: string }[] = tracks
      .filter((t) => !hidden.has(t.id) || inUse.has(t.id))
      .map((t) => ({ track: t.id, name: t.name, color: t.color }));
    const laneIndex = new Map(defs.map((d, i) => [d.track as string, i]));
    const loose = inUse.has(NONE) || (this.showLooseLane && !hidden.has(NONE));
    // With every track hidden there is still one lane to draw on; it has no name.
    if (loose || !defs.length) defs.push({ track: null, name: loose && tracks.length ? "No track" : "", color: undefined });
    const laneOf = (e: REvent) => laneIndex.get(keyOf(e)) ?? defs.length - 1;

    // Share the height out in whole rows: one each, the rest by how busy a lane is.
    const counts = defs.map(() => 0);
    for (const e of events) counts[laneOf(e)]++;
    const fixed = defs.map((d) => (d.name ? LANE_TOP : LANE_PAD) + LANE_PAD + FOOT);
    const bodyH = this.h - this.bodyTop - AXIS_H;
    const spare = Math.max(0, Math.floor((bodyH - fixed.reduce((x, y) => x + y, 0)) / ROW_H) - defs.length);
    const weights = counts.map((c) => Math.sqrt(c));
    const total = weights.reduce((x, y) => x + y, 0) || 1;
    const rowsOf = weights.map((wt) => 1 + Math.floor((spare * wt) / total));
    let left = spare - rowsOf.reduce((x, y) => x + y - 1, 0);
    for (const i of weights.map((_, i) => i).sort((p, q) => weights[q] - weights[p])) {
      if (left-- <= 0) break;
      rowsOf[i]++;
    }
    const used = fixed.reduce((x, y) => x + y, 0) + rowsOf.reduce((x, y) => x + y, 0) * ROW_H;
    const slack = Math.max(0, bodyH - used) / defs.length;
    let y = this.bodyTop;
    this.lanes = defs.map((d, i) => {
      const h = fixed[i] + rowsOf[i] * ROW_H + slack;
      const lane: Lane = { ...d, y, h, rows: rowsOf[i] };
      y += h;
      return lane;
    });

    const ppu = this.ppu;
    const X = (day: number) => this.scale.toU(day) * ppu;
    const selId = this.selection?.type === "event" ? this.selection.id : null;
    // Selecting must not move anything, so the selected event only jumps the queue
    // when it would otherwise find no room and not be drawn at all.
    const ordered = (first: string | null) =>
      [...events].sort(
        (a, b) =>
          Number(b.ev.id === first) - Number(a.ev.id === first) ||
          (b.ev.importance ?? 3) - (a.ev.importance ?? 3) ||
          Number(a.point) - Number(b.point) ||
          a.start - b.start,
      );
    // Per lane and row, what is occupied, sorted by start. `body` is where the
    // marker or bar ends; anything beyond it is that event's label.
    interface Slot {
      a: number;
      b: number;
      body: number;
      p: Placed;
    }
    let rows: Slot[][][] = [];
    const indexFor = (row: Slot[], a: number): number => {
      let lo = 0;
      let hi = row.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (row[mid].a < a) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };

    const place = (order: REvent[]): Placed[] => {
      rows = this.lanes.map((l) => Array.from({ length: l.rows }, () => []));
      return order.map((r) => placeOne(r));
    };
    const placeOne = (r: REvent): Placed => {
      const lane = laneOf(r);
      const fitted = this.fitText(r.ev.name, MAX_LABEL);
      let xa: number;
      let xb: number;
      let labelMode: Placed["labelMode"];
      if (r.point) {
        const xm = X((r.start + r.end + 1) / 2);
        xa = xm - 6;
        xb = xm + 6;
        labelMode = "right";
      } else {
        xa = X(r.start);
        xb = Math.max(X(r.end + 1), xa + 6);
        labelMode = fitted.w + 14 <= xb - xa ? "inside" : "right";
      }
      const p: Placed = { r, lane, row: -1, xa, xb, label: fitted.text, labelW: fitted.w, labelMode, color: this.colorOf(r) };
      const a = xa - 3;
      const body = xb + 3;
      const put = (i: number, at: number, b: number): void => {
        rows[lane][i].splice(at, 0, { a, b, body, p });
        p.row = i;
      };
      // First choice: a row with room for the label too.
      const full = labelMode === "right" ? xb + 9 + fitted.w : body;
      for (let i = 0; i < rows[lane].length && p.row < 0; i++) {
        const row = rows[lane][i];
        const at = indexFor(row, a);
        if ((at === 0 || row[at - 1].b <= a) && (at === row.length || row[at].a >= full)) put(i, at, full);
      }
      // Otherwise go without a label, taking a neighbour's label if that is all that is in the way:
      // showing that an event exists matters more than naming the one before it.
      for (let i = 0; i < rows[lane].length && p.row < 0; i++) {
        const row = rows[lane][i];
        const at = indexFor(row, a);
        if (at < row.length && row[at].a < body) continue;
        const prev = row[at - 1];
        if (prev && prev.body > a) continue;
        if (prev && prev.b > a) {
          prev.b = prev.body;
          prev.p.labelMode = "none";
        }
        if (labelMode === "right") p.labelMode = "none";
        put(i, at, body);
      }
      return p;
    };

    this.placed = place(ordered(null));
    if (selId && this.placed.some((p) => p.r.ev.id === selId && p.row < 0)) this.placed = place(ordered(selId));
  }

  // ---- drawing --------------------------------------------------------------

  readTheme(): void {
    // A token can be a mix of others (color-mix). The browser works each one out to a plain colour the canvas accepts.
    const probe = document.createElement("span");
    probe.hidden = true;
    this.root.append(probe);
    const v = (n: string) => {
      probe.style.color = `var(${n})`;
      return getComputedStyle(probe).color;
    };
    this.theme = {
      bg: v("--ft-bg"),
      on: v("--ft-on"),
      muted: v("--ft-muted"),
      line: v("--ft-line"),
      accent: v("--ft-accent"),
      onAccent: v("--ft-on-accent"),
      lane: v("--ft-lane"),
    };
    probe.remove();
    this.packKey = "";
    this.invalidate();
  }

  private resize(): void {
    const r = this.root.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const span = this.u1 - this.u0;
    const grew = this.w ? r.width / this.w : 1;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    // Keep the scale, not the range: a wider window shows more time.
    if (this.resolved && grew !== 1) this.u1 = this.u0 + span * grew;
    this.draw();
  }

  invalidate(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private rowY(p: Placed): number {
    const lane = this.lanes[p.lane];
    return lane.y + (lane.name ? LANE_TOP : LANE_PAD) + p.row * ROW_H + ROW_H / 2;
  }

  private draw(): void {
    if (!this.resolved || !this.w) return;
    this.pack();
    const { ctx, w, h, theme: t } = this;
    const off = this.u0 * this.ppu;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // Paint the background rather than clearing it, so the browser's "Copy image" gives an opaque picture.
    ctx.fillStyle = t.bg;
    ctx.fillRect(0, 0, w, h);
    const axisY = h - AXIS_H;
    const ticks = makeTicks(this.resolved.axisCal, (d) => this.dayToX(d), (x) => this.xToDay(x), w);

    // Lanes.
    ctx.font = FONT_SMALL;
    this.lanes.forEach((lane, i) => {
      if (i % 2 === 1) {
        ctx.fillStyle = t.lane;
        ctx.fillRect(0, lane.y, w, lane.h);
      }
      if (i > 0) {
        ctx.fillStyle = t.line;
        ctx.fillRect(0, Math.round(lane.y), w, 1);
      }
    });

    // Grid lines under everything else.
    ctx.fillStyle = t.line;
    for (const tick of ticks) if (tick.major && tick.label) ctx.fillRect(Math.round(tick.x), this.bodyTop, 1, axisY - this.bodyTop);

    // Now.
    if (this.resolved.hasNow) {
      const x = this.dayToX(this.resolved.now + 1);
      if (x >= 0 && x <= w) {
        ctx.fillStyle = t.accent;
        ctx.globalAlpha = 0.55;
        ctx.fillRect(Math.round(x), this.bodyTop, 1.5, axisY - this.bodyTop);
        ctx.globalAlpha = 1;
      }
    }

    this.drawEvents(off);
    if (!this.shown.length && isFiltering(this.filter)) {
      ctx.font = FONT;
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.fillStyle = t.muted;
      ctx.fillText("No events match the filter.", w / 2, (this.bodyTop + axisY) / 2);
      ctx.textAlign = "start";
    }
    this.drawLaneLabels();
    if (this.stripH) this.drawEras();
    this.drawAxis(ticks, this.stripH, true);
    this.drawAxis(ticks, axisY, false);
  }

  private drawEvents(off: number): void {
    const { ctx, w, theme: t } = this;
    const selId = this.selection?.type === "event" ? this.selection.id : null;
    ctx.textBaseline = "middle";
    ctx.font = FONT;
    for (const p of this.placed) {
      const xa = p.xa - off;
      const xb = p.xb - off;
      const lane = this.lanes[p.lane];
      const right = p.labelMode === "right" ? xb + 6 + p.labelW : xb;
      if (right < -4 || xa > w + 4) continue;
      if (p.row < 0) {
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = p.color;
        ctx.fillRect(xa, lane.y + lane.h - FOOT, Math.max(2, Math.min(xb - xa, w)), 4);
        ctx.globalAlpha = 1;
        continue;
      }
      const cy = this.rowY(p);
      const selected = p.r.ev.id === selId;
      if (p.r.point) {
        const xm = (xa + xb) / 2;
        // A whisker for how long the stated period is, once it is wide enough to matter.
        const pa = this.dayToX(p.r.start);
        const pb = this.dayToX(p.r.end + 1);
        if (pb - pa > 16) {
          ctx.globalAlpha = 0.28;
          ctx.fillStyle = p.color;
          ctx.fillRect(pa, cy - 1, pb - pa, 2);
          ctx.globalAlpha = 1;
        }
        ctx.beginPath();
        ctx.moveTo(xm, cy - 6);
        ctx.lineTo(xm + 6, cy);
        ctx.lineTo(xm, cy + 6);
        ctx.lineTo(xm - 6, cy);
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.fill();
        if (selected) {
          ctx.lineWidth = 2;
          ctx.strokeStyle = t.on;
          ctx.stroke();
        }
      } else {
        const x = Math.max(xa, -8);
        const bw = Math.min(xb, w + 8) - x;
        ctx.beginPath();
        ctx.roundRect(x, cy - BAR_H / 2, bw, BAR_H, 4);
        ctx.globalAlpha = p.r.approx ? 0.75 : 1;
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.globalAlpha = 1;
        if (p.r.ev.ongoing) {
          // Open-ended: fade the right end instead of closing it.
          const g = ctx.createLinearGradient(xb - 18, 0, xb, 0);
          g.addColorStop(0, "rgba(0,0,0,0)");
          g.addColorStop(1, t.bg);
          ctx.fillStyle = g;
          ctx.fillRect(xb - 18, cy - BAR_H / 2 - 1, 19, BAR_H + 2);
        }
        if (selected) {
          ctx.lineWidth = 2;
          ctx.strokeStyle = t.on;
          ctx.beginPath();
          ctx.roundRect(x, cy - BAR_H / 2, bw, BAR_H, 4);
          ctx.stroke();
          if (this.delegate) {
            ctx.fillStyle = t.bg;
            for (const hx of [xa, xb]) {
              ctx.beginPath();
              ctx.roundRect(hx - 3.5, cy - 7, 7, 14, 2);
              ctx.fill();
              ctx.stroke();
            }
          }
        }
        if (p.labelMode === "inside") {
          // Keep the name on screen while its bar runs off the left edge.
          const lx = Math.min(Math.max(xa + 7, 7), xb - p.labelW - 7);
          ctx.fillStyle = this.textOn(p.color);
          ctx.fillText(p.label, lx, cy + 0.5);
        }
      }
      if (p.labelMode === "right") {
        ctx.fillStyle = selected ? t.on : t.muted;
        if (selected) ctx.font = `600 ${FONT}`;
        ctx.fillText(p.label, xb + 6, cy + 0.5);
        if (selected) ctx.font = FONT;
      }
    }
  }

  private drawLaneLabels(): void {
    const { ctx, theme: t } = this;
    ctx.font = LANE_FONT;
    ctx.textBaseline = "middle";
    for (const lane of this.lanes) {
      if (!lane.name) continue;
      const text = lane.name.toUpperCase();
      const tw = this.measure(text, LANE_FONT);
      ctx.fillStyle = t.bg;
      ctx.globalAlpha = 0.82;
      ctx.beginPath();
      ctx.roundRect(6, lane.y + 2, tw + 12, 17, 4);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = t.muted;
      ctx.fillText(text, 12, lane.y + 11);
    }
  }

  private eraRect(e: REra): { x: number; y: number; w: number } | null {
    const row = this.visibleBands().indexOf(e.band);
    if (row < 0) return null;
    const xa = this.dayToX(e.start);
    const xb = this.dayToX(e.end + 1);
    return { x: xa, y: 3 + row * ERA_ROW, w: Math.max(xb - xa, 2) };
  }

  private drawEras(): void {
    const { ctx, w, theme: t } = this;
    ctx.fillStyle = t.bg;
    ctx.fillRect(0, 0, w, this.stripH);
    ctx.font = `600 ${FONT}`;
    ctx.textBaseline = "middle";
    const selId = this.selection?.type === "era" ? this.selection.id : null;
    for (const e of this.resolved.eras) {
      const r = this.eraRect(e);
      if (!r || r.x > w || r.x + r.w < 0) continue;
      const x = Math.max(r.x, -6);
      const bw = Math.min(r.x + r.w, w + 6) - x;
      const color = e.era.color ?? t.accent;
      ctx.beginPath();
      ctx.roundRect(x + 1, r.y, Math.max(bw - 2, 1), ERA_ROW - 4, 4);
      ctx.fillStyle = color;
      ctx.fill();
      if (e.era.id === selId) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = t.on;
        ctx.stroke();
      }
      const visW = Math.min(r.x + r.w, w) - Math.max(r.x, 0);
      if (visW > 34) {
        const fitted = this.fitText(e.era.name, visW - 14);
        ctx.fillStyle = this.textOn(color);
        ctx.fillText(fitted.text, Math.max(r.x, 0) + (visW - fitted.w) / 2, r.y + (ERA_ROW - 4) / 2 + 0.5);
      }
    }
    ctx.fillStyle = t.line;
    ctx.fillRect(0, this.stripH - 1, w, 1);
  }

  /** The axis band starting at y0. The top copy is the bottom one mirrored: its line and ticks sit on its lower edge. */
  private drawAxis(ticks: ReturnType<typeof makeTicks>, y0: number, top: boolean): void {
    const { ctx, w, theme: t } = this;
    ctx.fillStyle = t.bg;
    ctx.fillRect(0, y0, w, AXIS_H);
    const edge = top ? y0 + AXIS_H : y0;
    // A label baseline `off` px below the line on the bottom axis, mirrored about the line on the top one.
    const textY = (off: number) => (top ? edge - off + 9 : edge + off);
    const tickY = (len: number) => (top ? edge - len : edge);
    ctx.fillStyle = t.on;
    ctx.fillRect(0, top ? edge - 2 : edge, w, 2);
    const hasDays = ticks.some((k) => k.day && k.label);
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "center";
    for (const k of ticks) {
      if (k.x < -40 || k.x > w + 40) continue;
      ctx.fillStyle = k.major ? t.on : t.muted;
      const len = k.major ? (k.label ? 9 : 6) : k.day ? 4 : 7;
      ctx.fillRect(Math.round(k.x), tickY(len), 1, len);
      if (!k.label) continue;
      if (k.day) {
        ctx.font = FONT_SMALL;
        ctx.fillStyle = t.muted;
        ctx.fillText(k.label, k.x, textY(17));
      } else {
        ctx.font = k.major ? `600 ${FONT}` : FONT_SMALL;
        ctx.fillStyle = k.major ? t.on : t.muted;
        ctx.fillText(k.label, k.x, textY(hasDays ? 34 : 24));
      }
    }
    // Zoomed inside a single year or month: say which one at the left edge.
    if (ticks.some((k) => !k.major)) {
      ctx.textAlign = "start";
      const cal = this.resolved.axisCal;
      const text = formatDay(cal, Math.floor(this.xToDay(0)), hasDays ? "month" : "year");
      ctx.font = `600 ${FONT}`;
      const tw = ctx.measureText(text).width;
      const firstMajor = Math.min(...ticks.filter((k) => k.major && k.label && k.x > 0).map((k) => k.x), Infinity);
      if (firstMajor > tw + 60) {
        const ty = textY(hasDays ? 34 : 24);
        ctx.fillStyle = t.bg;
        ctx.fillRect(0, ty - 13, tw + 22, 18);
        ctx.fillStyle = t.on;
        ctx.fillText(text, 8, ty);
      }
      ctx.textAlign = "center";
    }
    if (this.resolved.hasNow) {
      const x = this.dayToX(this.resolved.now + 1);
      if (x >= 0 && x <= w) {
        ctx.fillStyle = t.accent;
        ctx.beginPath();
        const dir = top ? -1 : 1;
        ctx.moveTo(x, edge + 2 * dir);
        ctx.lineTo(x - 5, edge + 10 * dir);
        ctx.lineTo(x + 5, edge + 10 * dir);
        ctx.fill();
      }
    }
    ctx.textAlign = "start";
  }

  // ---- hit-testing ----------------------------------------------------------

  hitTest(x: number, y: number): Hit {
    if (y >= this.h - AXIS_H) return { type: "axis" };
    if (y < this.stripH) {
      const bands = this.visibleBands();
      const band = bands[Math.min(bands.length - 1, Math.max(0, Math.floor((y - 3) / ERA_ROW)))];
      for (const e of [...this.resolved.eras].reverse()) {
        const r = this.eraRect(e);
        if (!r || y < r.y || y > r.y + ERA_ROW - 4 || x < r.x - 4 || x > r.x + r.w + 4) continue;
        const selected = this.selection?.type === "era" && this.selection.id === e.era.id;
        let edge: Hit["edge"];
        if (selected && this.delegate) {
          if (Math.abs(x - r.x) <= 6) edge = "start";
          else if (Math.abs(x - (r.x + r.w)) <= 6) edge = "end";
        }
        return { type: "era", id: e.era.id, edge, band };
      }
      return { type: "strip", band };
    }
    if (y < this.bodyTop) return { type: "axis" };
    // The name of a lane, when there is another track to set it apart from.
    if (this.trackKeys.length > 1 && x >= 6) {
      for (const lane of this.lanes) {
        if (!lane.name || y < lane.y + 2 || y > lane.y + 19) continue;
        if (x <= 18 + this.measure(lane.name.toUpperCase(), LANE_FONT)) return { type: "lane", track: lane.track, label: true };
      }
    }
    const off = this.u0 * this.ppu;
    for (let i = 0; i < this.placed.length; i++) {
      const p = this.placed[i];
      if (p.row < 0) continue;
      const cy = this.rowY(p);
      if (Math.abs(y - cy) > ROW_H / 2 - 1) continue;
      const xa = p.xa - off;
      const xb = p.xb - off;
      const right = p.labelMode === "right" ? xb + 6 + p.labelW : xb;
      if (x < xa - 5 || x > right + 3) continue;
      const selected = this.selection?.type === "event" && this.selection.id === p.r.ev.id;
      let edge: Hit["edge"];
      if (selected && this.delegate && !p.r.point) {
        if (Math.abs(x - xa) <= 6) edge = "start";
        else if (Math.abs(x - xb) <= 6) edge = "end";
      }
      return { type: "event", id: p.r.ev.id, edge, track: this.lanes[p.lane].track };
    }
    return { type: "lane", track: this.trackAt(y) };
  }

  /** Track id of the lane at screen position y (null: the lane without a track). */
  trackAt(y: number): string | null {
    for (const lane of this.lanes) if (y < lane.y + lane.h) return lane.track;
    return this.lanes[this.lanes.length - 1]?.track ?? null;
  }

  // ---- input ----------------------------------------------------------------

  private bindInput(): void {
    const c = this.canvas;
    const pointers = new Map<number, { x: number; y: number }>();
    let gesture: Gesture | null = null;
    let down: { x: number; y: number; hit: Hit; moved: boolean } | null = null;
    let pinch = 0;
    const pos = (e: PointerEvent | WheelEvent | MouseEvent) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    c.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const p = pos(e);
      pointers.set(e.pointerId, p);
      c.setPointerCapture(e.pointerId);
      this.tip.hidden = true;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
        gesture = null;
        down = null;
        return;
      }
      const hit = this.hitTest(p.x, p.y);
      down = { ...p, hit, moved: false };
      gesture = this.delegate?.down(hit, p.x, p.y, e) ?? null;
      if (!gesture) c.style.cursor = "grabbing";
    });

    c.addEventListener("pointermove", (e) => {
      const p = pos(e);
      const last = pointers.get(e.pointerId);
      if (!last) {
        this.hover(p.x, p.y);
        return;
      }
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch > 0 && d > 0) this.zoomBy(pinch / d, (a.x + b.x) / 2);
        pinch = d;
        return;
      }
      if (!down) return;
      if (!down.moved && Math.hypot(p.x - down.x, p.y - down.y) < 4) return;
      down.moved = true;
      if (gesture) gesture.move(p.x, p.y);
      else this.panBy(last.x - p.x);
    });

    const end = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      const p = pos(e);
      if (down && pointers.size === 0) {
        if (gesture) gesture.up(p.x, p.y, down.moved);
        else if (!down.moved) {
          const hit = down.hit;
          if (hit.label) this.focusTrack(hit.track ?? null);
          else this.select(hit.type === "event" || hit.type === "era" ? { type: hit.type, id: hit.id! } : null);
        }
      }
      if (pointers.size === 0) {
        gesture = null;
        down = null;
        pinch = 0;
        this.hover(p.x, p.y);
      }
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", end);
    c.addEventListener("pointerleave", () => {
      this.tip.hidden = true;
    });

    c.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const p = pos(e);
        if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
          this.panBy(e.deltaX || e.deltaY);
        } else {
          const unit = e.deltaMode === 1 ? 32 : 1;
          this.zoomBy(Math.exp((e.deltaY * unit) / (e.ctrlKey ? 120 : 420)), p.x);
        }
      },
      { passive: false },
    );

    c.addEventListener("dblclick", (e) => {
      const p = pos(e);
      const hit = this.hitTest(p.x, p.y);
      // The two clicks already focused the track and brought the rest back.
      if (hit.label) return;
      if (this.delegate?.dblclick(hit, p.x, p.y)) return;
      if (hit.type === "event" || hit.type === "era") this.reveal({ type: hit.type, id: hit.id! });
      else this.zoomBy(0.5, p.x);
    });

    c.addEventListener("keydown", (e) => {
      if (this.delegate?.key(e)) {
        e.preventDefault();
        return;
      }
      const step = e.shiftKey ? this.w * 0.5 : 80;
      if (e.key === "ArrowLeft") this.panBy(-step);
      else if (e.key === "ArrowRight") this.panBy(step);
      else if (e.key === "+" || e.key === "=") this.zoomBy(0.7);
      else if (e.key === "-" || e.key === "_") this.zoomBy(1 / 0.7);
      else if (e.key === "Home") this.fit();
      else if (e.key === "Escape") this.select(null);
      else if (e.key === "[" || e.key === "]") this.step(e.key === "]" ? 1 : -1);
      else return;
      e.preventDefault();
    });
  }

  /** Selects the next or previous event in time. */
  step(dir: 1 | -1): void {
    const list = [...this.shownEvents()].sort((a, b) => a.start - b.start || a.end - b.end);
    if (!list.length) return;
    const cur = this.selection?.type === "event" ? list.findIndex((e) => e.ev.id === this.selection!.id) : -1;
    let i: number;
    if (cur >= 0) i = (cur + dir + list.length) % list.length;
    else {
      const mid = this.xToDay(this.w / 2);
      i = dir > 0 ? Math.max(0, list.findIndex((e) => e.start >= mid)) : Math.max(0, list.findLastIndex((e) => e.start <= mid));
    }
    const sel = { type: "event" as const, id: list[i].ev.id };
    this.select(sel);
    this.reveal(sel);
  }

  private hover(x: number, y: number): void {
    const hit = this.hitTest(x, y);
    let cursor = "grab";
    if (hit.edge) cursor = "ew-resize";
    else if (hit.type === "event" || hit.type === "era") cursor = this.delegate ? "move" : "pointer";
    else if (hit.label) cursor = "pointer";
    else if (this.delegate && (hit.type === "lane" || hit.type === "strip")) cursor = "crosshair";
    this.canvas.style.cursor = cursor;

    let name: string | undefined;
    if (hit.type === "event") name = this.resolved.events.find((e) => e.ev.id === hit.id)?.ev.name;
    else if (hit.type === "era") name = this.resolved.eras.find((e) => e.era.id === hit.id)?.era.name;
    else if (hit.label) {
      const key = hit.track ?? NONE;
      const alone = !this.filter.tracks.has(key) && this.trackKeys.every((k) => k === key || this.filter.tracks.has(k));
      name = alone ? "Show all tracks" : `Show only ${this.lanes.find((l) => l.track === (hit.track ?? null))?.name ?? "this track"}`;
    }
    if (!name) {
      this.tip.hidden = true;
      return;
    }
    this.tip.textContent = name;
    this.tip.hidden = false;
    const tw = this.tip.offsetWidth;
    this.tip.style.left = `${Math.min(Math.max(4, x - tw / 2), this.w - tw - 4)}px`;
    this.tip.style.top = `${y < 60 ? y + 22 : y - 34}px`;
  }
}

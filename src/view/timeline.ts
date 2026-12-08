// The timeline itself: one canvas holding the era strip, the event lanes and
// the axis, with pan, zoom, selection and hit-testing. Editing plugs in
// through `delegate`; this file knows nothing about how documents change.

import { parseDate, spanOf, type Precision } from "../core/calendar";
import { toDateString } from "../core/format";
import { filterKeys, isFiltering, matcher, NONE, NO_FILTER, prune, toggleOnly, type Filter } from "../core/filter";
import { resolveDoc, type REra, type REvent, type Resolved } from "../core/model";
import type { TimelineDoc } from "../core/types";
import { makeScale, type Scale, type ScaleKind } from "./scale";
import type { makeTicks } from "./ticks";
import { colorOf, fitText, measure, pack, rowY } from "./layout";
import { draw, drawAxis, drawEras, drawEvents, drawLaneLabels, eraRect, refreshTheme, textOn } from "./draw";
import { hitTest, trackAt } from "./hit";
import { bindInput, hover, step } from "./input";
import { ERA_ROW, AXIS_H, FONT, MIN_SPAN_DAYS } from "./metrics";
import type { Selection, Hit, Delegate, Lane, Placed, Theme } from "./types";

export type { Selection, Hit, Gesture, Delegate } from "./types";

export class TimelineView {
  readonly canvas: HTMLCanvasElement;
  /** @internal */
  ctx: CanvasRenderingContext2D;
  /** @internal */
  tip: HTMLDivElement;
  /** @internal */
  w = 0;
  /** @internal */
  h = 0;
  /** @internal */
  dpr = 1;

  resolved!: Resolved;
  /** @internal */
  scale!: Scale;
  /** Visible window in u coordinates. @internal */
  u0 = 0;
  private u1 = 1;
  /** @internal */
  lanes: Lane[] = [];
  /** @internal */
  placed: Placed[] = [];
  /** @internal */
  packKey = "";
  /** @internal */
  docVersion = 0;
  /** @internal */
  filterVersion = 0;
  /** @internal */
  shown: REvent[] = [];
  private shownKey = "";
  /** Every track that can be hidden, as the filter names them. @internal */
  trackKeys: string[] = [];
  /** @internal */
  theme!: Theme;
  private frame = 0;
  /** @internal */
  textW = new Map<string, number>();

  selection: Selection = null;
  delegate: Delegate | null = null;
  showEras = true;
  /** Always draw a lane for events without a track, so there is somewhere to drop them. */
  showLooseLane = false;
  onSelect: (s: Selection) => void = () => {};
  /** Hidden tracks and categories. Change it with `setFilter`. */
  filter: Filter = NO_FILTER;
  /** Called when the filter changes, or the document it applies to. */
  onFilterChange: () => void = () => {};

  constructor(/** @internal */ public root: HTMLElement) {
    this.canvas = document.createElement("canvas");
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("role", "application");
    this.canvas.setAttribute("aria-label", "Timeline. Drag to pan, scroll to zoom, arrow keys to move.");
    this.ctx = this.canvas.getContext("2d")!;
    this.tip = document.createElement("div");
    this.tip.className = "tip";
    this.tip.hidden = true;
    root.append(this.canvas, this.tip);
    this.refreshTheme();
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

  /** Shows one track alone; again on the track that already stands alone, shows them all. @internal */
  focusTrack(track: string | null): void {
    this.setFilter({ tracks: toggleOnly(this.filter.tracks, this.trackKeys, track ?? NONE), categories: this.filter.categories });
  }

  /** The events the filter leaves. The selected one always shows, so an event being edited never drops out of sight. @internal */
  shownEvents(): REvent[] {
    const selId = this.selId("event") ?? "";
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

  /** @internal */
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

  /** The id of the selected event or era when it is of this type, else null. @internal */
  selId(type: "event" | "era"): string | null {
    return this.selection?.type === type ? this.selection.id : null;
  }

  select(sel: Selection, notify = true): void {
    const same = sel?.type === this.selection?.type && sel?.id === this.selection?.id;
    this.selection = sel;
    this.invalidate();
    if (notify && !same) this.onSelect(sel);
  }

  // ---- coordinates ----------------------------------------------------------

  /** @internal */
  get ppu(): number {
    return this.w / (this.u1 - this.u0);
  }

  /** @internal */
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
    const monthLen = cal.avgMonthDays(y);
    if (dayPx >= 9) return "day";
    if (dayPx * monthLen >= 34) return "month";
    return "year";
  }

  /** A date string in the default calendar for the period under screen position x. */
  dateAt(x: number, unit = this.snapUnit(x)): string {
    return toDateString(this.resolved.set.defaultCal, Math.floor(this.xToDay(x)), unit);
  }

  /** @internal */
  get stripH(): number {
    return this.showEras && this.resolved.bands.length ? this.visibleBands().length * ERA_ROW + 6 : 0;
  }

  /** Where the lanes start: under the era strip and the top copy of the axis. @internal */
  get bodyTop(): number {
    return this.stripH + AXIS_H;
  }

  /** @internal */
  visibleBands(): string[] {
    const wanted = this.resolved.doc.view?.eraStrip?.bands;
    return wanted?.length ? wanted.filter((b) => this.resolved.bands.includes(b)) : this.resolved.bands;
  }

  // ---- layout ---------------------------------------------------------------

  /** @internal */
  measure(text: string, font = FONT): number {
    return measure.call(this, text, font);
  }

  /** @internal */
  fitText(text: string, max: number): { text: string; w: number } {
    return fitText.call(this, text, max);
  }

  /** Text colour on a bar: the theme's own pair for the accent, else whichever of dark and light reads better. @internal */
  textOn(color: string): string {
    return textOn.call(this, color);
  }

  /** @internal */
  colorOf(r: REvent): string {
    return colorOf.call(this, r);
  }

  /**
   * Assigns every event a lane and a row. The result depends on the zoom but
   * not on where the view is panned to, so labels never jump while dragging.
   * @internal
   */
  pack(): void {
    pack.call(this);
  }

  // ---- drawing --------------------------------------------------------------

  /** Takes the page's current theme colours and redraws (src/page/theme.ts calls it). */
  refreshTheme(): void {
    refreshTheme.call(this);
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

  /** @internal */
  rowY(p: Placed): number {
    return rowY.call(this, p);
  }

  private draw(): void {
    draw.call(this);
  }

  /** @internal */
  drawEvents(off: number): void {
    drawEvents.call(this, off);
  }

  /** @internal */
  drawLaneLabels(): void {
    drawLaneLabels.call(this);
  }

  /** @internal */
  eraRect(e: REra): { x: number; y: number; w: number } | null {
    return eraRect.call(this, e);
  }

  /** @internal */
  drawEras(): void {
    drawEras.call(this);
  }

  /** The axis band starting at y0. The top copy is the bottom one mirrored: its line and ticks sit on its lower edge. @internal */
  drawAxis(ticks: ReturnType<typeof makeTicks>, y0: number, top: boolean): void {
    drawAxis.call(this, ticks, y0, top);
  }

  // ---- hit-testing ----------------------------------------------------------

  hitTest(x: number, y: number): Hit {
    return hitTest.call(this, x, y);
  }

  /** Track id of the lane at screen position y (null: the lane without a track). */
  trackAt(y: number): string | null {
    return trackAt.call(this, y);
  }

  // ---- input ----------------------------------------------------------------

  private bindInput(): void {
    bindInput.call(this);
  }

  /** Selects the next or previous event in time. */
  step(dir: 1 | -1): void {
    step.call(this, dir);
  }

  /** @internal */
  hover(x: number, y: number): void {
    hover.call(this, x, y);
  }
}

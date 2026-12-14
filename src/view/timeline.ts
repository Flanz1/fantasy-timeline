// The timeline itself: one canvas holding the era strip, the axis and the event lanes, inside a container that
// scrolls the lanes up and down, with pan, zoom, selection and hit-testing. The names and controls of the lanes and
// the "+N events" buttons are real elements laid over the canvas (overlay.ts). Editing plugs in through `delegate`;
// this file knows nothing about how documents change.

import { parseDate, spanOf, type Precision } from "../core/calendar";
import { toDateString } from "../core/format";
import { filterKeys, isFiltering, matcher, NONE, NO_FILTER, prune, toggleOnly, type Filter } from "../core/filter";
import { resolveDoc, type REra, type REvent, type Resolved } from "../core/model";
import type { TimelineDoc } from "../core/types";
import { makeScale, type Scale, type ScaleKind } from "./scale";
import type { Tick } from "./ticks";
import { h } from "../shared/dom";
import { colorOf, fitText, groupY, measure, pack, rowY, type Zone } from "./layout";
import { draw, drawAxis, drawEras, drawEvents, eraRect, refreshTheme, textOn } from "./draw";
import { hitTest, trackAt } from "./hit";
import { bindInput, hover, step } from "./input";
import { groupInfo, periodsInView, syncOverlay } from "./overlay";
import { ERA_ROW, AXIS_H, FONT, MIN_SPAN_DAYS, ROWS, ROWS_COARSE, openingWindow, type RowMetrics } from "./metrics";
import type { Selection, Hit, Delegate, Group, GroupInfo, Lane, PeriodsInfo, Placed, Placement, Theme } from "./types";

export type { Selection, Hit, Gesture, Delegate, GroupInfo, PeriodsInfo, Placement } from "./types";

export class TimelineView {
  readonly canvas: HTMLCanvasElement;
  /** Scrolls the lanes up and down; the canvas stays put inside it. Absent on a view with no page (the tests). @internal */
  scroller?: HTMLDivElement;
  /** Holds the lane headings and the "+N events" buttons, clipped to the lanes. @internal */
  overlay?: HTMLDivElement;
  /** Makes the scroll container as tall as the lanes. @internal */
  spacer?: HTMLDivElement;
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
  /** What is drawn. @internal */
  placed: Placed[] = [];
  /** Where each shown event is at this zoom. @internal */
  where = new Map<string, Placement>();
  /** @internal */
  packKey = "";
  /** The part of `packKey` that decides what the "+N events" buttons stand for. @internal */
  zoomKey = "";
  /** The timeline's own range, in u coordinates, while the view has no width yet to open on it with. @internal */
  opening: [number, number] | null = null;
  /** Lanes that are collapsed, and lanes given more rows, by track (NONE: the lane without a track). Never saved. @internal */
  collapsedLanes = new Set<string>();
  /** @internal */
  moreRowLanes = new Set<string>();
  /** @internal */
  laneVersion = 0;
  /** The row heights each lane is easing between. @internal */
  zones = new Map<string, Zone>();
  /** A lane is still growing or shrinking. @internal */
  easing = false;
  /** Height of everything that scrolls: the pinned strip and axis, all the lanes and `bottomPad`. @internal */
  contentH = 0;
  /** A touch screen: rows are taller. @internal */
  coarse = false;
  /** The event `reveal` is still bringing into sight, while the window glides there. @internal */
  revealing: string | null = null;
  private gliding = false;
  private spacerH = -1;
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
  /** Titles already cut to a width. @internal */
  fits = new Map<string, { text: string; w: number }>();

  selection: Selection = null;
  private editing: Delegate | null = null;
  /** How far the lanes are scrolled down, in px. Change it with `scrollTo` or `scrollBy`. */
  scrollY = 0;
  /** Space under the last lane, for whatever the page lays over the bottom of the timeline. */
  bottomPad = 12;
  showEras = true;
  /** Always draw a lane for events without a track, so there is somewhere to drop them. */
  showLooseLane = false;
  onSelect: (s: Selection) => void = () => {};
  /** Hidden tracks and categories. Change it with `setFilter`. */
  filter: Filter = NO_FILTER;
  /** Called when the filter changes, or the document it applies to. */
  onFilterChange: () => void = () => {};
  /** A "+N events" button was pressed; `opener` is the button. Until the page sets this, it zooms in on the group. */
  onGroup: (info: GroupInfo, opener: HTMLElement) => void = (g) => {
    const pad = (g.end + 1 - g.start) * 0.15;
    this.showDays(g.start - pad, g.end + 1 + pad);
  };
  /** A lane's "+N periods" chip was pressed; `opener` is the chip. */
  onPeriods: (info: PeriodsInfo, opener: HTMLElement) => void = () => {};
  /**
   * The events were packed again because the zoom, the filter, the document or a lane's state changed (not for a
   * selection or a new width): what a "+N events" button stood for a moment ago may no longer be so.
   */
  onRepack: () => void = () => {};

  constructor(/** @internal */ public root: HTMLElement) {
    this.canvas = document.createElement("canvas");
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute("role", "application");
    this.canvas.setAttribute(
      "aria-label",
      "Timeline. Drag or use the arrow keys to move through time and up and down the tracks; hold Ctrl and scroll, or press plus and minus, to zoom.",
    );
    this.ctx = this.canvas.getContext("2d")!;
    this.overlay = h("div", { class: "ft-overlay" });
    this.spacer = h("div", { class: "ft-spacer" });
    // The layer has no height and sticks to the top, so what is in it is placed against the view, as the canvas is.
    this.scroller = h("div", { class: "ft-scroll" }, h("div", { class: "ft-layer" }, this.overlay), this.canvas, this.spacer);
    this.tip = document.createElement("div");
    this.tip.className = "tip";
    this.tip.hidden = true;
    root.append(this.scroller, this.tip);
    const touch = matchMedia("(pointer: coarse)");
    this.coarse = touch.matches;
    touch.addEventListener("change", () => {
      this.coarse = touch.matches;
      this.invalidate();
    });
    this.refreshTheme();
    new ResizeObserver(() => this.resize()).observe(root);
    this.bindInput();
  }

  /** Edit mode's hooks, or null. In edit mode a finger drags events, so the view scrolls the lanes itself. */
  get delegate(): Delegate | null {
    return this.editing ?? null;
  }

  set delegate(d: Delegate | null) {
    this.editing = d;
    this.canvas.style.touchAction = d ? "none" : "";
  }

  // ---- document and view ----------------------------------------------------

  setDoc(doc: TimelineDoc, opts: { keepView?: boolean } = {}): void {
    const first = !this.resolved;
    const range = first ? null : this.visibleDays();
    this.resolved = resolveDoc(doc);
    this.docVersion++;
    this.trackKeys = filterKeys(doc).tracks;
    // A lane keeps its state while its track is still there.
    const tracks = new Set([NONE, ...(doc.tracks ?? []).map((t) => t.id)]);
    for (const set of [this.collapsedLanes, this.moreRowLanes]) for (const k of set) if (!tracks.has(k)) set.delete(k);
    this.filter = prune(this.filter, doc);
    const kind: ScaleKind = this.scale?.kind ?? doc.view?.scale ?? "log";
    this.scale = makeScale(kind, this.resolved.now);
    // A view still waiting for its width has not opened on anything yet: it opens on the new document's range.
    if (range && opts.keepView !== false && !this.opening) this.showDays(range.start, range.end, false);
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

  /**
   * Opens on the document's `view.range`, or on everything. A narrow view (a phone) opens on the start of the range,
   * at the zoom a wide view would show all of it at; `exact` asks for the whole range whatever the width.
   */
  resetView(exact = false): void {
    const r = this.resolved.doc.view?.range;
    if (r) {
      try {
        const a = spanOf(parseDate(r.start, this.resolved.set)).start;
        const b = spanOf(parseDate(r.end, this.resolved.set)).end + 1;
        const pad = (b - a) * 0.04;
        const whole: [number, number] = [this.scale.toU(a - pad), this.scale.toU(b + pad)];
        const [u0, u1] = exact ? whole : openingWindow(whole[0], whole[1], this.w);
        this.setWindow(u0, u1, false);
        // No width yet: the first one the view gets decides (see `resize`).
        if (!exact && !this.w) this.opening = whole;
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
    const opening = this.opening;
    this.scale = makeScale(kind, this.resolved.now);
    if (opening) this.resetView();
    else this.showDays(start, end, false);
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
  /** Where a glide under way started and where it ends, so a resize in the middle of it can keep both to scale. */
  private glide: { from: [number, number]; to: [number, number] } | null = null;
  private setWindow(a: number, b: number, animate: boolean): void {
    cancelAnimationFrame(this.anim);
    [a, b] = this.clampWindow(a, b);
    this.gliding = false;
    this.glide = null;
    this.opening = null;
    if (!animate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      this.u0 = a;
      this.u1 = b;
      this.invalidate();
      return;
    }
    this.gliding = true;
    const glide = (this.glide = { from: [this.u0, this.u1], to: [a, b] });
    const t0 = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / 260);
      const e = 1 - (1 - k) ** 3;
      const { from, to } = glide;
      this.u0 = from[0] + (to[0] - from[0]) * e;
      this.u1 = from[1] + (to[1] - from[1]) * e;
      this.invalidate();
      if (k < 1) this.anim = requestAnimationFrame(step);
      else {
        this.gliding = false;
        this.glide = null;
      }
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

  /** Moves through time, keeping the zoom, until `day` is `at` of the way across the view (0: its left edge). */
  showDay(day: number, at = 0.25, animate = true): void {
    const span = this.u1 - this.u0;
    const u = this.scale.toU(day) - span * at;
    this.setWindow(u, u + span, animate);
  }

  /** @internal */
  panBy(px: number): void {
    const du = (px / this.w) * (this.u1 - this.u0);
    this.setWindow(this.u0 + du, this.u1 + du, false);
  }

  /**
   * Brings an event or era into view: pans (zooming only if it does not fit), opens the event's lane if it is
   * collapsed, and scrolls the lanes to the row the event is in, or to the "+N events" button that holds it.
   */
  reveal(sel: NonNullable<Selection>): void {
    const item = sel.type === "event" ? this.resolved.events.find((e) => e.ev.id === sel.id) : this.resolved.eras.find((e) => e.era.id === sel.id);
    if (!item) return;
    const a = this.dayToX(item.start);
    const b = this.dayToX(item.end + 1);
    if (a < 40 || b > this.w - 40) {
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
    if (sel.type !== "event" || !("ev" in item)) return;
    const track = item.ev.track !== undefined && this.resolved.doc.tracks?.some((t) => t.id === item.ev.track) ? item.ev.track : NONE;
    if (this.collapsedLanes.delete(track)) this.laneVersion++;
    this.revealing = sel.id;
    this.settleReveal();
    this.invalidate();
  }

  /** Scrolls the lanes until the event being revealed is in sight, and stops once nothing is moving any more. @internal */
  settleReveal(): void {
    const id = this.revealing;
    if (!id || !this.w) return;
    this.pack();
    const at = this.where.get(id);
    const m = this.rows;
    const scroll = Math.round(this.scrollY);
    let top: number | null = null;
    let height = 0;
    if (at?.type === "drawn") {
      const p = this.placed.find((q) => q.r.ev.id === id)!;
      height = p.period ? m.period : m.event;
      top = this.rowY(p) - height / 2;
    } else if (at) {
      const lane = this.lanes.find((l) => l.track === at.track);
      if (lane && at.type === "group") {
        height = m.overflow;
        top = groupY.call(this, lane) - height / 2;
      } else if (lane) {
        // In the list behind the lane's "+N periods" chip: show the heading the chip is in.
        height = lane.head;
        top = lane.y - scroll;
      }
    }
    if (top !== null) {
      // Clear of whatever the page lays over the bottom of the timeline (`bottomPad` says how much room that takes).
      const floor = this.h - Math.max(4, this.bottomPad - 8);
      if (top < this.bodyTop + 4) this.scrollBy(top - this.bodyTop - 4);
      else if (top + height > floor) this.scrollBy(top + height - floor);
    }
    if (!this.gliding && !this.easing) this.revealing = null;
  }

  // ---- lanes ----------------------------------------------------------------

  /** Collapses a lane to its heading, or opens it again (null: the lane of events without a track). */
  toggleCollapsed(track: string | null): void {
    this.toggleLane(this.collapsedLanes, track);
  }

  /** Gives a lane more rows of events and periods, or takes them back. */
  toggleRows(track: string | null): void {
    this.toggleLane(this.moreRowLanes, track);
  }

  isCollapsed(track: string | null): boolean {
    return this.collapsedLanes.has(track ?? NONE);
  }

  hasMoreRows(track: string | null): boolean {
    return this.moreRowLanes.has(track ?? NONE);
  }

  private toggleLane(set: Set<string>, track: string | null): void {
    const key = track ?? NONE;
    if (!set.delete(key)) set.add(key);
    this.laneVersion++;
    this.invalidate();
  }

  /** Where a shown event is at this zoom: drawn, behind a "+N events" button, in a lane's list of periods, or in a collapsed lane. Null when it is not shown. */
  placementOf(eventId: string): Placement | null {
    if (!this.resolved || !this.w) return null;
    this.pack();
    return this.where.get(eventId) ?? null;
  }

  /** The group behind whose "+N events" button an event is, or null. */
  groupOf(eventId: string): GroupInfo | null {
    const at = this.placementOf(eventId);
    return at?.type === "group" ? at.group : null;
  }

  /**
   * The group of a lane (null: the lane without a track) that stands for these days at this zoom: the one with exactly
   * these days, else the one that shares the most of them, or null. Zoomed in to days, neighbouring groups can both
   * count the day their columns meet on, so "any group that touches these days" could name the wrong one.
   */
  groupAt(track: string | null, start: number, end: number): GroupInfo | null {
    if (!this.resolved || !this.w) return null;
    this.pack();
    let best: Group | undefined;
    let most = 0;
    for (const q of this.lanes.find((l) => l.track === track)?.groups ?? []) {
      if (q.start === start && q.end === end) return groupInfo(q);
      const shared = Math.min(q.end, end) - Math.max(q.start, start) + 1;
      if (shared > most) [best, most] = [q, shared];
    }
    return best ? groupInfo(best) : null;
  }

  /** The periods of a lane that are not drawn, among those that touch the visible window. */
  periodsInView(track: string | null): PeriodsInfo | null {
    if (!this.resolved || !this.w) return null;
    this.pack();
    const lane = this.lanes.find((l) => l.track === track);
    return lane ? periodsInView.call(this, lane) : null;
  }

  // ---- scrolling the lanes --------------------------------------------------

  /** How far down the lanes can scroll. @internal */
  get maxScroll(): number {
    return Math.max(0, Math.ceil(this.contentH - this.h));
  }

  scrollTo(y: number): void {
    y = Math.min(Math.max(0, y), this.maxScroll);
    if (y === this.scrollY) return;
    this.scrollY = y;
    if (this.scroller) this.scroller.scrollTop = y;
    this.invalidate();
  }

  scrollBy(dy: number): void {
    this.scrollTo(this.scrollY + dy);
  }

  /** Makes the scroll container as tall as the lanes, and keeps the scroll position inside them. @internal */
  syncScroll(): void {
    const max = this.maxScroll;
    if (this.spacer && this.spacerH !== max) {
      this.spacerH = max;
      this.spacer.style.height = `${max}px`;
    }
    if (this.scrollY > max) {
      this.scrollY = max;
      if (this.scroller) this.scroller.scrollTop = max;
    }
  }

  /** The row heights in use: taller on a touch screen. @internal */
  get rows(): RowMetrics {
    return this.coarse ? ROWS_COARSE : ROWS;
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

  /** Where the lanes start: under the era strip and the axis, which stay put while the lanes scroll. @internal */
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
  fitText(text: string, max: number, font = FONT): { text: string; w: number } {
    return fitText.call(this, text, max, font);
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
   * Assigns every event a lane and a row, or a group, then sets the lanes' heights for the window in view. The rows
   * depend on the zoom but not on where the view is panned to, so labels never jump while dragging.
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
    // The scroll container's inside: the room left of its scrollbar, which the stylesheet always keeps free.
    const width = this.scroller!.clientWidth;
    const height = this.scroller!.clientHeight;
    if (!width || !height) return;
    const span = this.u1 - this.u0;
    const grew = this.w ? width / this.w : 1;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.w = width;
    this.h = height;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    const opening = this.opening;
    this.opening = null;
    // The first width: the view opens on the timeline's own range as that width allows.
    if (this.resolved && opening) [this.u0, this.u1] = this.clampWindow(...openingWindow(opening[0], opening[1], width));
    // Keep the scale, not the range: a wider window shows more time.
    else if (this.resolved && grew !== 1) {
      this.u1 = this.u0 + span * grew;
      // So does a glide under way (the details open beside the timeline as it moves to what was chosen): without
      // this its next frame would put the old range back into the new width, and change the zoom. Where it started
      // keeps its left edge, as the window does; where it ends keeps its middle, which is what it was bringing in.
      if (this.glide) {
        const { from, to } = this.glide;
        from[1] = from[0] + (from[1] - from[0]) * grew;
        const mid = (to[0] + to[1]) / 2;
        const half = ((to[1] - to[0]) * grew) / 2;
        to[0] = mid - half;
        to[1] = mid + half;
      }
    }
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
  eraRect(e: REra): { x: number; y: number; w: number } | null {
    return eraRect.call(this, e);
  }

  /** @internal */
  drawEras(): void {
    drawEras.call(this);
  }

  /** The axis band under the era strip: its line and ticks sit on its lower edge. @internal */
  drawAxis(ticks: Tick[], taken: { a: number; b: number }[] = []): void {
    drawAxis.call(this, ticks, taken);
  }

  /** Moves the lane headings and the "+N events" buttons to where the lanes are now. @internal */
  syncOverlay(): void {
    syncOverlay.call(this);
  }

  // ---- hit-testing ----------------------------------------------------------

  hitTest(x: number, y: number): Hit {
    return hitTest.call(this, x, y);
  }

  /** Track id of the lane at screen position y (null: the lane without a track), however far the lanes are scrolled. */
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

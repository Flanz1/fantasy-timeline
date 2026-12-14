// Drawing: theme, lanes, events, periods, eras and the axis on the canvas. These functions run as methods of `TimelineView` (see timeline.ts, which delegates to them).

import type { TimelineView } from "./timeline";
import type { Precision } from "../core/calendar";
import { formatDay, formatRange } from "../core/format";
import { isFiltering } from "../core/filter";
import type { REra, REvent } from "../core/model";
import { periodDates } from "./layout";
import { makeTicks, type Tick } from "./ticks";
import { ERA_ROW, AXIS_H, DOT, FONT, FONT_SMALL, bold, contrastOn } from "./metrics";
import type { Placed } from "./types";

/** Corner radius of a period's bar, and the width of the solid cap at its true start. */
const BAR_RADIUS = 6;
const BAR_CAP = 4;
/** Left clear at the end of a bar, between it and a bar that starts where it ends. */
const BAR_SEAM = 2;
/** How far from its end a period that is still going on fades out. */
const FADE = 28;
const FADE_STEPS = 14;
/** Shown before a name that stays in view while its bar runs off the left edge. */
const CONTINUES = "◂";

/** Text colour on a bar: the theme's own pair for the accent, else whichever of dark and light reads better. */
export function textOn(this: TimelineView, color: string): string {
  return color === this.theme.accent ? this.theme.onAccent : contrastOn(color);
}

/** Reads the theme tokens from the page into `this.theme`, then redraws. */
export function refreshTheme(this: TimelineView): void {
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

const RANK: Record<Precision, number> = { year: 0, month: 1, day: 2 };

/** The dates of the selected event, for the pill on the axis: years for a period, the stated date for an event. */
function selectionDates(r: REvent): string {
  if (!r.point) return periodDates(r);
  const a = r.startP.precision;
  const b = r.endP?.precision ?? a;
  const p = RANK[a] >= RANK[b] ? a : b;
  return p === "year" ? periodDates(r) : (r.approx ? "c. " : "") + formatRange(r.startP.cal, r.start, r.end, p);
}

export function draw(this: TimelineView): void {
  if (!this.resolved || !this.w) return;
  this.pack();
  if (this.revealing) this.settleReveal();
  const { ctx, w, h, theme: t } = this;
  const off = this.u0 * this.ppu;
  const top = this.bodyTop;
  const scroll = Math.round(this.scrollY);
  ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  // Paint the background rather than clearing it, so the browser's "Copy image" gives an opaque picture.
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, w, h);
  const ticks = makeTicks(this.resolved.axisCal, (d) => this.dayToX(d), (x) => this.xToDay(x), w);

  // The lanes scroll under the era strip and the axis, which are drawn last, on top.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, w, h - top);
  ctx.clip();

  this.lanes.forEach((lane, i) => {
    const y = lane.y - scroll;
    if (y > h || y + lane.h < top) return;
    if (i % 2 === 1) {
      ctx.fillStyle = t.lane;
      ctx.fillRect(0, y, w, lane.h);
    }
    ctx.fillStyle = t.line;
    ctx.fillRect(0, Math.round(y + lane.h) - 1, w, 1);
  });

  // Grid lines under everything else.
  ctx.fillStyle = t.line;
  for (const tick of ticks) if (tick.major && tick.label) ctx.fillRect(Math.round(tick.x), top, 1, h - top);

  // What is selected: a line through every lane at an event's date, a band over a period's years.
  const selected = this.selection?.type === "event" ? this.resolved.events.find((e) => e.ev.id === this.selection!.id) : undefined;
  if (selected) {
    ctx.fillStyle = t.accent;
    if (selected.point) {
      const x = this.dayToX((selected.start + selected.end + 1) / 2);
      if (x >= -2 && x <= w + 2) ctx.fillRect(Math.round(x) - 1, top, 2, h - top);
    } else {
      const xa = Math.max(this.dayToX(selected.start), -4);
      const xb = Math.min(this.dayToX(selected.end + 1), w + 4);
      if (xb > 0 && xa < w) {
        ctx.fillRect(Math.round(xa), top, 2, h - top);
        ctx.globalAlpha = 0.1;
        ctx.fillRect(xa, top, Math.max(xb - xa, 2), h - top);
        ctx.globalAlpha = 1;
      }
    }
  }

  // Now.
  if (this.resolved.hasNow) {
    const x = this.dayToX(this.resolved.now + 1);
    if (x >= 0 && x <= w) {
      ctx.fillStyle = t.accent;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(Math.round(x), top, 1.5, h - top);
      ctx.globalAlpha = 1;
    }
  }

  this.drawEvents(off);
  if (!this.shown.length && isFiltering(this.filter)) {
    ctx.font = FONT;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = t.muted;
    ctx.fillText("No events match the filter.", w / 2, (top + h) / 2);
    ctx.textAlign = "start";
  }
  ctx.restore();

  if (this.stripH) this.drawEras();
  const pill = selected ? selectionPill.call(this, selected) : null;
  this.drawAxis(ticks, pill ? [{ a: pill.x - 4, b: pill.x + pill.w + 4 }] : []);
  if (pill) {
    ctx.fillStyle = t.accent;
    ctx.beginPath();
    ctx.roundRect(pill.x, pill.y, pill.w, 22, 11);
    ctx.fill();
    ctx.font = bold(FONT_SMALL);
    ctx.fillStyle = t.onAccent;
    ctx.textBaseline = "middle";
    ctx.textAlign = "start";
    ctx.fillText(pill.text, pill.x + 8, pill.y + 11.5);
  }
  this.syncOverlay();
  if (this.easing) this.invalidate();
}

/** Where the pill with the dates of what is selected goes on the axis; null when none of it is in view. */
function selectionPill(this: TimelineView, r: REvent): { x: number; y: number; w: number; text: string } | null {
  const xa = r.point ? this.dayToX((r.start + r.end + 1) / 2) : this.dayToX(r.start);
  const xb = r.point ? xa : this.dayToX(r.end + 1);
  if (xb < 0 || xa > this.w) return null;
  const text = selectionDates(r);
  const w = this.measure(text, bold(FONT_SMALL)) + 16;
  // Over the middle of what is in view of it, and never off the edge.
  const mid = (Math.max(xa, 0) + Math.min(xb, this.w)) / 2;
  return { x: Math.min(Math.max(mid - w / 2, 4), Math.max(4, this.w - w - 4)), y: this.bodyTop - 31, w, text };
}

/** The outline of a period's bar. A bar that is still going on is open at its right end. */
function barPath(ctx: CanvasRenderingContext2D, x: number, y: number, bw: number, bh: number, left: number, right: number, open: boolean): void {
  ctx.beginPath();
  if (!open) {
    ctx.roundRect(x, y, bw, bh, [left, right, right, left]);
    return;
  }
  ctx.moveTo(x + bw, y);
  ctx.lineTo(x + left, y);
  ctx.arcTo(x, y, x, y + left, left);
  ctx.lineTo(x, y + bh - left);
  ctx.arcTo(x, y + bh, x + left, y + bh, left);
  ctx.lineTo(x + bw, y + bh);
}

export function drawEvents(this: TimelineView, off: number): void {
  const { ctx, w, h } = this;
  const m = this.rows;
  const selId = this.selId("event");
  const top = this.bodyTop;
  ctx.textBaseline = "middle";
  ctx.textAlign = "start";
  for (const p of this.placed) {
    const xa = p.xa - off;
    const xb = p.xb - off;
    const xr = p.xr - off;
    if (xr < -4 || xa > w + 4) continue;
    const cy = this.rowY(p);
    if (cy < top - m.event || cy > h + m.event) continue;
    if (p.period) drawPeriod.call(this, p, xa, xb, cy, p.r.ev.id === selId);
    else drawPoint.call(this, p, xa, xb, cy, p.r.ev.id === selId);
  }
}

function drawPoint(this: TimelineView, p: Placed, xa: number, xb: number, cy: number, selected: boolean): void {
  const { ctx, theme: t } = this;
  const m = this.rows;
  const xm = (xa + xb) / 2;
  const tx = xb + 6;
  if (selected) {
    // A tonal pill behind the dot and the title, with a ring: what is selected never shows by colour alone.
    ctx.beginPath();
    ctx.roundRect(xa - 5, cy - m.event / 2 + 2, tx + p.labelW + 7 - (xa - 5), m.event - 4, 6);
    ctx.fillStyle = t.bg;
    ctx.fill();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = t.accent;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.strokeStyle = t.accent;
    ctx.stroke();
  }
  // A whisker for how long the stated period is, once it is wide enough to matter, on the selected event only: on
  // every event it is clutter. It stops for the title, which is there to be read, and goes on after it when the
  // period is longer than that.
  const pa = this.dayToX(p.r.start);
  const pb = this.dayToX(p.r.end + 1);
  if (selected && pb - pa > 16) {
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = p.color;
    ctx.fillRect(pa, cy - 1, xa - 2 - pa, 2);
    const after = tx + p.labelW + 5;
    if (pb > after) ctx.fillRect(after, cy - 1, pb - after, 2);
    ctx.globalAlpha = 1;
  }
  ctx.beginPath();
  if (p.hollow) {
    ctx.arc(xm, cy, DOT / 2 - 1, 0, Math.PI * 2);
    ctx.fillStyle = t.bg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = t.muted;
    ctx.stroke();
  } else {
    ctx.arc(xm, cy, DOT / 2, 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
  }
  ctx.font = p.font;
  ctx.fillStyle = !selected && (p.r.ev.importance ?? 3) <= 1 ? t.muted : t.on;
  ctx.fillText(p.label, tx, cy + 0.5);
}

function drawPeriod(this: TimelineView, p: Placed, xa: number, xb: number, cy: number, selected: boolean): void {
  const { ctx, w, theme: t } = this;
  const bh = this.rows.bar;
  const y = cy - bh / 2;
  const going = !!p.r.ev.ongoing;
  // The bar as far as the view goes; an end that is off screen is cut square. A bar that closes stops just short of
  // its end, so two periods that follow each other in a row read as two.
  const x = Math.max(xa, -8);
  const bw = Math.min(going ? xb : Math.max(xb - BAR_SEAM, xa + 4), w + 8) - x;
  const left = xa < -8 ? 0 : BAR_RADIUS;
  const right = going || xb > w + 8 ? 0 : BAR_RADIUS;
  const path = () => barPath(ctx, x, y, bw, bh, Math.min(left, bw / 2), Math.min(right, bw / 2), going);
  const soft = p.r.approx ? 0.7 : 1;

  // Only its text is in view when the bar itself is off the left edge.
  if (bw > 0) {
    // The data colour, mixed lightly into the background so the name on it reads in the theme's own text colour.
    path();
    ctx.fillStyle = t.bg;
    ctx.fill();
    ctx.globalAlpha = 0.2 * soft;
    ctx.fillStyle = p.color;
    ctx.fill();
    ctx.globalAlpha = 0.5 * soft;
    ctx.lineWidth = 1;
    ctx.strokeStyle = p.color;
    ctx.stroke();
    ctx.globalAlpha = soft;
    // A solid cap where the period truly starts; none where the bar only starts at the edge of the view.
    if (xa >= -8) {
      ctx.save();
      path();
      ctx.clip();
      ctx.fillStyle = p.color;
      ctx.fillRect(xa, y, Math.min(BAR_CAP, bw), bh);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (going) {
      // Still going on: the right end fades out instead of closing. The lane's own colour is laid over it in strips
      // of rising strength; a gradient would need that colour made clear, and a theme colour can be in any notation.
      ctx.fillStyle = p.lane % 2 === 1 ? t.lane : t.bg;
      const from = Math.max(xb - FADE, x);
      const strip = (xb - from) / FADE_STEPS;
      // Whole pixels, so no strip shows an edge.
      const edge = (i: number) => Math.round(from + i * strip);
      for (let i = 0; i < FADE_STEPS; i++) {
        ctx.globalAlpha = (i + 1) / FADE_STEPS;
        ctx.fillRect(edge(i), y - 1, (i === FADE_STEPS - 1 ? Math.ceil(xb) + 1 : edge(i + 1)) - edge(i), bh + 2);
      }
      ctx.globalAlpha = 1;
    }
    if (selected) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = t.accent;
      ctx.beginPath();
      ctx.roundRect(x - 2, y - 2, bw + 4, bh + 4, BAR_RADIUS + 2);
      ctx.stroke();
      if (this.delegate) {
        ctx.fillStyle = t.bg;
        ctx.strokeStyle = t.on;
        for (const hx of [xa, xb]) {
          ctx.beginPath();
          ctx.roundRect(hx - 3.5, cy - 7, 7, 14, 2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
  }

  ctx.font = p.font;
  if (p.labelMode === "right") {
    ctx.fillStyle = t.on;
    ctx.fillText(p.label, xb + 6, cy + 0.5);
    if (p.dates) {
      ctx.font = FONT_SMALL;
      ctx.fillStyle = t.muted;
      ctx.fillText(p.dates, xb + 6 + p.labelW + 8, cy + 0.5);
    }
    return;
  }
  // Inside the bar. The name stays in view while the bar runs off the left edge, with a mark that it began earlier.
  const stuck = xa + 10 < 8;
  const mark = stuck ? this.measure(CONTINUES, FONT_SMALL) + 4 : 0;
  const lx = Math.min(stuck ? 8 + mark : xa + 10, xb - p.labelW - 8);
  if (stuck) {
    ctx.font = FONT_SMALL;
    ctx.fillStyle = t.muted;
    ctx.fillText(CONTINUES, lx - mark, cy + 0.5);
    ctx.font = p.font;
  }
  ctx.fillStyle = t.on;
  ctx.fillText(p.label, lx, cy + 0.5);
  if (p.dates && lx + p.labelW + 8 + p.datesW <= xb - 6) {
    ctx.font = FONT_SMALL;
    ctx.fillStyle = t.muted;
    ctx.fillText(p.dates, lx + p.labelW + 8, cy + 0.5);
  }
}

export function eraRect(this: TimelineView, e: REra): { x: number; y: number; w: number } | null {
  const row = this.visibleBands().indexOf(e.band);
  if (row < 0) return null;
  const xa = this.dayToX(e.start);
  const xb = this.dayToX(e.end + 1);
  return { x: xa, y: 3 + row * ERA_ROW, w: Math.max(xb - xa, 2) };
}

export function drawEras(this: TimelineView): void {
  const { ctx, w, theme: t } = this;
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, w, this.stripH);
  ctx.font = bold(FONT);
  ctx.textBaseline = "middle";
  const selId = this.selId("era");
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
      const fitted = this.fitText(e.era.name, visW - 14, bold(FONT));
      ctx.fillStyle = this.textOn(color);
      ctx.fillText(fitted.text, Math.max(r.x, 0) + (visW - fitted.w) / 2, r.y + (ERA_ROW - 4) / 2 + 0.5);
    }
  }
  ctx.fillStyle = t.line;
  ctx.fillRect(0, this.stripH - 1, w, 1);
}

/** The axis band under the era strip: its line and ticks sit on its lower edge. A year label is left out where it would run into one of the stretches in `taken`. */
export function drawAxis(this: TimelineView, ticks: Tick[], taken: { a: number; b: number }[] = []): void {
  const { ctx, w, theme: t } = this;
  const y0 = this.stripH;
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, y0, w, AXIS_H);
  const edge = y0 + AXIS_H;
  /** The baseline of a row of labels `off` px above the line. */
  const textY = (off: number) => edge - off + 9;
  ctx.fillStyle = t.on;
  ctx.fillRect(0, edge - 2, w, 2);
  const hasDays = ticks.some((k) => k.day && k.label);
  const yearY = textY(hasDays ? 34 : 24);
  ctx.textBaseline = "alphabetic";

  // Now: a marker on the line and, where there is room left of it, the word.
  if (this.resolved.hasNow) {
    const x = this.dayToX(this.resolved.now + 1);
    if (x >= 0 && x <= w) {
      ctx.fillStyle = t.accent;
      ctx.beginPath();
      ctx.moveTo(x, edge - 2);
      ctx.lineTo(x - 5, edge - 10);
      ctx.lineTo(x + 5, edge - 10);
      ctx.fill();
      const tw = this.measure("Now", bold(FONT_SMALL));
      if (x - tw - 8 >= 4 && !taken.some((k) => x + 6 > k.a && x - tw - 14 < k.b)) {
        taken = [...taken, { a: x - tw - 14, b: x + 6 }];
        ctx.font = bold(FONT_SMALL);
        ctx.textAlign = "end";
        ctx.fillText("Now", x - 8, yearY);
      }
    }
  }

  ctx.textAlign = "center";
  for (const k of ticks) {
    if (k.x < -40 || k.x > w + 40) continue;
    ctx.fillStyle = k.major ? t.on : t.muted;
    const len = k.major ? (k.label ? 9 : 6) : k.day ? 4 : 7;
    ctx.fillRect(Math.round(k.x), edge - len, 1, len);
    if (!k.label) continue;
    if (k.day) {
      ctx.font = FONT_SMALL;
      ctx.fillStyle = t.muted;
      ctx.fillText(k.label, k.x, textY(17));
    } else {
      const font = k.major ? bold(FONT) : FONT_SMALL;
      const half = this.measure(k.label, font) / 2;
      // A label gives way to the word "Now" and to the dates of what is selected rather than run into them.
      if (taken.some((f) => k.x + half > f.a && k.x - half < f.b)) continue;
      ctx.font = font;
      ctx.fillStyle = k.major ? t.on : t.muted;
      ctx.fillText(k.label, k.x, yearY);
    }
  }
  // Zoomed inside a single year or month: say which one at the left edge.
  if (ticks.some((k) => !k.major)) {
    ctx.textAlign = "start";
    const cal = this.resolved.axisCal;
    const text = formatDay(cal, Math.floor(this.xToDay(0)), hasDays ? "month" : "year");
    ctx.font = bold(FONT);
    const tw = ctx.measureText(text).width;
    const firstMajor = Math.min(...ticks.filter((k) => k.major && k.label && k.x > 0).map((k) => k.x), Infinity);
    if (firstMajor > tw + 60) {
      ctx.fillStyle = t.bg;
      ctx.fillRect(0, yearY - 13, tw + 22, 18);
      ctx.fillStyle = t.on;
      ctx.fillText(text, 8, yearY);
    }
  }
  ctx.textAlign = "start";
}

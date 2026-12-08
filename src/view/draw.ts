// Drawing: theme, events, lane labels, eras and the axis on the canvas. These functions run as methods of `TimelineView` (see timeline.ts, which delegates to them).

import type { TimelineView } from "./timeline";
import { formatDay } from "../core/calendar";
import { isFiltering } from "../core/filter";
import type { REra } from "../core/model";
import { makeTicks } from "./ticks";
import { ERA_ROW, AXIS_H, BAR_H, FOOT, FONT, FONT_SMALL, LANE_FONT, contrastOn } from "./metrics";

/** Text colour on a bar: the theme's own pair for the accent, else whichever of dark and light reads better. */
export function textOn(this: TimelineView, color: string): string {
  return color === this.theme.accent ? this.theme.onAccent : contrastOn(color);
}

export function readTheme(this: TimelineView): void {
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

export function draw(this: TimelineView): void {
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

export function drawEvents(this: TimelineView, off: number): void {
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

export function drawLaneLabels(this: TimelineView): void {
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
export function drawAxis(this: TimelineView, ticks: ReturnType<typeof makeTicks>, y0: number, top: boolean): void {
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

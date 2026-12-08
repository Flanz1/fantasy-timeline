// Hit-testing: what is under a screen position. These functions run as methods of `TimelineView` (see timeline.ts, which delegates to them).

import type { TimelineView } from "./timeline";
import type { Hit } from "./types";
import { ERA_ROW, AXIS_H, ROW_H, LANE_FONT } from "./metrics";

export function hitTest(this: TimelineView, x: number, y: number): Hit {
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
export function trackAt(this: TimelineView, y: number): string | null {
  for (const lane of this.lanes) if (y < lane.y + lane.h) return lane.track;
  return this.lanes[this.lanes.length - 1]?.track ?? null;
}

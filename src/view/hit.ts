// Hit-testing: what is under a screen position. These functions run as methods of `TimelineView` (see timeline.ts, which delegates to them).

import type { TimelineView } from "./timeline";
import type { Hit } from "./types";
import { ERA_ROW } from "./metrics";

export function hitTest(this: TimelineView, x: number, y: number): Hit {
  // The era strip and the axis are pinned over the lanes: what is under them is never hit through them.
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
  const off = this.u0 * this.ppu;
  const m = this.rows;
  for (let i = 0; i < this.placed.length; i++) {
    const p = this.placed[i];
    // `rowY` is where the row is on screen now, however far the lanes are scrolled.
    const cy = this.rowY(p);
    if (Math.abs(y - cy) > (p.period ? m.period : m.event) / 2 - 1) continue;
    const xa = p.xa - off;
    const xb = p.xb - off;
    if (x < xa - 5 || x > p.xr - off + 3) continue;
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

/** Track id of the lane at screen position y (null: the lane without a track). Under the last lane, it is the last lane. */
export function trackAt(this: TimelineView, y: number): string | null {
  const at = y + Math.round(this.scrollY);
  for (const lane of this.lanes) if (at < lane.y + lane.h) return lane.track;
  return this.lanes[this.lanes.length - 1]?.track ?? null;
}

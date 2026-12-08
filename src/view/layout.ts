// Layout: text measuring, event colours, and packing events into lanes and rows. These functions run as methods of `TimelineView` (see timeline.ts, which delegates to them).

import type { TimelineView } from "./timeline";
import { NONE } from "../core/filter";
import type { REvent } from "../core/model";
import type { Lane, Placed } from "./types";
import { AXIS_H, ROW_H, LANE_TOP, LANE_PAD, FOOT, FONT, MAX_LABEL } from "./metrics";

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

export function fitText(this: TimelineView, text: string, max: number): { text: string; w: number } {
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

export function colorOf(this: TimelineView, r: REvent): string {
  const doc = this.resolved.doc;
  return (
    r.ev.color ??
    doc.categories?.find((c) => c.id === r.ev.category)?.color ??
    doc.tracks?.find((t) => t.id === r.ev.track)?.color ??
    this.theme.accent
  );
}

export function pack(this: TimelineView): void {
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

export function rowY(this: TimelineView, p: Placed): number {
  const lane = this.lanes[p.lane];
  return lane.y + (lane.name ? LANE_TOP : LANE_PAD) + p.row * ROW_H + ROW_H / 2;
}

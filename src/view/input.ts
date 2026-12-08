// Input: pointer, wheel and keyboard handling, and hover. These functions run as methods of `TimelineView` (see timeline.ts, which delegates to them).

import type { TimelineView } from "./timeline";
import { NONE } from "../core/filter";
import type { Hit, Gesture } from "./types";

export function bindInput(this: TimelineView): void {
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
    if (pointers.size >= 2) {
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
      gesture?.cancel();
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
      if (gesture) {
        if (e.type === "pointercancel") gesture.cancel();
        else gesture.up(p.x, p.y, down.moved);
      }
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
export function step(this: TimelineView, dir: 1 | -1): void {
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

export function hover(this: TimelineView, x: number, y: number): void {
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

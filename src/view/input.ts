// Input: pointer, wheel, scroll and keyboard handling, and hover. These functions run as methods of `TimelineView` (see timeline.ts, which delegates to them).

import type { TimelineView } from "./timeline";
import type { Hit, Gesture } from "./types";

/** How near the top or bottom of the lanes a dragged event makes them scroll, and how far per frame, in px. */
const AUTO_EDGE = 28;
const AUTO_STEP = 8;

export function bindInput(this: TimelineView): void {
  const c = this.canvas;
  const pointers = new Map<number, { x: number; y: number }>();
  let gesture: Gesture | null = null;
  let down: { x: number; y: number; hit: Hit; moved: boolean } | null = null;
  let pinch = 0;
  // While an event is dragged near the top or bottom of the lanes, they scroll under it, so it can be taken to a
  // track that is out of sight. The gesture is told again each time, because the lane under the pointer changed.
  let autoFrame = 0;
  let autoAt: { x: number; y: number } | null = null;
  const autoScroll = () => {
    autoFrame = 0;
    const p = autoAt;
    if (!p || !gesture || !down?.moved) return;
    const dir = p.y < this.bodyTop + AUTO_EDGE ? -1 : p.y > this.h - AUTO_EDGE ? 1 : 0;
    const before = this.scrollY;
    if (dir) this.scrollBy(dir * AUTO_STEP);
    if (this.scrollY === before) return;
    gesture.move(p.x, p.y);
    autoFrame = requestAnimationFrame(autoScroll);
  };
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
    this.revealing = null;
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
    if (gesture) {
      gesture.move(p.x, p.y);
      autoAt = down.hit.type === "event" && !down.hit.edge ? p : null;
      if (autoAt && !autoFrame) autoFrame = requestAnimationFrame(autoScroll);
    } else {
      this.panBy(last.x - p.x);
      // A finger scrolls the lanes itself (touch-action: pan-y), except in edit mode, where the view has to.
      if (e.pointerType !== "touch" || this.delegate) this.scrollBy(last.y - p.y);
    }
  });

  const end = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    const p = pos(e);
    if (down && pointers.size === 0) {
      if (gesture) {
        if (e.type === "pointercancel") gesture.cancel();
        else gesture.up(p.x, p.y, down.moved);
      }
      // A press the browser took away (a scroll, a system gesture) is not a tap.
      else if (!down.moved && e.type !== "pointercancel") {
        const hit = down.hit;
        this.select(hit.type === "event" || hit.type === "era" ? { type: hit.type, id: hit.id! } : null);
      }
    }
    if (pointers.size === 0) {
      gesture = null;
      down = null;
      autoAt = null;
      pinch = 0;
      // A finger has no hover: nothing would take the tooltip away again.
      if (e.pointerType === "touch") this.tip.hidden = true;
      else this.hover(p.x, p.y);
    }
  };
  c.addEventListener("pointerup", end);
  c.addEventListener("pointercancel", end);
  c.addEventListener("pointerleave", () => {
    this.tip.hidden = true;
  });

  // The wheel scrolls the lanes, as it scrolls any page; the browser does that itself. Sideways (or with Shift) it
  // moves through time, and with Ctrl or Cmd (which is also what a pinch on a touchpad sends) it zooms.
  const scroller: HTMLElement = this.scroller ?? c;
  scroller.addEventListener(
    "wheel",
    (e) => {
      const unit = e.deltaMode === 1 ? 32 : 1;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        this.zoomBy(Math.exp((e.deltaY * unit) / 120), pos(e).x);
      } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        e.preventDefault();
        this.panBy((e.deltaX || e.deltaY) * unit);
      } else this.revealing = null;
    },
    { passive: false },
  );
  scroller.addEventListener("scroll", () => {
    const y = scroller.scrollTop;
    // The browser rounds a position the view set to whole pixels: that is not a scroll, and the view keeps its own number.
    if (Math.abs(y - this.scrollY) < 1) return;
    this.scrollY = y;
    this.invalidate();
  });

  c.addEventListener("dblclick", (e) => {
    const p = pos(e);
    const hit = this.hitTest(p.x, p.y);
    if (this.delegate?.dblclick(hit, p.x, p.y)) return;
    if (hit.type === "event" || hit.type === "era") this.reveal({ type: hit.type, id: hit.id! });
    else this.zoomBy(0.5, p.x);
  });

  c.addEventListener("keydown", (e) => {
    if (this.delegate?.key(e)) {
      e.preventDefault();
      return;
    }
    // Ctrl, Cmd and Alt belong to the browser (page zoom, Back), except that AltGr (Ctrl+Alt on Windows) and Option type [ and ].
    const typed = e.altKey && !e.metaKey && (e.key === "[" || e.key === "]");
    if ((e.ctrlKey || e.metaKey || e.altKey) && !typed) return;
    const step = e.shiftKey ? this.w * 0.5 : 80;
    const rise = e.shiftKey ? (this.h - this.bodyTop) * 0.5 : 80;
    if (e.key === "ArrowLeft") this.panBy(-step);
    else if (e.key === "ArrowRight") this.panBy(step);
    else if (e.key === "ArrowUp") this.scrollBy(-rise);
    else if (e.key === "ArrowDown") this.scrollBy(rise);
    else if (e.key === "+" || e.key === "=") this.zoomBy(0.7);
    else if (e.key === "-" || e.key === "_") this.zoomBy(1 / 0.7);
    else if (e.key === "Home") this.fit();
    else if (e.key === "Escape") this.select(null);
    else if (e.key === "[" || e.key === "]") this.step(e.key === "]" ? 1 : -1);
    else return;
    if (e.key.startsWith("Arrow")) this.revealing = null;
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
  else if (this.delegate && (hit.type === "lane" || hit.type === "strip")) cursor = "crosshair";
  this.canvas.style.cursor = cursor;

  let name: string | undefined;
  if (hit.type === "event") name = this.resolved.events.find((e) => e.ev.id === hit.id)?.ev.name;
  else if (hit.type === "era") name = this.resolved.eras.find((e) => e.era.id === hit.id)?.era.name;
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

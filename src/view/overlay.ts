// The lane headings and the "+N events" buttons: real elements laid over the canvas, so they can be tabbed to, named
// and pressed. They sit in a layer that sticks to the top of the scroll container and are moved by transform only, in
// the same frame the canvas is drawn, so the two never drift apart. Nothing here measures the page while drawing, and
// an element is only written to when what it shows changed. These functions run as methods of `TimelineView`.

import type { TimelineView } from "./timeline";
import { NONE } from "../core/filter";
import { formatSpanCompact } from "../core/format";
import type { REvent } from "../core/model";
import { h } from "../shared/dom";
import type { Group, GroupInfo, Lane, PeriodsInfo } from "./types";

/** Height of a "+N events" button; src/css/app.css sets the same on `.ft-group`. */
const GROUP_H = 26;
const SVG = "http://www.w3.org/2000/svg";
const CHEVRON_DOWN = "M4 6l4 4 4-4";
const CHEVRON_RIGHT = "M6 4l4 4-4 4";

interface LaneEls {
  root: HTMLDivElement;
  head: HTMLDivElement;
  toggle: HTMLButtonElement;
  chevron: SVGPathElement;
  name: HTMLElement;
  count: HTMLSpanElement;
  chip: HTMLButtonElement;
  rows: HTMLButtonElement;
  groups: Map<string, HTMLButtonElement>;
  /** What was last written, so a frame that changes nothing writes nothing. */
  at: string;
  shows: string;
}

interface Overlay {
  lanes: Map<string, LaneEls>;
  order: string;
  box: string;
  /** Buttons of groups that went out of view, kept for the next ones that come in. */
  spare: HTMLButtonElement[];
}

const OVERLAYS = new WeakMap<HTMLElement, Overlay>();

const plural = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;
const touches = (r: REvent, start: number, end: number): boolean => r.start < end && r.end + 1 > start;

/** The periods of a lane that are not drawn, among those that touch the visible window: most important first, then in order of time. */
export function periodsInView(this: TimelineView, lane: Lane): PeriodsInfo {
  const { start, end } = this.visibleDays();
  const periods = lane.periods
    .filter((r) => touches(r, start, end))
    .sort((a, b) => (b.ev.importance ?? 3) - (a.ev.importance ?? 3) || a.start - b.start || (a.ev.id < b.ev.id ? -1 : 1));
  return { track: lane.track, trackName: lane.name, start, end, periods };
}

export const groupInfo = (g: Group): GroupInfo => ({ track: g.track, trackName: g.trackName, start: g.start, end: g.end, hidden: [...g.hidden], labelled: [...g.labelled] });

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function makeLane(this: TimelineView, key: string): LaneEls {
  const lane = () => this.lanes.find((l) => (l.track ?? NONE) === key);
  const track = key === NONE ? null : key;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const chevron = document.createElementNS(SVG, "path");
  svg.append(chevron);
  const toggle = h("button", { class: "text icon ft-toggle", type: "button", onclick: () => this.toggleCollapsed(track) }, svg);
  const count = h("span", { class: "ft-count" });
  const chip = h("button", {
    class: "ft-chip",
    type: "button",
    "aria-haspopup": "dialog",
    onclick: () => {
      const l = lane();
      if (l) this.onPeriods(periodsInView.call(this, l), chip);
    },
  });
  const rows = h("button", { class: "text ft-rows", type: "button", onclick: () => this.toggleRows(track) }, "More rows");
  const name = h("span", { class: "ft-name" });
  const head = h("div", { class: "ft-head" }, toggle, name, count, chip, rows);
  const root = h("div", { class: "ft-lane", role: "group" }, head);
  return { root, head, toggle, chevron, name, count, chip, rows, groups: new Map(), at: "", shows: "" };
}

/** The name of a lane: a button that shows the track alone when there is another track to set it apart from. */
function setName(this: TimelineView, els: LaneEls, lane: Lane, many: boolean): void {
  const tag = many ? "BUTTON" : "SPAN";
  if (els.name.tagName !== tag) {
    const next = many
      ? h("button", { class: "ft-name", type: "button", onclick: () => this.focusTrack(lane.track) })
      : h("span", { class: "ft-name" });
    els.name.replaceWith(next);
    els.name = next;
  }
  setText(els.name, lane.name);
  els.name.hidden = !lane.name;
  if (!many) return;
  const key = lane.track ?? NONE;
  const alone = !this.filter.tracks.has(key) && this.trackKeys.every((k) => k === key || this.filter.tracks.has(k));
  els.name.title = alone ? "Show all tracks" : `Show only ${lane.name}`;
}

export function syncOverlay(this: TimelineView): void {
  const box = this.overlay;
  if (!box) return;
  let o = OVERLAYS.get(box);
  if (!o) {
    o = { lanes: new Map(), order: "", box: "", spare: [] };
    OVERLAYS.set(box, o);
    // A control reached with Tab may be scrolled out of sight, or under the pinned axis: bring it in.
    box.addEventListener("focusin", (e) => {
      const el = e.target as HTMLElement;
      if (!el.matches(":focus-visible")) return;
      const r = el.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      if (r.top < b.top) this.scrollBy(r.top - b.top - 4);
      else if (r.bottom > b.bottom) this.scrollBy(r.bottom - b.bottom + 4);
    });
  }
  const overlay = o;
  const top = this.bodyTop;
  const boxKey = `${top}|${this.h}`;
  if (boxKey !== overlay.box) {
    overlay.box = boxKey;
    box.style.top = `${top}px`;
    box.style.height = `${Math.max(0, this.h - top)}px`;
  }

  const scroll = Math.round(this.scrollY);
  const off = this.u0 * this.ppu;
  const { start, end } = this.visibleDays();
  const many = this.trackKeys.length > 1;
  const cal = this.resolved.axisCal;
  const groupTop = (this.rows.overflow - GROUP_H) / 2;

  for (const lane of this.lanes) {
    const key = lane.track ?? NONE;
    let els = overlay.lanes.get(key);
    if (!els) {
      els = makeLane.call(this, key);
      overlay.lanes.set(key, els);
    }
    const at = `translate3d(0,${Math.round(lane.y - scroll - top)}px,0)`;
    if (at !== els.at) {
      els.at = at;
      els.root.style.transform = at;
    }

    // The heading: what it says only changes with the lane's state and with what is in view.
    const inView = lane.collapsed ? lane.events.reduce((n, r) => n + Number(touches(r, start, end)), 0) : -1;
    const undrawn = lane.collapsed ? 0 : lane.periods.reduce((n, r) => n + Number(touches(r, start, end)), 0);
    // "More rows" is offered where it would show something: a "+N events" button in view, or a period in view that
    // found no row. A period wider than the view gets no row however many there are. Once on, it stays to turn off.
    const wants = lane.groups.some((g) => g.x - off + g.w > 0 && g.x - off < this.w) || lane.rowless.some((r) => touches(r, start, end));
    const moreRows = !lane.collapsed && (wants || lane.moreRows);
    const filter = many ? [...this.filter.tracks].join(",") : "";
    const shows = [lane.name, lane.collapsed, many, filter, inView, undrawn, moreRows, lane.moreRows, lane.head].join("|");
    if (shows !== els.shows) {
      els.shows = shows;
      const called = lane.name || "this timeline";
      if (lane.name) els.root.setAttribute("aria-label", lane.name);
      else els.root.removeAttribute("aria-label");
      els.head.style.height = `${lane.head}px`;
      els.toggle.hidden = !lane.name;
      els.toggle.setAttribute("aria-expanded", String(!lane.collapsed));
      els.toggle.setAttribute("aria-label", `${lane.collapsed ? "Expand" : "Collapse"} ${called}`);
      els.toggle.title = `${lane.collapsed ? "Expand" : "Collapse"} ${called}`;
      els.chevron.setAttribute("d", lane.collapsed ? CHEVRON_RIGHT : CHEVRON_DOWN);
      setName.call(this, els, lane, many);
      els.count.hidden = inView < 0;
      setText(els.count, inView < 0 ? "" : `${plural(inView, "event")} in view`);
      els.chip.hidden = undrawn === 0;
      setText(els.chip, `+${plural(undrawn, "period")}…`);
      els.rows.hidden = !moreRows;
      els.rows.setAttribute("aria-pressed", String(lane.moreRows));
    }

    // The "+N events" buttons in view. One keeps its element for as long as it is in view, so focus stays on it.
    const seen = new Set<string>();
    if (!lane.collapsed) {
      const y = Math.round(lane.head + lane.periodH + lane.eventH + groupTop);
      for (const g of lane.groups) {
        const x = Math.round(g.x - off);
        if (x + g.w <= 0 || x >= this.w) continue;
        seen.add(g.key);
        let b = els.groups.get(g.key);
        if (!b) {
          b = overlay.spare.pop() ?? h("button", { class: "ft-group", type: "button", "aria-haspopup": "dialog" });
          b.dataset.key = "";
          els.groups.set(g.key, b);
          els.root.append(b);
        }
        const shown = `${g.key}|${g.text}|${g.start}|${g.end}|${lane.name}|${cal.id}`;
        if (b.dataset.key !== shown) {
          b.dataset.key = shown;
          b.textContent = g.text;
          b.style.width = `${g.w}px`;
          const n = g.hidden.length;
          const where = lane.name ? ` in ${lane.name}` : "";
          b.setAttribute("aria-label", `${n} more ${n === 1 ? "event" : "events"}${where}, ${formatSpanCompact(cal, g.start, g.end)}`);
          const gKey = g.key;
          b.onclick = () => {
            const now = this.lanes.find((l) => (l.track ?? NONE) === key)?.groups.find((q) => q.key === gKey);
            if (now) this.onGroup(groupInfo(now), b!);
          };
        }
        const where = `translate3d(${x}px,${y}px,0)`;
        if (b.style.transform !== where) b.style.transform = where;
      }
    }
    for (const [gKey, b] of els.groups) {
      if (seen.has(gKey)) continue;
      els.groups.delete(gKey);
      b.remove();
      overlay.spare.push(b);
    }
  }

  // Lanes come and go with the document and the filter; keep the elements in the order of the lanes, for Tab.
  const order = this.lanes.map((l) => l.track ?? NONE).join("\n");
  if (order !== overlay.order) {
    overlay.order = order;
    const keep = new Set(this.lanes.map((l) => l.track ?? NONE));
    for (const [key, els] of overlay.lanes) {
      if (keep.has(key)) continue;
      els.root.remove();
      overlay.lanes.delete(key);
    }
    // Only what is out of place moves: moving an element takes the focus from a button inside it.
    this.lanes.forEach((lane, i) => {
      const root = overlay.lanes.get(lane.track ?? NONE)!.root;
      if (box.children[i] !== root) box.insertBefore(root, box.children[i] ?? null);
    });
  }
}

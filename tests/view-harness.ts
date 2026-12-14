// A TimelineView with no page around it, for testing the view's maths. The constructor (canvas, ResizeObserver, theme
// probe, pointer listeners) is skipped; text is measured at CHAR_W per character, and frames never run, so nothing is
// drawn. Windows change at once and lanes take their height at once, as they do for someone who asked for reduced
// motion. There is no scroll container either: `scrollY` is a plain number.

import { afterEach, expect, vi } from "vitest";
import { NO_FILTER } from "../src/core/filter";
import type { TimelineDoc } from "../src/core/types";
import { GROUP_GAP } from "../src/view/metrics";
import type { ScaleKind } from "../src/view/scale";
import { TimelineView } from "../src/view/timeline";
import inara from "../content/timelines/inara.timeline.json";

export const CHAR_W = 6;

// Every file that builds a fake view gets its stubs taken down after each test.
afterEach(() => vi.unstubAllGlobals());

export const THEME = { bg: "#101010", on: "#f0f0f0", muted: "#909090", line: "#404040", accent: "#6750a4", onAccent: "#ffffff", lane: "#181818" };

/** Inara's calendars and settings with only the given events and eras, and no saved view range unless one is given. */
export function docWith(parts: Partial<TimelineDoc>): TimelineDoc {
  const doc = { ...(inara as unknown as TimelineDoc), events: [], eras: [], ...parts };
  if (!("view" in parts)) doc.view = { ...doc.view, range: undefined };
  return doc;
}

export type FakeView = TimelineView;

/** The right edge of the window in u coordinates (private to the view). */
export const u1 = (v: TimelineView): number => (v as unknown as { u1: number }).u1;

export function fakeView(doc: TimelineDoc, opts: { w?: number; h?: number; scale?: ScaleKind } = {}): FakeView {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const w = opts.w ?? 1000;
  const v = Object.create(TimelineView.prototype) as FakeView;
  // The constructor's field defaults, which Object.create skips. Keep them in step with the fields in
  // src/view/timeline.ts: a field missing here shows up as a failure that looks like a bug in the view.
  Object.assign(v, {
    canvas: { style: {}, clientWidth: w },
    ctx: { font: "", measureText: (t: string) => ({ width: t.length * CHAR_W }) },
    tip: { hidden: true, textContent: "", style: {}, offsetWidth: 40 },
    w,
    h: opts.h ?? 600,
    dpr: 1,
    u0: 0,
    u1: 1,
    lanes: [],
    placed: [],
    where: new Map(),
    packKey: "",
    zoomKey: "",
    opening: null,
    collapsedLanes: new Set(),
    moreRowLanes: new Set(),
    laneVersion: 0,
    zones: new Map(),
    easing: false,
    contentH: 0,
    coarse: false,
    revealing: null,
    gliding: false,
    glide: null,
    spacerH: -1,
    scrollY: 0,
    bottomPad: 12,
    docVersion: 0,
    filterVersion: 0,
    shown: [],
    shownKey: "",
    trackKeys: [],
    textW: new Map(),
    fits: new Map(),
    selection: null,
    delegate: null,
    showEras: true,
    showLooseLane: false,
    onSelect: () => {},
    filter: NO_FILTER,
    onFilterChange: () => {},
    onGroup: () => {},
    onPeriods: () => {},
    onRepack: () => {},
    frame: 0,
    anim: 0,
    theme: { ...THEME },
  });
  if (opts.scale) v.scale = { kind: opts.scale } as TimelineView["scale"];
  v.setDoc(doc);
  return v;
}

export const ids = (list: readonly { ev: { id: string } }[]): string[] => list.map((r) => r.ev.id);

/**
 * Every shown event is exactly one of: drawn, behind one "+N events" button, in its lane's list of periods, or in a
 * collapsed lane. Returns how many are in each, after checking that `placementOf` agrees.
 */
export function accountFor(v: FakeView): { drawn: number; grouped: number; listed: number; collapsed: number } {
  const seen = new Map<string, string>();
  const put = (id: string, where: string) => {
    expect(seen.has(id), `${id} is both ${seen.get(id)} and ${where}`).toBe(false);
    seen.set(id, where);
  };
  for (const p of v.placed) put(p.r.ev.id, "drawn");
  for (const lane of v.lanes) {
    for (const g of lane.groups) for (const r of g.hidden) put(r.ev.id, "group");
    for (const r of lane.periods) put(r.ev.id, "periods");
    if (lane.collapsed) for (const r of lane.events) put(r.ev.id, "collapsed");
  }
  const shown = v.shownEvents();
  expect(seen.size).toBe(shown.length);
  for (const r of shown) expect(v.placementOf(r.ev.id)?.type, r.ev.id).toBe(seen.get(r.ev.id));
  const count = (where: string) => [...seen.values()].filter((x) => x === where).length;
  return { drawn: count("drawn"), grouped: count("group"), listed: count("periods"), collapsed: count("collapsed") };
}

/** No two things in a row of a lane run into each other, and no two "+N events" buttons do. */
export function expectNoOverlap(v: FakeView): void {
  const rows = new Map<string, { a: number; b: number; id: string }[]>();
  for (const p of v.placed) {
    const key = `${p.lane}|${p.period}|${p.row}`;
    rows.set(key, [...(rows.get(key) ?? []), { a: p.xa, b: p.xr, id: p.r.ev.id }]);
  }
  for (const row of rows.values()) {
    row.sort((x, y) => x.a - y.a);
    for (let i = 1; i < row.length; i++) expect(row[i].a, `${row[i - 1].id} runs into ${row[i].id}`).toBeGreaterThanOrEqual(row[i - 1].b);
  }
  for (const lane of v.lanes) {
    const g = [...lane.groups].sort((x, y) => x.x - y.x);
    for (let i = 1; i < g.length; i++) expect(g[i].x).toBeGreaterThanOrEqual(g[i - 1].x + g[i - 1].w + GROUP_GAP);
    for (const one of g) {
      expect(one.text).toBe(`+${one.hidden.length} ${one.hidden.length === 1 ? "event" : "events"}`);
      expect(one.w).toBe(one.text.length * CHAR_W + 20);
      expect(ids(one.hidden)).toEqual(ids([...one.hidden].sort((x, y) => x.start - y.start || (x.ev.id < y.ev.id ? -1 : 1))));
    }
  }
}

// A TimelineView with no page around it, for testing the view's maths. The constructor (canvas, ResizeObserver, theme
// probe, pointer listeners) is skipped; text is measured at CHAR_W per character, and frames never run, so nothing is
// drawn. Windows change at once and lanes take their height at once, as they do for someone who asked for reduced
// motion. There is no scroll container either: `scrollY` is a plain number.

import { afterEach, vi } from "vitest";
import { NO_FILTER } from "../src/core/filter";
import type { TimelineDoc } from "../src/core/types";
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

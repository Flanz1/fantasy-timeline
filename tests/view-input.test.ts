// The canvas's own pointer and keyboard handling (src/view/input.ts), driven through the listeners it binds: which
// presses count as a tap, and which keys are the timeline's and which stay the browser's.

import { describe, expect, it, vi } from "vitest";
import { bindInput } from "../src/view/input";
import type { TimelineView } from "../src/view/timeline";
import type { Hit } from "../src/view/types";

/** A view that records what was asked of it; `hit` is what lies under every point. */
function setup(hit: Hit = { type: "lane" }) {
  const listeners = new Map<string, (e: unknown) => void>();
  const calls: string[] = [];
  const record = (name: string) => () => void calls.push(name);
  const canvas = {
    style: {},
    addEventListener: (type: string, f: (e: unknown) => void) => void listeners.set(type, f),
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture() {},
  };
  const view = {
    canvas,
    scroller: { addEventListener() {} },
    tip: { hidden: true },
    delegate: null,
    w: 1000,
    h: 600,
    bodyTop: 60,
    hitTest: () => hit,
    hover() {},
    select: (s: { id: string } | null) => void calls.push(`select ${s?.id ?? "nothing"}`),
    panBy: record("pan"),
    scrollBy: record("scroll"),
    zoomBy: record("zoom"),
    fit: record("fit"),
    step: (dir: number) => void calls.push(`step ${dir}`),
  };
  bindInput.call(view as unknown as TimelineView);
  const pointer = (type: string, x = 100, y = 100) => listeners.get(type)!({ type, pointerId: 1, button: 0, pointerType: "touch", clientX: x, clientY: y });
  /** Presses a key; true when the timeline kept it from the browser. */
  const press = (key: string, mods: Partial<KeyboardEvent> = {}) => {
    const preventDefault = vi.fn();
    listeners.get("keydown")!({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods, preventDefault });
    return preventDefault.mock.calls.length > 0;
  };
  return { calls, pointer, press };
}

describe("a press on the canvas", () => {
  it("selects what is under it, or nothing on an empty spot", () => {
    const on = setup({ type: "event", id: "war" });
    on.pointer("pointerdown");
    on.pointer("pointerup");
    expect(on.calls).toEqual(["select war"]);
    const off = setup();
    off.pointer("pointerdown");
    off.pointer("pointerup");
    expect(off.calls).toEqual(["select nothing"]);
  });

  it("changes nothing when the browser takes the pointer away before it moved", () => {
    for (const hit of [{ type: "event", id: "war" }, { type: "lane" }] as Hit[]) {
      const t = setup(hit);
      t.pointer("pointerdown");
      t.pointer("pointercancel");
      expect(t.calls).toEqual([]);
      // The next tap still works.
      t.pointer("pointerdown");
      t.pointer("pointerup");
      expect(t.calls).toHaveLength(1);
    }
  });
});

describe("keys on the canvas", () => {
  it("move, zoom and step", () => {
    const t = setup();
    for (const key of ["ArrowLeft", "ArrowDown", "+", "-", "Home", "]", "["]) expect(t.press(key), key).toBe(true);
    expect(t.press("ArrowRight", { shiftKey: true })).toBe(true);
    expect(t.calls).toEqual(["pan", "scroll", "zoom", "zoom", "fit", "step 1", "step -1", "pan"]);
  });

  it("leave the browser's own shortcuts alone", () => {
    const t = setup();
    const ctrl = { ctrlKey: true };
    const meta = { metaKey: true };
    const alt = { altKey: true };
    for (const [key, mods] of [["-", ctrl], ["=", ctrl], ["+", meta], ["ArrowLeft", alt], ["ArrowLeft", meta], ["Home", alt], ["[", meta], ["]", meta]] as const) {
      expect(t.press(key, mods), `${JSON.stringify(mods)} ${key}`).toBe(false);
    }
    expect(t.calls).toEqual([]);
  });

  it("read [ and ] on keyboards that type them with AltGr (Ctrl+Alt on Windows) or Option", () => {
    const t = setup();
    expect(t.press("[", { ctrlKey: true, altKey: true })).toBe(true);
    expect(t.press("]", { altKey: true })).toBe(true);
    expect(t.calls).toEqual(["step -1", "step 1"]);
  });
});

// What is under a screen position: the pinned era strip and axis, an event or the lane itself, however far the lanes
// are scrolled.

import { describe, expect, it } from "vitest";
import type { Delegate } from "../src/view/types";
import { ERA_ROW, ROWS } from "../src/view/metrics";
import { docWith, fakeView } from "./view-harness";

function setup(opts: { h?: number } = {}) {
  const v = fakeView(
    docWith({
      tracks: [
        { id: "a", name: "Alpha" },
        { id: "b", name: "Beta" },
      ],
      eras: [{ id: "age", name: "An age", band: "ages", start: "900PA", end: "910PA" }],
      events: [
        { id: "war", name: "War", start: "901PA", end: "920PA", track: "a" },
        { id: "battle", name: "Battle", start: "905PA", track: "b" },
      ],
    }),
    { scale: "linear", ...opts },
  );
  v.pack();
  const at = (id: string) => {
    const p = v.placed.find((q) => q.r.ev.id === id)!;
    const off = v.u0 * v.ppu;
    return { xa: p.xa - off, xb: p.xb - off, y: v.rowY(p) };
  };
  return { v, at, era: v.eraRect(v.resolved.eras[0])! };
}

const editing = {} as Delegate;

describe("hitTest", () => {
  it("finds the axis under the era strip, and none at the foot", () => {
    const { v } = setup();
    expect(v.hitTest(500, v.stripH + 1)).toEqual({ type: "axis" });
    expect(v.hitTest(500, v.bodyTop - 1)).toEqual({ type: "axis" });
    expect(v.hitTest(500, v.h - 1)).toEqual({ type: "lane", track: "b" });
  });

  it("finds an era in the strip, with its band, and the strip around it", () => {
    const { v, era } = setup();
    expect(v.stripH).toBe(ERA_ROW + 6);
    expect(v.hitTest(era.x + era.w / 2, era.y + 5)).toEqual({ type: "era", id: "age", edge: undefined, band: "ages" });
    expect(v.hitTest(era.x + era.w + 50, era.y + 5)).toEqual({ type: "strip", band: "ages" });
  });

  it("offers an era's ends for resizing only when it is selected in edit mode", () => {
    const { v, era } = setup();
    expect(v.hitTest(era.x + 2, era.y + 5).edge).toBeUndefined();
    v.select({ type: "era", id: "age" });
    expect(v.hitTest(era.x + 2, era.y + 5).edge).toBeUndefined();
    v.delegate = editing;
    expect(v.hitTest(era.x + 2, era.y + 5).edge).toBe("start");
    expect(v.hitTest(era.x + era.w - 2, era.y + 5).edge).toBe("end");
    expect(v.hitTest(era.x + era.w / 2, era.y + 5).edge).toBeUndefined();
  });

  it("finds an event by its bar or marker, with the lane's track", () => {
    const { v, at } = setup();
    const war = at("war");
    expect(v.hitTest((war.xa + war.xb) / 2, war.y)).toEqual({ type: "event", id: "war", edge: undefined, track: "a" });
    const battle = at("battle");
    expect(v.hitTest((battle.xa + battle.xb) / 2, battle.y)).toMatchObject({ type: "event", id: "battle", track: "b" });
  });

  it("counts a label written beside a marker as part of the event", () => {
    const { v, at } = setup();
    const battle = at("battle");
    expect(v.placed.find((p) => p.r.ev.id === "battle")!.labelMode).toBe("right");
    expect(v.hitTest(battle.xb + 20, battle.y)).toMatchObject({ type: "event", id: "battle" });
  });

  it("offers a bar's ends for resizing only when selected in edit mode, and never a marker's", () => {
    const { v, at } = setup();
    const war = at("war");
    v.delegate = editing;
    expect(v.hitTest(war.xa + 1, war.y).edge).toBeUndefined();
    v.select({ type: "event", id: "war" });
    expect(v.hitTest(war.xa + 1, war.y).edge).toBe("start");
    expect(v.hitTest(war.xb - 1, war.y).edge).toBe("end");
    const battle = at("battle");
    v.select({ type: "event", id: "battle" });
    expect(v.hitTest(battle.xa + 1, battle.y).edge).toBeUndefined();
  });

  it("counts the name and years written after a narrow bar as part of the period", () => {
    const v = fakeView(docWith({ tracks: [{ id: "a", name: "Alpha" }], events: [{ id: "raid", name: "A raid with a long name", start: "905PA", end: "905PA", track: "a" }, { id: "x", name: "X", start: "880PA" }, { id: "y", name: "Y", start: "926PA" }] }), { scale: "linear" });
    v.pack();
    const p = v.placed.find((q) => q.r.ev.id === "raid")!;
    expect([p.labelMode, p.dates]).toEqual(["right", "905 PA"]);
    const off = v.u0 * v.ppu;
    expect(v.hitTest(p.xr - off - 2, v.rowY(p))).toMatchObject({ type: "event", id: "raid" });
    expect(v.hitTest(p.xr - off + 8, v.rowY(p))).toMatchObject({ type: "lane", track: "a" });
  });

  it("takes a lane's heading for the lane: its name is an element of its own, not part of the canvas", () => {
    const { v } = setup();
    const lane = v.lanes[1];
    expect(v.hitTest(10, lane.y + 10)).toEqual({ type: "lane", track: "b" });
  });

  it("finds the lane in empty space", () => {
    const { v } = setup();
    expect(v.hitTest(990, v.lanes[0].y + v.lanes[0].h - 2)).toEqual({ type: "lane", track: "a" });
  });
});

describe("trackAt", () => {
  it("names the lane at a height, and the last lane below them all", () => {
    const { v } = setup();
    expect(v.trackAt(v.lanes[0].y + 1)).toBe("a");
    expect(v.trackAt(v.lanes[1].y + 1)).toBe("b");
    expect(v.trackAt(v.h + 100)).toBe("b");
  });
});

describe("with the lanes scrolled", () => {
  /** A view too low for its two lanes, scrolled down as far as it goes. */
  const scrolled = () => {
    const s = setup({ h: 130 });
    const { v } = s;
    expect(v.maxScroll).toBe(v.contentH - v.h);
    expect(v.maxScroll).toBeGreaterThan(ROWS.head);
    v.scrollTo(1e6);
    expect(v.scrollY).toBe(v.maxScroll);
    return s;
  };

  it("finds an event where it is on screen now", () => {
    const { v, at } = setup({ h: 130 });
    const before = at("battle");
    v.scrollBy(30);
    const battle = at("battle");
    expect(battle.y).toBe(before.y - 30);
    expect(v.hitTest((battle.xa + battle.xb) / 2, battle.y)).toMatchObject({ type: "event", id: "battle", track: "b" });
    // Where it was, there is only the lane now.
    expect(v.hitTest((before.xa + before.xb) / 2, before.y + 12).type).toBe("lane");
  });

  it("names the lane on screen at a height", () => {
    const { v } = scrolled();
    v.scrollTo(40);
    const [a, b] = v.lanes;
    expect(b.y - v.scrollY).toBeGreaterThan(v.bodyTop);
    expect(v.trackAt(b.y - v.scrollY + 1)).toBe("b");
    expect(v.trackAt(b.y - v.scrollY - 1)).toBe("a");
    expect(v.trackAt(a.y + a.h - 1)).toBe("b");
    expect(v.hitTest(990, b.y - v.scrollY + 1)).toEqual({ type: "lane", track: "b" });
  });

  it("offers the ends of the selected bar for resizing where the bar is now", () => {
    const { v, at } = setup({ h: 130 });
    v.delegate = editing;
    v.select({ type: "event", id: "war" });
    v.pack();
    v.scrollBy(20);
    const war = at("war");
    expect(war.y).toBeGreaterThan(v.bodyTop);
    expect(v.hitTest(war.xa + 1, war.y).edge).toBe("start");
    expect(v.hitTest(war.xb - 1, war.y).edge).toBe("end");
    expect(v.hitTest(war.xa + 1, war.y + 20).edge).toBeUndefined();
  });

  it("never hits a lane or an event through the pinned strip and axis", () => {
    const { v, at } = scrolled();
    v.scrollTo(60);
    const war = at("war");
    // The first lane's period has scrolled under the axis.
    expect(war.y).toBeLessThan(v.bodyTop);
    expect(war.y).toBeGreaterThan(v.stripH);
    expect(v.hitTest((war.xa + war.xb) / 2, war.y)).toEqual({ type: "axis" });
    expect(v.hitTest(990, v.stripH - 2)).toEqual({ type: "strip", band: "ages" });
  });

  it("keeps the scroll inside the lanes", () => {
    const { v } = scrolled();
    v.scrollBy(-1e6);
    expect(v.scrollY).toBe(0);
    v.scrollTo(v.maxScroll);
    // The lanes get lower (one collapses): the view comes back up with them.
    const before = v.maxScroll;
    v.toggleCollapsed("a");
    v.pack();
    expect(v.maxScroll).toBeLessThan(before);
    expect(v.scrollY).toBe(v.maxScroll);
    // A view tall enough for everything does not scroll at all.
    const tall = setup().v;
    tall.scrollBy(50);
    expect([tall.maxScroll, tall.scrollY]).toEqual([0, 0]);
  });
});

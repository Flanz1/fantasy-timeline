// What is under a screen position: the axis, the era strip, a lane's name, an event or the lane itself.

import { describe, expect, it } from "vitest";
import type { Delegate } from "../src/view/types";
import { AXIS_H, ERA_ROW } from "../src/view/metrics";
import { docWith, fakeView } from "./view-harness";

function setup() {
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
    { scale: "linear" },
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
  it("finds the axis at the foot and under the era strip", () => {
    const { v } = setup();
    expect(v.hitTest(500, v.h - AXIS_H + 1)).toEqual({ type: "axis" });
    expect(v.hitTest(500, v.stripH + 1)).toEqual({ type: "axis" });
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

  it("finds a lane's name, which shows that track alone when clicked", () => {
    const { v } = setup();
    const lane = v.lanes[1];
    expect(v.hitTest(10, lane.y + 10)).toEqual({ type: "lane", track: "b", label: true });
    // Past the end of the name it is the lane itself.
    expect(v.hitTest(400, lane.y + 10)).toMatchObject({ type: "lane", track: "b" });
    expect(v.hitTest(400, lane.y + 10).label).toBeUndefined();
  });

  it("has no lane names to click with a single track", () => {
    const v = fakeView(docWith({ tracks: [{ id: "a", name: "Alpha" }], events: [{ id: "x", name: "X", start: "905PA", track: "a" }] }), { scale: "linear" });
    v.pack();
    expect(v.hitTest(10, v.lanes[0].y + 10)).toEqual({ type: "lane", track: "a" });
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

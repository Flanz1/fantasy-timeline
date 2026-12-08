import { describe, expect, it } from "vitest";
import type { TimelineDoc } from "../src/core/types";
import { conflictDetails, listChanges, lossLines, NO_THEIRS } from "../src/page/conflict";

const ev = (id: string, name = id.toUpperCase(), extra: object = {}) => ({ id, name, start: { year: 1 }, ...extra });
const doc = (events: object[], eras: object[] = [], extra: object = {}): TimelineDoc =>
  ({ id: "t", title: "T", calendars: [], events, eras, ...extra }) as unknown as TimelineDoc;

describe("listChanges", () => {
  it("with the start version: what they added, changed and removed", () => {
    const started = [ev("a"), ev("b"), ev("c")];
    const theirs = [ev("a"), ev("b", "B2"), ev("d")];
    const yours = [ev("a"), ev("b"), ev("c")];
    expect(listChanges(started, theirs, yours)).toEqual({ added: ["“D”"], changed: ["“B2”"], removed: ["“C”"] });
  });

  it("leaves out what both sides did the same", () => {
    const started = [ev("a")];
    expect(listChanges(started, [ev("a"), ev("n")], [ev("a"), ev("n")])).toEqual({ added: [], changed: [], removed: [] });
  });

  it("does not call your own additions theirs", () => {
    expect(listChanges([ev("a")], [ev("a")], [ev("a"), ev("mine")])).toEqual({ added: [], changed: [], removed: [] });
  });

  it("without the start version: what their copy has that yours lacks or words differently", () => {
    expect(listChanges(null, [ev("a"), ev("b", "B2"), ev("d")], [ev("a"), ev("b"), ev("x")])).toEqual({ added: ["“D”"], changed: ["“B2”"], removed: [] });
  });

  it("ignores key order", () => {
    expect(listChanges(null, [{ id: "a", name: "A", start: { year: 1, era: "x" } } as object as { id: string }], [{ id: "a", name: "A", start: { era: "x", year: 1 } } as object as { id: string }])).toEqual({ added: [], changed: [], removed: [] });
  });
});

describe("speed", () => {
  it("diffs 20,000 events quickly", () => {
    const many = (n: string) => Array.from({ length: 20000 }, (_, i) => ev(`e${i}`, `${n}${i}`, { tags: ["a", "b"], start: { year: i, nested: { x: i } } }));
    const t0 = performance.now();
    const c = listChanges(many("n"), many("n").map((e, i) => (i % 100 ? e : { ...e, name: "changed" })), many("n"));
    expect(c.changed).toHaveLength(200);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe("lossLines", () => {
  it("with the start version known, an untouched theirs says nothing of theirs is lost", () => {
    const started = doc([ev("a")]);
    expect(lossLines(started, started, doc([ev("a"), ev("mine")]))).toEqual(["Nothing they changed would be overwritten."]);
    expect(lossLines(null, started, started)).toEqual(["Nothing in their copy differs from yours."]);
  });
  it("counts and names events and eras, singular and plural", () => {
    const started = doc([ev("a")], [{ id: "e1", name: "Age" }]);
    const theirs = doc([ev("a"), ev("b"), ev("c")], [{ id: "e1", name: "Age II" }]);
    const yours = doc([ev("a")], [{ id: "e1", name: "Age" }]);
    expect(lossLines(started, theirs, yours)).toEqual(["2 events they added: “B”, “C”", "1 era they changed: “Age II”"]);
  });

  it("names three and counts the rest", () => {
    const theirs = doc(["a", "b", "c", "d", "e"].map((i) => ev(i)));
    expect(lossLines(doc([]), theirs, doc([]))).toEqual(["5 events they added: “A”, “B”, “C” and 2 more"]);
  });

  it("mentions other settings when only they changed them", () => {
    const started = doc([ev("a")]);
    expect(lossLines(started, doc([ev("a")], [], { title: "New" }), started)).toEqual(["Other settings of the timeline (title, tracks, calendars…) differ"]);
    // You changed the title, they didn't: nothing of theirs is lost.
    expect(lossLines(started, started, doc([ev("a")], [], { title: "Mine" }))).toEqual(["Nothing they changed would be overwritten."]);
  });

  it("caps the lines", () => {
    const started = doc([ev("a"), ev("b")], [{ id: "e", name: "E" }, { id: "f", name: "F" }]);
    const theirs = doc([ev("n"), ev("b", "B2")], [{ id: "g", name: "G" }, { id: "e", name: "E2" }], { title: "x" });
    const lines = lossLines(started, theirs, doc([ev("a"), ev("b")], [{ id: "e", name: "E" }, { id: "f", name: "F" }]));
    expect(lines).toHaveLength(5);
    expect(lines[4]).toBe("…and 3 more kinds of change");
  });
});

describe("conflictDetails", () => {
  const started = doc([ev("a")]);
  const theirs = doc([ev("a"), ev("b")]);
  it("loads their version when the 409 names it", async () => {
    expect(await conflictDetails({ body: { conflict: true, current: "abc" }, load: async () => theirs, started, yours: started })).toEqual(["1 event they added: “B”"]);
  });
  it("without `current` it does not load anything", async () => {
    let loaded = false;
    const lines = await conflictDetails({ body: { conflict: true }, load: async () => ((loaded = true), theirs), started, yours: started });
    expect([lines, loaded]).toEqual([[NO_THEIRS], false]);
  });
  it("gives up on a load that never answers, and says so", async () => {
    const lines = await conflictDetails({ body: { current: "abc" }, load: () => new Promise<never>(() => {}), started, yours: started, timeoutMs: 20 });
    expect(lines).toEqual([NO_THEIRS]);
  });
  it("a null `current` (file gone) counts as missing", async () => {
    expect(await conflictDetails({ body: { current: null }, load: async () => theirs, started, yours: started })).toEqual([NO_THEIRS]);
  });
  it("says so when their version can't be read", async () => {
    expect(await conflictDetails({ body: { current: "abc" }, load: async () => Promise.reject(new Error("x")), started, yours: started })).toEqual([NO_THEIRS]);
    expect(await conflictDetails({ body: { current: "abc" }, load: async () => null, started, yours: started })).toEqual([NO_THEIRS]);
  });
});

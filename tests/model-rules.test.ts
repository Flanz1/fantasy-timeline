// The rules JSON Schema cannot express (see the schema's top description), on every file in content/ and one by one
// on a tiny made-up timeline. npm run validate checks the same files against the schemas only.

import { describe, expect, it } from "vitest";
import access from "../content/access.json";
import { checkAccessChange, type AccessFile } from "../src/core/access";
import { resolveDoc } from "../src/core/model";
import { timelineIdOf } from "../src/core/paths";
import type { TimelineDoc } from "../src/core/types";
import { timelineProblems } from "../worker/src/check";

const saved = import.meta.glob<TimelineDoc>("../content/timelines/*.timeline.json", { eager: true, import: "default" });

/** What stops a timeline from being published: the errors that refuse a save too. Warnings are only printed. */
function blockers(doc: TimelineDoc) {
  const { issues } = resolveDoc(doc);
  for (const i of issues) if (i.severity === "warning") console.warn(`Warning in ${doc.id}: ${i.id ? `${i.kind} "${i.id}": ` : ""}${i.message}`);
  return issues.filter((i) => i.severity === "error");
}

describe("every timeline in content/timelines/", () => {
  it("is there to check", () => {
    expect(Object.keys(saved).length).toBeGreaterThan(0);
  });

  it.each(Object.entries(saved))("%s resolves without errors", (_, doc) => {
    expect(blockers(doc)).toEqual([]);
  });

  // The page and the API find a timeline by its file name, so its id must be that name.
  it.each(Object.entries(saved))("%s is what the API would save under its file name", (file, doc) => {
    const id = timelineIdOf(file.split("/").pop()!);
    expect(id, "the file name isn't <id>.timeline.json").not.toBeNull();
    expect(timelineProblems(doc, id!)).toEqual([]);
  });
});

describe("content/access.json", () => {
  it("is a list the owner could save (each account once)", () => {
    const owner = { id: 0, login: "owner", owner: true, permissions: new Set<never>() };
    expect(checkAccessChange(null, (access as AccessFile).users, owner, 0)).toBeNull();
  });
});

/** One calendar of ten 10-day months, so "5" is year 5 and "5-2" its second month. */
const tiny = (more: Partial<TimelineDoc> = {}): TimelineDoc => ({
  version: 1,
  id: "tiny",
  title: "Tiny",
  calendars: [{ id: "c", name: "C", kind: "fixed", months: [{ days: 10, repeat: 10 }] }],
  defaultCalendar: "c",
  tracks: [{ id: "t", name: "T" }],
  categories: [{ id: "k", name: "K" }],
  eras: [{ id: "e", name: "E", start: "1" }],
  events: [{ id: "a", name: "A", start: "5", track: "t", category: "k" }],
  ...more,
});
// The rules that refuse a timeline: issues with severity "error". Warnings are left out.
const errors = (doc: TimelineDoc) => resolveDoc(doc).issues.filter((i) => i.severity === "error");
const messages = (doc: TimelineDoc) => errors(doc).map((i) => i.message);

describe("model rules", () => {
  it("accept the tiny timeline", () => {
    expect(resolveDoc(tiny()).issues).toEqual([]);
  });

  it("publish what the API saves: a timeline with only warnings", () => {
    const doc = tiny({ eras: [{ id: "e", name: "E", start: "1", end: "5" }, { id: "f", name: "F", start: "5", end: "9" }] });
    expect(resolveDoc(doc).issues).toMatchObject([{ severity: "warning", id: "f" }]);
    expect(timelineProblems(doc, "tiny")).toEqual([]);
    expect(blockers(doc)).toEqual([]);
  });

  it("refuse ids used twice", () => {
    const doc = tiny();
    expect(
      messages({
        ...doc,
        tracks: [...doc.tracks!, ...doc.tracks!],
        categories: [...doc.categories!, ...doc.categories!],
        eras: [...doc.eras!, ...doc.eras!],
        events: [...doc.events, ...doc.events],
      }),
    ).toEqual([
      'Two tracks share the id "t".',
      'Two categories share the id "k".',
      'Two events share the id "a".',
      'Two eras share the id "e".',
    ]);
  });

  it("refuse a category that does not exist", () => {
    expect(messages(tiny({ events: [{ id: "a", name: "A", start: "5", category: "nowhere" }] }))).toEqual(['Its category "nowhere" does not exist.']);
  });

  it("refuse a parent that does not exist, or is the event itself", () => {
    const doc = tiny({
      events: [
        { id: "a", name: "A", start: "5", parent: "nowhere" },
        { id: "b", name: "B", start: "5", parent: "b" },
        { id: "c", name: "C", start: "5", parent: "a" },
      ],
    });
    expect(errors(doc).map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("refuse an event with both an end and ongoing", () => {
    expect(messages(tiny({ events: [{ id: "a", name: "A", start: "5", end: "6", ongoing: true }] }))).toEqual(["It has both an end and “ongoing”."]);
  });

  it("refuse an era that ends before it starts", () => {
    expect(errors(tiny({ eras: [{ id: "e", name: "E", start: "5", end: "4" }] }))).toMatchObject([{ kind: "era", id: "e", message: "It ends before it starts." }]);
  });

  it("refuse a present day that is not a date", () => {
    expect(messages(tiny({ now: "soon" }))[0]).toMatch(/^The present day \("now"\): /);
  });

  it("refuse an axis calendar that does not exist", () => {
    expect(messages(tiny({ view: { axis: { calendar: "nowhere" } } }))).toEqual(['The axis calendar "nowhere" does not exist.']);
  });
});

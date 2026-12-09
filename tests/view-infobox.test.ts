// The dates the info box (and edit mode's reading of a date) writes for an event or era: its own calendar first,
// then each calendar view.infoBox.calendars lists. The rest of the box is markup and is checked in the browser (e2e/).

import { describe, expect, it } from "vitest";
import { resolveDoc } from "../src/core/model";
import type { DateValue, Era, TimelineEvent } from "../src/core/types";
import { dateLines } from "../src/view/infobox";
import { docWith } from "./view-harness";

function lines(item: Partial<TimelineEvent> & { start: DateValue }, calendars?: string[]) {
  const r = resolveDoc(docWith({ events: [{ id: "x", name: "X", ...item }], view: calendars ? { infoBox: { calendars } } : {} }));
  const { main, others } = dateLines(r, r.events[0]);
  return { main, others: others.map((o) => `${o.cal.id}: ${o.text}`) };
}

describe("dateLines", () => {
  it("writes a year, or a range of years, in the event's own calendar", () => {
    expect(lines({ start: "905PA" })).toEqual({ main: "905PA", others: [] });
    expect(lines({ start: "905PA", end: "910PA" }).main).toBe("905PA – 910PA");
  });

  it("writes days when the date has them, at the finer end's precision", () => {
    expect(lines({ start: "905-3PA", end: "905-4-12PA" }).main).toBe("1 Month 3, 905PA – 12 Month 4, 905PA");
  });

  it("marks an approximate date and an ongoing event", () => {
    expect(lines({ start: "~905PA" }).main).toBe("c. 905PA");
    expect(lines({ start: "920PA", ongoing: true }).main).toBe("920PA – present");
  });

  it("shows a date's own label instead of the formatted date", () => {
    expect(lines({ start: { calendar: "common", year: 905, label: "the year of ash" } }).main).toBe("the year of ash");
  });

  it("adds the listed calendars, skipping the item's own and any that do not exist", () => {
    expect(lines({ start: "905PA", end: "910PA" }, ["common", "zuhuri", "nope", "elven"]).others).toEqual(["zuhuri: 1529 – 1534", "elven: 905 – 910"]);
    expect(lines({ start: "~905PA" }, ["zuhuri"]).others).toEqual(["zuhuri: c. 1529"]);
  });

  it("writes an era without an end as running to the present", () => {
    const era: Era = { id: "e", name: "E", band: "ages", start: "900PA" };
    const r = resolveDoc(docWith({ eras: [era] }));
    expect(dateLines(r, r.eras[0]).main).toBe("900PA – present");
  });
});

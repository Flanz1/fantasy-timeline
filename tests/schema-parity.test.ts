// src/core/types.ts, src/core/access.ts and SLUG in src/core/paths.ts mirror schema/*.schema.json by hand. These checks
// fail when the two drift: a field added on one side only fails here (schema) or in `tsc --noEmit` (types.ts), an enum
// value or a limit here.

import { describe, expect, it } from "vitest";
import timeline from "../schema/timeline.schema.json";
import access from "../schema/access.schema.json";
import { MAX_USERS, PERMISSIONS, type AccessFile, type AccessUser } from "../src/core/access";
import { SLUG } from "../src/core/paths";
import type * as T from "../src/core/types";

/** Every key of `X`, each listed once: tsc refuses the list when types.ts gains or loses a field. */
const keys = <X>(all: Record<keyof Required<X>, true>) => Object.keys(all).sort();
/** Every member of a string union, listed the same way. */
const members = <U extends string>(all: Record<U, true>) => Object.keys(all).sort();
const props = (def: { properties: object }) => Object.keys(def.properties).sort();

const d = timeline.$defs;
type View = Required<T.ViewConfig>;

describe("types.ts has the fields of timeline.schema.json", () => {
  it.each([
    ["the document", props(timeline), keys<T.TimelineDoc>({ $schema: true, version: true, id: true, title: true, description: true, calendars: true, defaultCalendar: true, now: true, eras: true, tracks: true, categories: true, events: true, integrations: true, view: true })],
    ["dateObject", props(d.dateObject), keys<T.DateObject>({ calendar: true, year: true, suffix: true, month: true, day: true, circa: true, label: true })],
    ["calendar", props(d.calendar), keys<T.Calendar>({ id: true, name: true, description: true, kind: true, epoch: true, yearCount: true, monthTerm: true, months: true, leap: true, lunation: true, monthsPerYear: true, monthNames: true, nominalYearDays: true, anchors: true })],
    ["calendar.yearCount", props(d.calendar.properties.yearCount), keys<NonNullable<T.Calendar["yearCount"]>>({ zeroYear: true, after: true, before: true })],
    ["calendar.anchors", props(d.calendar.properties.anchors.items), keys<T.Anchor>({ year: true, suffix: true, at: true, source: true })],
    ["yearSuffix", props(d.yearSuffix), keys<T.YearSuffix>({ suffix: true, name: true })],
    ["month", props(d.month), keys<T.Month>({ id: true, name: true, days: true, repeat: true, intercalary: true })],
    ["leapRule", props(d.leapRule), keys<T.LeapRule>({ month: true, days: true, rule: true })],
    ["era", props(d.era), keys<T.Era>({ id: true, name: true, start: true, end: true, band: true, color: true, summary: true, wiki: true })],
    ["track", props(d.track), keys<T.Track>({ id: true, name: true, color: true, wiki: true })],
    ["category", props(d.category), keys<T.Category>({ id: true, name: true, color: true, icon: true })],
    ["event", props(d.event), keys<T.TimelineEvent>({ id: true, name: true, start: true, end: true, ongoing: true, track: true, category: true, tags: true, importance: true, parent: true, summary: true, fields: true, image: true, color: true, wiki: true, globe: true })],
    ["event.fields", props(d.event.properties.fields.items), keys<NonNullable<T.TimelineEvent["fields"]>[number]>({ label: true, value: true })],
    ["globeRef", props(d.globeRef), keys<T.GlobeRef>({ region: true, regions: true, pins: true, routes: true, lat: true, lon: true, zoom: true, view: true, year: true })],
    ["integrations", props(timeline.properties.integrations), keys<NonNullable<T.TimelineDoc["integrations"]>>({ wiki: true, globe: true })],
    ["wikiIntegration", props(d.wikiIntegration), keys<T.WikiIntegration>({ type: true, baseUrl: true, contentHost: true, siteId: true })],
    ["globeIntegration", props(d.globeIntegration), keys<T.GlobeIntegration>({ baseUrl: true, year: true, followCursor: true, params: true })],
    ["globeIntegration.year", props(d.globeIntegration.properties.year), keys<NonNullable<T.GlobeIntegration["year"]>>({ calendar: true, before: true })],
    ["view", props(d.view), keys<T.ViewConfig>({ range: true, scale: true, axis: true, eraStrip: true, infoBox: true, minImportance: true })],
    ["view.range", props(d.view.properties.range), keys<View["range"]>({ start: true, end: true })],
    ["view.axis", props(d.view.properties.axis), keys<View["axis"]>({ calendar: true })],
    ["view.eraStrip", props(d.view.properties.eraStrip), keys<View["eraStrip"]>({ show: true, bands: true })],
    ["view.infoBox", props(d.view.properties.infoBox), keys<View["infoBox"]>({ show: true, position: true, calendars: true, wiki: true, globe: true })],
  ])("%s", (_, schema, types) => {
    expect(types).toEqual(schema);
  });
});

describe("types.ts has the enums of timeline.schema.json", () => {
  it.each([
    ["calendar.kind", d.calendar.properties.kind.enum, members<T.CalendarKind>({ fixed: true, lunar: true, observed: true })],
    ["globeRef.view", d.globeRef.properties.view.enum, members<NonNullable<T.GlobeRef["view"]>>({ globe: true, flat: true })],
    ["globeIntegration.year.before", d.globeIntegration.properties.year.properties.before.enum, members<NonNullable<NonNullable<T.GlobeIntegration["year"]>["before"]>>({ negative: true, astronomical: true })],
    ["view.scale", d.view.properties.scale.enum, members<View["scale"]>({ linear: true, log: true })],
    ["view.infoBox.position", d.view.properties.infoBox.properties.position.enum, members<NonNullable<View["infoBox"]["position"]>>({ bottom: true, side: true })],
    ["wikiIntegration.type", [d.wikiIntegration.properties.type.const], members<T.WikiIntegration["type"]>({ "obsidian-publish": true })],
  ])("%s", (_, schema, types) => {
    expect(types).toEqual([...schema].sort());
  });

  it("version", () => {
    // Both ways: widening the type (to 1 | 2, or number) fails tsc here, as does changing it.
    const version: 1 = 1 as T.TimelineDoc["version"];
    expect(timeline.properties.version.const).toBe(version);
  });
});

describe("paths.ts matches the timeline schema", () => {
  it("SLUG is the schema's slug pattern", () => {
    expect(SLUG.source).toBe(d.slug.pattern);
  });
});

describe("access.ts matches the schemas", () => {
  const user = access.properties.users;

  it("PERMISSIONS is the schema's permission enum", () => {
    expect([...PERMISSIONS]).toEqual(user.items.properties.permissions.items.enum);
  });

  it("MAX_USERS is the schema's maxItems", () => {
    expect(MAX_USERS).toBe(user.maxItems);
  });

  it("AccessFile and AccessUser have the schema's fields", () => {
    expect(keys<AccessFile>({ $schema: true, users: true })).toEqual(props(access));
    expect(keys<AccessUser>({ id: true, login: true, permissions: true, added: true, addedBy: true })).toEqual(props(user.items));
  });
});

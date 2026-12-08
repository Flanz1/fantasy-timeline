/**
 * Timeline API timeline routes (worker/src/timelines.ts) and what a save must pass (worker/src/check.ts): listing,
 * reading, saving and deleting content/timelines/<id>.timeline.json, conflicts with a newer version, the schema errors
 * a refused save names, and the rules the schema cannot express. Setup: tests/worker-harness.ts.
 */
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";
import timelineSchema from "../schema/timeline.schema.json";
import { describeSchemaErrors } from "../src/core/schema-errors.js";
import type { TimelineDoc } from "../src/core/types";
import { MAX_ENTRIES, MAX_EVENTS, MAX_SCHEMA_ERRORS, MAX_SCHEMA_LINE, sizeProblem } from "../worker/src/check";
import { ANN, NEW, OWNER, access, ann, ben, call, doc, gh, owner, useTimelineApi } from "./worker-harness";

useTimelineApi();

describe("saving a timeline", () => {
  const path = "content/timelines/inara.timeline.json";

  it("creates it as a commit credited to the person", async () => {
    const r = await call("PUT", "/timelines/inara", { as: ann, body: { doc: doc(), base: null, message: "first\nsave" } });
    expect(r.status).toBe(201);
    expect(JSON.parse(gh.text(path)!)).toEqual(doc());
    expect(gh.text(path)!.endsWith("}\n")).toBe(true);
    expect(gh.commits).toEqual([{ path, message: "Add timeline inara: first save", author: { name: "ann", email: `${ANN}+ann@users.noreply.github.com` }, deleted: false }]);
    expect(r.body.sha).toBe(gh.files.get(path)!.sha);
  });

  it("reads it back, and lists it", async () => {
    const sha = gh.put(path, JSON.stringify(doc()));
    gh.put("content/timelines/notes.txt", "not a timeline");
    expect((await call("GET", "/timelines/inara", { as: ben })).body).toEqual({ id: "inara", sha, doc: doc() });
    expect((await call("GET", "/timelines", { as: ben })).body).toEqual([{ id: "inara", sha }]);
    expect((await call("GET", "/timelines/nowhere", { as: ben })).status).toBe(404);
    expect((await call("GET", "/timelines/Not%20A%20Slug", { as: ben })).status).toBe(400);
  });

  it("reads a file GitHub serves without its content", async () => {
    const sha = gh.put(path, JSON.stringify(doc()));
    gh.big.add(path);
    expect((await call("GET", "/timelines/inara", { as: ben })).body).toEqual({ id: "inara", sha, doc: doc() });
  });

  it("lists nothing before the first save", async () => {
    expect((await call("GET", "/timelines", { as: ben })).body).toEqual([]);
  });

  it("saves over the version it was built on, and only that one", async () => {
    const first = (await call("PUT", "/timelines/inara", { as: ann, body: { doc: doc(), base: null } })).body.sha as string;
    const second = await call("PUT", "/timelines/inara", { as: owner, body: { doc: doc({ title: "Renamed" }), base: first } });
    expect(second.status).toBe(200);
    expect(gh.commits[1].message).toBe("Save timeline inara");
    // Ann still has the first version open.
    const late = await call("PUT", "/timelines/inara", { as: ann, body: { doc: doc({ title: "Mine" }), base: first } });
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ conflict: true, current: second.body.sha });
    // And a "new" timeline can't replace one that exists.
    expect((await call("PUT", "/timelines/inara", { as: ann, body: { doc: doc(), base: null } })).status).toBe(409);
    expect(JSON.parse(gh.text(path)!).title).toBe("Renamed");
    expect(gh.commits).toHaveLength(2);
  });

  it("makes no commit when nothing changed", async () => {
    const first = (await call("PUT", "/timelines/inara", { as: ann, body: { doc: doc(), base: null } })).body.sha as string;
    const again = await call("PUT", "/timelines/inara", { as: ann, body: { doc: doc(), base: first } });
    expect(again.body).toMatchObject({ sha: first, unchanged: true });
    expect(gh.commits).toHaveLength(1);
  });

  it("is refused without the edit permission, or once taken off the list", async () => {
    expect((await call("PUT", "/timelines/inara", { as: ben, body: { doc: doc(), base: null } })).status).toBe(403);
    expect((await call("PUT", "/timelines/inara", { as: [NEW, "newcomer"], body: { doc: doc(), base: null } })).status).toBe(403);
    // Ann reads (the list is now cached), is removed, and saves straight away.
    expect((await call("GET", "/timelines", { as: ann })).status).toBe(200);
    gh.put("content/access.json", access([]));
    expect((await call("PUT", "/timelines/inara", { as: ann, body: { doc: doc(), base: null } })).status).toBe(403);
    expect(gh.commits).toHaveLength(0);
  });

  it("refuses what does not match the schema", async () => {
    for (const bad of [{ ...doc(), surprise: true }, { ...doc(), version: 2 }, { ...doc(), events: [{ id: "x", name: "No start" }] }, "text", null, []]) {
      const r = await call("PUT", "/timelines/inara", { as: ann, body: { doc: bad, base: null } });
      expect(r.status, JSON.stringify(bad).slice(0, 60)).toBe(422);
      expect(r.body.errors[0]).toMatch(/schema/);
    }
    expect(gh.commits).toHaveLength(0);
  });

  describe("a timeline that fails its schema", () => {
    // npm run validate (scripts/validate.mjs) checks the same schema this way: Ajv with every error and the formats.
    const ajv = new Ajv2020({ allErrors: true });
    addFormats(ajv);
    const validate = ajv.compile(timelineSchema);
    const buildSays = (data: unknown) => (validate(data) ? [] : describeSchemaErrors(path, validate.errors));
    const save = (bad: unknown) => call("PUT", "/timelines/inara", { as: ann, body: { doc: bad, base: null } });

    it("gets every schema error, worded as npm run validate words them, and the page's errors", async () => {
      const d = doc();
      const bad = {
        ...d,
        surprise: true,
        events: [{ ...d.events[0], color: "red" }, { ...d.events[1], nope: 1 }, { id: "x", name: "No start" }],
        // calendars.1: a fixed calendar without months fails an if/then rule.
        calendars: [{ ...d.calendars[0], kind: "weekly" }, { ...d.calendars[1], months: undefined }, ...d.calendars.slice(2)],
      };
      const r = await save(bad);
      expect(r.status).toBe(422);
      const build = buildSays(bad);
      expect(build.length).toBeGreaterThan(4);
      expect(r.body.schemaErrors).toEqual(build);
      expect(r.body.schemaErrors).toEqual(
        expect.arrayContaining([
          `${path}: (top level) has an unknown field "surprise"`,
          `${path}: events.0.color must be a colour like #c0392b or #c33`,
          `${path}: events.1 has an unknown field "nope"`,
          `${path}: events.2 must have required property 'start'`,
          `${path}: calendars.1 must have required property 'months'`,
          expect.stringMatching(new RegExp(`^${path}: calendars\\.0\\.kind must be equal to one of the allowed values: \\[`)),
        ]),
      );
      // An if/then failure only repeats the error inside the branch.
      expect(r.body.schemaErrors.join("\n")).not.toMatch(/must match "then" schema|must match "else" schema/);
      expect(r.body.message).toBe(`The timeline doesn't match its schema: ${build[0].slice(path.length + 2)}, and ${build.length - 1} more problems.`);
      // What the page shows (src/main.ts reads `errors`).
      expect(r.body.errors).toEqual([r.body.message]);
      expect(gh.commits).toHaveLength(0);
    });

    it("says \"1 more problem\" for two, and nothing more for one", async () => {
      const one = await save({ ...doc(), surprise: true });
      expect(one.body.message).toBe(`The timeline doesn't match its schema: (top level) has an unknown field "surprise".`);
      expect(one.body.schemaErrors).toEqual([`${path}: (top level) has an unknown field "surprise"`]);
      const two = await save({ ...doc(), surprise: true, other: 1 });
      expect(two.body.message).toBe(`The timeline doesn't match its schema: (top level) has an unknown field "surprise", and 1 more problem.`);
    });

    it(`lists at most ${MAX_SCHEMA_ERRORS} and counts them all in the message`, async () => {
      const d = doc();
      const bad = { ...d, events: Array.from({ length: 250 }, (_, i) => ({ id: `e${i}`, name: "E", start: "920PA", x: i })) };
      const r = await save(bad);
      expect(r.status).toBe(422);
      expect(r.body.schemaErrors).toHaveLength(MAX_SCHEMA_ERRORS);
      expect(r.body.schemaErrors).toEqual(buildSays(bad).slice(0, MAX_SCHEMA_ERRORS));
      expect(r.body.schemaErrors[0]).toBe(`${path}: events.0 has an unknown field "x"`);
      expect(r.body.message).toBe(`The timeline doesn't match its schema: events.0 has an unknown field "x", and 249 more problems.`);
      expect(r.body.errors).toEqual([r.body.message]);
    });

    it("refuses a list over its limit before the schema looks at it, with a short answer", async () => {
      // MAX_EVENTS + 1 events that aren't objects: the schema would list every one.
      const t = Date.now();
      const r = await save({ ...doc(), events: Array(MAX_EVENTS + 1).fill(0) });
      expect(r.status).toBe(422);
      expect(r.body).toEqual({ message: `A timeline holds at most ${MAX_EVENTS} events.`, errors: [`A timeline holds at most ${MAX_EVENTS} events.`] });
      expect(JSON.stringify(r.body).length).toBeLessThan(200);
      expect(Date.now() - t).toBeLessThan(5_000);
      // A list inside an event, and an object with too many fields.
      const tags = await save({ ...doc(), events: [{ ...doc().events[0], tags: Array.from({ length: 101 }, (_, i) => `t${i}`) }] });
      expect(tags.body.message).toBe("events.0.tags has more than 100 entries.");
      expect(tags.body).not.toHaveProperty("schemaErrors");
      const wide: Record<string, unknown> = { ...doc() };
      for (let i = 0; i < 101; i++) wide[`x${i}`] = i;
      expect((await save(wide)).body.message).toBe("The timeline has more than 100 fields.");
      // Lists within their own limits that multiply: 1,100 events of 100 empty info-box rows (340 KB) are 220,000 errors.
      const rows = Array.from({ length: 100 }, () => ({}));
      const nested = await save({ ...doc(), events: Array.from({ length: 1_100 }, () => ({ fields: rows })) });
      expect(nested.body.message).toBe(`A timeline holds at most ${MAX_ENTRIES} list entries and fields in all.`);
      expect(sizeProblem(doc())).toBeNull();
      // A list under a field the schema doesn't know isn't counted: the schema refuses the field without looking inside.
      const unknown = await save({ ...doc(), extra: Array(MAX_EVENTS + 1).fill(0) });
      expect(unknown.body.schemaErrors).toEqual([`${path}: (top level) has an unknown field "extra"`]);
      expect(gh.commits).toHaveLength(0);
    });

    it("still counts every error in a body under the limits", async () => {
      const d = doc();
      const bad = { ...d, events: Array(MAX_EVENTS).fill(0) };
      const r = await save(bad);
      const build = buildSays(bad);
      expect(build.length).toBeGreaterThanOrEqual(MAX_EVENTS);
      expect(r.body.schemaErrors).toEqual(build.slice(0, MAX_SCHEMA_ERRORS));
      expect(r.body.message).toBe(`The timeline doesn't match its schema: ${build[0].slice(path.length + 2)}, and ${build.length - 1} more problems.`);
    });

    it(`cuts a line that quotes a long field name to ${MAX_SCHEMA_LINE} characters`, async () => {
      const long = "k".repeat(1000);
      const r = await save({ ...doc(), [long]: 1 });
      expect(r.body.schemaErrors).toHaveLength(1);
      expect(r.body.schemaErrors[0]).toHaveLength(MAX_SCHEMA_LINE);
      expect(r.body.schemaErrors[0].startsWith(`${path}: (top level) has an unknown field "kkk`)).toBe(true);
      expect(r.body.schemaErrors[0].endsWith("…")).toBe(true);
      expect(r.body.message.length).toBeLessThan(MAX_SCHEMA_LINE + 60);
      expect(r.body.message.endsWith("….")).toBe(true);
    });

    it("leaves schemaErrors out when the schema matched", async () => {
      const r = await save({ ...doc(), defaultCalendar: "nope" });
      expect(r.status).toBe(422);
      expect(r.body).not.toHaveProperty("schemaErrors");
      expect(r.body.errors.length).toBeGreaterThan(0);
    });
  });

  it("refuses what breaks the rules the schema cannot express", async () => {
    const d = doc();
    const cases: [string, TimelineDoc, RegExp][] = [
      ["two events with one id", { ...d, events: [...d.events, d.events[0]] }, /share the id/],
      ["an end before the start", { ...d, events: [{ id: "backwards", name: "Backwards", start: "920PA", end: "910PA" }] }, /ends before it starts/],
      ["a track that does not exist", { ...d, events: [{ id: "lost", name: "Lost", start: "920PA", track: "no-such-track" }] }, /track/],
      ["a default calendar that does not exist", { ...d, defaultCalendar: "nope" }, /./],
      ["a date that cannot be read", { ...d, events: [{ id: "odd", name: "Odd", start: "920XX" }] }, /./],
    ];
    for (const [name, bad, why] of cases) {
      const r = await call("PUT", "/timelines/inara", { as: ann, body: { doc: bad, base: null } });
      expect(r.status, name).toBe(422);
      expect(r.body.errors.join(" "), name).toMatch(why);
    }
    expect(gh.commits).toHaveLength(0);
  });

  it("refuses a timeline under another id, an address that is not a web address, and a calendar built to stall", async () => {
    const d = doc();
    expect((await call("PUT", "/timelines/other", { as: ann, body: { doc: d, base: null } })).body.message).toMatch(/can't be saved as "other"/);
    const js = await call("PUT", "/timelines/inara", { as: ann, body: { doc: { ...d, integrations: { globe: { baseUrl: "javascript:alert(1)" } } }, base: null } });
    expect(js.body.message).toMatch(/globe's address/);
    const huge = await call("PUT", "/timelines/inara", { as: ann, body: { doc: { ...d, calendars: [{ id: "common", name: "Common", kind: "fixed", months: [{ days: 1, repeat: 2_000_000_000 }] }] }, base: null } });
    expect(huge.status).toBe(422);
    expect(huge.body.message).toMatch(/months in a year/);
    const months = [{ id: "one", days: 1, repeat: undefined }, { days: 1, repeat: 999 }];
    const slow = await call("PUT", "/timelines/inara", { as: ann, body: { doc: { ...d, calendars: [{ id: "common", name: "Common", kind: "fixed", months, leap: [{ month: 1, days: 1, rule: "999983" }] }] }, base: null } });
    expect(slow.status).toBe(422);
    expect(slow.body.message).toMatch(/leap rules repeat/);
    const many = await call("PUT", "/timelines/inara", { as: ann, body: { doc: { ...d, calendars: [{ id: "common", name: "Common", kind: "fixed", months, leap: Array.from({ length: 21 }, () => ({ month: 1, days: 1, rule: "4" })) }] }, base: null } });
    expect(many.body.message).toBe("calendars.0.leap has more than 20 entries.");
    expect(gh.commits).toHaveLength(0);
  });
});

describe("deleting a timeline", () => {
  const path = "content/timelines/inara.timeline.json";

  it("needs its own permission and the current version", async () => {
    const sha = gh.put(path, JSON.stringify(doc()));
    expect((await call("DELETE", "/timelines/inara", { as: ann, body: { base: sha } })).status).toBe(403);
    for (const body of [{}, { base: null }, { base: "abc" }]) expect((await call("DELETE", "/timelines/inara", { as: owner, body })).body, JSON.stringify(body)).toEqual({ message: "Bad base." });
    expect((await call("DELETE", "/timelines/inara", { as: owner, body: { base: "0".repeat(40) } })).status).toBe(409);
    expect((await call("DELETE", "/timelines/nowhere", { as: owner, body: { base: sha } })).status).toBe(404);
    expect(gh.files.has(path)).toBe(true);
    expect((await call("DELETE", "/timelines/inara", { as: owner, body: { base: sha } })).status).toBe(200);
    expect(gh.files.has(path)).toBe(false);
    expect(gh.commits).toEqual([expect.objectContaining({ message: "Delete timeline inara", deleted: true, author: { name: "owner", email: `${OWNER}+owner@users.noreply.github.com` } })]);
  });
});

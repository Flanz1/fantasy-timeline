// The Worker's compiled validators must come from the schemas as they are now, and agree with them on the sample.

import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";
import sample from "../content/timelines/inara.timeline.json";
import access from "../content/access.json";
// @ts-expect-error A plain Node script with no types.
import { generateValidators } from "../scripts/build-worker-validators.mjs";
import committed from "../worker/src/generated/validators.js?raw";
import { validateAccess, validateTimeline } from "../worker/src/generated/validators.js";

describe("worker/src/generated/validators.js", () => {
  it("is up to date (run npm run worker:validators after changing a schema)", () => {
    expect(committed.replace(/\r\n/g, "\n") === generateValidators(), "the committed file differs from what the schemas generate").toBe(true);
  });

  it("accepts the sample timeline and the access list", () => {
    expect(validateTimeline(sample), JSON.stringify(validateTimeline.errors)).toBe(true);
    expect(validateAccess(access), JSON.stringify(validateAccess.errors)).toBe(true);
  });

  // What npm run validate (Ajv with ajv-formats) refuses must not get past the API: the deploy would stop on it.
  it("reads addresses as npm run validate does", () => {
    const ajv = new Ajv2020();
    addFormats(ajv);
    const strict = ajv.compile({ type: "string", format: "uri" });
    const withWiki = (baseUrl: string) => ({ ...sample, integrations: { wiki: { type: "quartz", baseUrl } } });
    const good = ["https://wiki.garmeley.com", "http://localhost:8080/a%20b/?q=1#x", "https://[::1]/", "https://xn--uhuri-m3a.example/"];
    const bad = ["https://wiki.example.com/my wiki", "https://wiki.example.com/žuhuri", "https://x.com/{a}", "https://x.com/[a]", "https://x.com/%zz", "wiki.example.com"];
    for (const [list, ok] of [[good, true], [bad, false]] as const) {
      for (const url of list) expect([strict(url), validateTimeline(withWiki(url))], url).toEqual([ok, ok]);
    }
  });

  it("refuses what the schemas refuse", () => {
    expect(validateTimeline({ ...sample, id: "Not A Slug" })).toBe(false);
    expect(validateAccess({ users: [{ id: 1, login: "ann", permissions: ["everything"] }] })).toBe(false);
    const withCal = (cal: Record<string, unknown>) => ({ ...sample, calendars: [sample.calendars[0], cal] });
    expect(validateTimeline(withCal({ id: "l", name: "L", kind: "lunar", epoch: "1PA", lunation: 0.5, monthsPerYear: 12 }))).toBe(false);
    expect(validateTimeline(withCal({ id: "l", name: "L", kind: "lunar", epoch: "1PA", lunation: 1, monthsPerYear: 12 }))).toBe(true);
    expect(validateTimeline(withCal({ id: "o", name: "O", kind: "observed", epoch: "1PA", nominalYearDays: 0.5 }))).toBe(false);
    expect(validateTimeline(withCal({ id: "o", name: "O", kind: "observed", epoch: "1PA", nominalYearDays: 1 }))).toBe(true);
  });
});

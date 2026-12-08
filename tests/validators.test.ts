// The Worker's compiled validators must come from the schemas as they are now, and agree with them on the sample.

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

  it("refuses what the schemas refuse", () => {
    expect(validateTimeline({ ...sample, id: "Not A Slug" })).toBe(false);
    expect(validateAccess({ users: [{ id: 1, login: "ann", permissions: ["everything"] }] })).toBe(false);
  });
});

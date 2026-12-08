/**
 * The timeline API's request handling (worker/src/http.ts, through the router in worker/src/handler.ts): where a
 * sign-in may send a session back to, CORS, bodies that are too big or not JSON, the body an error answers with, and
 * what an unexpected error logs. Setup: tests/worker-harness.ts.
 */
import { describe, expect, it, vi } from "vitest";
import { MAX_TIMELINE_BODY, handle, returnAllowed } from "../worker/src/handler";
import { logError } from "../worker/src/http";
import { HttpError } from "../worker/src/types";
import { ANN, API, SITE, ann, call, doc, env, keyPem, logged, tokenFor, useTimelineApi } from "./worker-harness";

useTimelineApi();

describe("sign-in", () => {
  it("only returns to the site itself", () => {
    expect(returnAllowed(SITE, env)).toBe(true);
    expect(returnAllowed(`${SITE}v/inara/?t=x`, env)).toBe(true);
    for (const bad of ["https://timeline.example.evil.test/", "https://evil.test/", "http://timeline.example/", "https://user@timeline.example/", "javascript:alert(1)", "", `${SITE}\n`]) expect(returnAllowed(bad, env), bad).toBe(false);
    expect(returnAllowed("https://pages.example/timeline-other/", { ...env, SITE_URLS: "https://pages.example/timeline" })).toBe(false);
  });
});

describe("sessions", () => {
  it("logs an unexpected error by its name only, and answers 500", async () => {
    env.APP_PRIVATE_KEY = await keyPem;
    const token = await tokenFor(ANN, "ann");
    const up = async () => {
      throw new RangeError(`upstream exploded at https://api.github.com/?token=${token}`);
    };
    const r = await handle(new Request(`${API}/timelines`, { headers: { Authorization: `Bearer ${token}` } }), env, up);
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ message: "The timeline API hit an unexpected error." });
    expect(logged.mock.calls).toEqual([["timeline API: unexpected error:", "RangeError"]]);
    const args = logged.mock.calls[0].map(String).join(" ");
    // Not the message or the stack (either can carry a URL or a token), the request, or a secret.
    for (const secret of ["upstream exploded", "api.github.com", "    at ", token, env.SESSION_KEY, `${API}/timelines`, "Bearer"]) expect(args).not.toContain(secret);
  });

  it("logs something thrown that isn't an Error by its type, and the whole error only with TIMELINE_API_DEBUG", () => {
    logError("somewhere", "a secret string");
    logError("elsewhere", undefined);
    expect(logged.mock.calls).toEqual([
      ["timeline API: somewhere:", "string"],
      ["timeline API: elsewhere:", "undefined"],
    ]);
    logged.mockClear();
    vi.stubEnv("TIMELINE_API_DEBUG", "1");
    const e = new TypeError("the whole story");
    logError("debugging", e);
    expect(logged.mock.calls).toEqual([["timeline API: debugging:", "TypeError"], [e]]);
  });

  it("answers an HttpError with its own message, even when its extra fields name one", async () => {
    env.APP_PRIVATE_KEY = await keyPem;
    const up = async () => {
      throw new HttpError(409, "The real message.", { message: "Not this one.", conflict: true });
    };
    const r = await handle(new Request(`${API}/timelines`, { headers: { Authorization: `Bearer ${await tokenFor(ANN, "ann")}` } }), env, up);
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ message: "The real message.", conflict: true });
    expect(logged).not.toHaveBeenCalled();
  });

  it("answers only the site's own pages across origins", async () => {
    const ok = await call("GET", "/session", { as: ann, headers: { Origin: "https://timeline.example" } });
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe("https://timeline.example");
    const other = await call("GET", "/session", { as: ann, headers: { Origin: "https://evil.test" } });
    expect(other.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const pre = await call("OPTIONS", "/timelines/inara", { headers: { Origin: "https://timeline.example" } });
    expect(pre.status).toBe(204);
    expect(pre.headers.get("Access-Control-Allow-Methods")).toContain("PUT");
  });
});

describe("saving a timeline", () => {
  it("refuses a body that is too big or is not JSON", async () => {
    const big = await call("PUT", "/timelines/inara", { as: ann, body: JSON.stringify({ doc: doc({ description: "x".repeat(MAX_TIMELINE_BODY) }), base: null }) });
    expect(big.status).toBe(413);
    expect((await call("PUT", "/timelines/inara", { as: ann, body: "{not json" })).status).toBe(400);
    expect((await call("PUT", "/timelines/inara", { as: ann, body: { doc: doc(), base: "main" } })).status).toBe(400);
  });
});

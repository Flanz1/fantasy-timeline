/**
 * Timeline API rate limits (worker/src/ratelimit.ts): sign-in first, the rest of the API at 900 a minute, and a
 * sign-in over the limit sent back to the site. Setup: tests/worker-harness.ts.
 */
import { describe, expect, it } from "vitest";
import { SITE, call, gh, useTimelineApi } from "./worker-harness";

useTimelineApi();

describe("rate limits", () => {
  it("slow down the sign-in endpoints first", async () => {
    const hit = () => call("GET", "/auth/login", { headers: { "CF-Connecting-IP": "203.0.113.9" } });
    for (let i = 0; i < 20; i++) expect((await hit()).status).toBe(400);
    const over = await hit();
    expect(over.status).toBe(429);
    expect(over.headers.get("Retry-After")).toBe("60");
    expect((await call("GET", "/", { headers: { "CF-Connecting-IP": "203.0.113.9" } })).status).toBe(200);
  });

  it("allow 900 requests a minute on the rest of the API, counted apart from sign-in", async () => {
    const ip = { "CF-Connecting-IP": "203.0.113.11" };
    for (let i = 0; i < 900; i++) {
      const r = await call("GET", "/", { headers: ip });
      if (r.status !== 200) expect.fail(`request ${i + 1} got ${r.status}`);
    }
    const over = await call("GET", "/", { headers: ip });
    expect(over.status).toBe(429);
    expect(over.headers.get("Retry-After")).toBe("60");
    expect(over.body).toEqual({ message: "Too many requests. Wait a minute and try again." });
    // Sign-in has its own count, and another address its own.
    expect((await call("GET", `/auth/login?return=${encodeURIComponent(SITE)}&nonce=${"n".repeat(24)}`, { headers: ip })).status).toBe(302);
    expect((await call("GET", "/", { headers: { "CF-Connecting-IP": "203.0.113.12" } })).status).toBe(200);
  });

  it("send a sign-in over the limit back to the site when its address is known", async () => {
    const ip = { "CF-Connecting-IP": "203.0.113.10" };
    const nonce = "n".repeat(24);
    const login = `/auth/login?return=${encodeURIComponent(`${SITE}?t=inara`)}&nonce=${nonce}`;
    let state = "";
    for (let i = 0; i < 20; i++) {
      const r = await call("GET", login, { headers: ip });
      expect(r.status).toBe(302);
      state = new URL(r.headers.get("Location")!).searchParams.get("state")!;
    }
    const tooMany = `#signin-error=${encodeURIComponent("Too many sign-in attempts. Wait a minute and try again.")}`;
    const over = await call("GET", login, { headers: ip });
    expect(over.status).toBe(302);
    expect(over.headers.get("Location")).toBe(`${SITE}?t=inara${tooMany}&nonce=${nonce}`);
    expect(over.headers.get("Retry-After")).toBe("60");
    const cb = await call("GET", `/auth/callback?state=${encodeURIComponent(state)}&code=good`, { headers: ip });
    expect(cb.headers.get("Location")).toBe(`${SITE}?t=inara${tooMany}&nonce=${nonce}`);
    // Unknown or foreign return address, or a state not signed here: the plain 429.
    for (const path of [`/auth/login?return=${encodeURIComponent("https://evil.test/")}&nonce=${nonce}`, "/auth/callback?state=abc", "/auth/login"]) {
      const r = await call("GET", path, { headers: ip });
      expect(r.status, path).toBe(429);
      expect(r.headers.get("Location"), path).toBeNull();
    }
    expect(gh.calls).toEqual([]);
  });
});

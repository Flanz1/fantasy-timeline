/**
 * Timeline API sign-in and renewal (worker/src/auth.ts) and session tokens (worker/src/session.ts): the GitHub round
 * trip, where a sign-in may return to, why one fails, remembered sessions and their renewal, and forged, expired or
 * missing tokens. Setup: tests/worker-harness.ts.
 */
import { describe, expect, it } from "vitest";
import { sign } from "../worker/src/crypto";
import { handle, type Session } from "../worker/src/handler";
import { ANN, API, BEN, OWNER, REPO, SITE, call, doc, env, gh, logged, owner, tokenFor, useTimelineApi } from "./worker-harness";

useTimelineApi();

describe("sign-in", () => {
  const nonce = "n".repeat(24);

  it("refuses a link that names another site, and sends one without a tab value back to the site", async () => {
    const other = await call("GET", `/auth/login?return=${encodeURIComponent("https://evil.test/")}&nonce=${nonce}`);
    expect(other.status).toBe(400);
    expect(other.headers.get("Content-Type")).toMatch(/^text\/plain/);
    expect(other.headers.get("Location")).toBeNull();
    // No tab value: back to the page, which ignores an error that doesn't carry its own value.
    for (const bad of ["", "&nonce=short", `&nonce=${"!".repeat(20)}`]) {
      const r = await call("GET", `/auth/login?return=${encodeURIComponent(`${SITE}?t=inara#x`)}${bad}`);
      expect(r.status, bad).toBe(302);
      expect(r.headers.get("Location"), bad).toBe(`${SITE}?t=inara#signin-error=${encodeURIComponent("This sign-in didn't start on the timeline page. Sign in again.")}&nonce=`);
    }
  });

  async function signIn(code: string | null, remember = false): Promise<URL> {
    const login = await call("GET", `/auth/login?return=${encodeURIComponent(`${SITE}?t=inara`)}&nonce=${nonce}${remember ? "&remember=1" : ""}`);
    expect(login.status).toBe(302);
    const to = new URL(login.headers.get("Location")!);
    expect(to.origin + to.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(to.searchParams.get("client_id")).toBe("client");
    expect(to.searchParams.get("redirect_uri")).toBe(`${API}/auth/callback`);
    const back = await call("GET", `/auth/callback?state=${encodeURIComponent(to.searchParams.get("state")!)}${code ? `&code=${code}` : ""}`);
    expect(back.status).toBe(302);
    return new URL(back.headers.get("Location")!);
  }

  it("hands the page a session that the API then accepts", async () => {
    gh.codes.set("good", ANN);
    const at = await signIn("good");
    expect(at.origin + at.pathname + at.search).toBe(`${SITE}?t=inara`);
    const m = /^#session=([^&]+)&nonce=(.+)$/.exec(at.hash)!;
    expect(m[2]).toBe(nonce);
    const me = await call("GET", "/session", { token: m[1] });
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ id: ANN, login: "ann", owner: false, permissions: ["edit"], repo: REPO, branch: "master" });
  });

  it("says why when GitHub does not confirm, and keeps the tab value", async () => {
    expect((await signIn(null)).hash).toBe(`#signin-error=${encodeURIComponent("GitHub sign-in was cancelled.")}&nonce=${nonce}`);
    expect((await signIn("wrong")).hash).toContain("#signin-error=");
  });

  it("refuses a made-up state, and sends an expired one back to the site", async () => {
    expect((await call("GET", "/auth/callback?state=abc&code=good")).status).toBe(400);
    const forged = await sign({ r: SITE, c: nonce, exp: Math.floor(Date.now() / 1000) + 600 }, "x".repeat(40));
    expect((await call("GET", `/auth/callback?state=${forged}&code=good`)).status).toBe(400);
    // Signed here but naming somewhere else (SITE_URLS changed since): never followed.
    const elsewhere = await sign({ r: "https://evil.test/", c: nonce, exp: Math.floor(Date.now() / 1000) - 1 }, env.SESSION_KEY);
    expect((await call("GET", `/auth/callback?state=${elsewhere}&code=good`)).status).toBe(400);
    gh.codes.set("good", ANN);
    const old = await sign({ r: `${SITE}?t=inara`, c: nonce, exp: Math.floor(Date.now() / 1000) - 1 }, env.SESSION_KEY);
    const r = await call("GET", `/auth/callback?state=${old}&code=good`);
    expect(r.status).toBe(302);
    expect(r.headers.get("Location")).toBe(`${SITE}?t=inara#signin-error=${encodeURIComponent("The sign-in took too long. Sign in again.")}&nonce=${nonce}`);
    expect(gh.calls).toEqual([]);
  });

  it("sends the API version and its name with every GitHub API request, the sign-in's too", async () => {
    const seen: [string, Headers][] = [];
    const fetch = gh.fetch;
    gh.codes.set("good", ANN);
    const login = await call("GET", `/auth/login?return=${encodeURIComponent(SITE)}&nonce=${nonce}`);
    const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
    const up = (url: string, init?: RequestInit) => {
      seen.push([url, new Headers(init?.headers)]);
      return fetch(url, init);
    };
    const back = await handle(new Request(`${API}/auth/callback?state=${encodeURIComponent(state)}&code=good`), env, up);
    const token = /#session=([^&]+)/.exec(back.headers.get("Location")!)![1];
    await handle(new Request(`${API}/timelines/inara`, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ doc: doc(), base: null }) }), env, up);
    const api = seen.filter(([url]) => url.startsWith("https://api.github.com/"));
    expect(api.map(([url]) => new URL(url).pathname)).toEqual(expect.arrayContaining(["/user", `/repos/${REPO}/installation`, "/app/installations/7/access_tokens", `/repos/${REPO}/contents/content/timelines/inara.timeline.json`]));
    for (const [url, h] of api) {
      expect(h.get("X-GitHub-Api-Version"), url).toBe("2022-11-28");
      expect(h.get("User-Agent"), url).toBe("fantasy-timeline-api");
      expect(h.get("Accept"), url).toBe("application/vnd.github+json");
      expect(h.get("Authorization"), url).toMatch(/^Bearer \S+$/);
    }
  });

  it("sends the person back when GitHub can't be reached, and logs only the error", async () => {
    const fetch = gh.fetch;
    let failAt = "/login/oauth/access_token";
    gh.codes.set("good", ANN);
    const up = async (url: string, init?: RequestInit) => {
      if (new URL(url).pathname === failAt) throw new TypeError("network connection lost");
      return fetch(url, init);
    };
    for (const where of ["/login/oauth/access_token", "/user"]) {
      failAt = where;
      const login = await call("GET", `/auth/login?return=${encodeURIComponent(SITE)}&nonce=${nonce}`);
      const state = new URL(login.headers.get("Location")!).searchParams.get("state")!;
      const r = await handle(new Request(`${API}/auth/callback?state=${encodeURIComponent(state)}&code=good`), env, up);
      expect(r.status, where).toBe(302);
      expect(r.headers.get("Location"), where).toBe(`${SITE}#signin-error=${encodeURIComponent("Couldn't reach GitHub to finish the sign-in. Try again.")}&nonce=${nonce}`);
    }
    expect(logged.mock.calls).toEqual([
      ["timeline API: sign-in couldn't reach GitHub:", "TypeError"],
      ["timeline API: sign-in couldn't reach GitHub:", "TypeError"],
    ]);
    const args = logged.mock.calls.flat().map(String).join(" ");
    // The error's name only: its message can name a URL.
    expect(args).not.toContain("network connection lost");
    // Not the code, the client secret, the person's GitHub token (the mock's is "user-<id>") or the signing key.
    for (const secret of ["good", env.APP_CLIENT_SECRET, `user-${ANN}`, env.SESSION_KEY]) expect(args).not.toContain(secret);
  });

  it("renews a remembered session for 30 days and a tab-only one for 12 hours, keeping each kind", async () => {
    const payload = (token: string) => JSON.parse(atob(token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))) as Session;
    const now = () => Math.floor(Date.now() / 1000);
    gh.codes.set("good", ANN);
    const long = /^#session=([^&]+)/.exec((await signIn("good", true)).hash)![1];
    const renewed = await call("POST", "/session/refresh", { token: long });
    expect(renewed.body.exp).toBeGreaterThan(now() + 29 * 86400);
    expect(payload(renewed.body.session)).toMatchObject({ id: ANN, login: "ann", m: 1, exp: renewed.body.exp });
    expect((await call("GET", "/session", { token: renewed.body.session })).status).toBe(200);
    // A tab-only session an hour from its end gets 12 hours from now, and still no tick.
    const short = await tokenFor(ANN, "ann", { exp: now() + 3600 });
    const again = await call("POST", "/session/refresh", { token: short });
    expect(again.status).toBe(200);
    expect(again.body.session).not.toBe(short);
    expect(again.body.exp).toBeGreaterThanOrEqual(now() + 12 * 3600 - 5);
    expect(again.body.exp).toBeLessThanOrEqual(now() + 12 * 3600);
    const p = payload(again.body.session);
    expect(p).toEqual({ id: ANN, login: "ann", exp: again.body.exp });
    expect((await call("GET", "/session", { token: again.body.session })).status).toBe(200);
    // An expired session isn't renewed.
    expect((await call("POST", "/session/refresh", { token: await tokenFor(ANN, "ann", { exp: now() - 5 }) })).status).toBe(401);
    expect((await call("POST", "/session/refresh", { token: await tokenFor(ANN, "ann", { m: 1, exp: now() - 5 }) })).status).toBe(401);
  });
});

describe("sessions", () => {
  it("needs one for everything but the hello", async () => {
    expect((await call("GET", "/")).status).toBe(200);
    for (const [method, path] of [["GET", "/session"], ["GET", "/timelines"], ["GET", "/timelines/inara"], ["PUT", "/timelines/inara"], ["DELETE", "/timelines/inara"], ["GET", "/access"], ["PUT", "/access"], ["GET", "/waiting"], ["GET", "/users/ann"]])
      expect((await call(method, path, { body: method === "GET" ? undefined : {} })).status, `${method} ${path}`).toBe(401);
  });

  it("refuses a session that expired, was tampered with or was signed with another key", async () => {
    expect((await call("GET", "/session", { token: await tokenFor(ANN, "ann", { exp: Math.floor(Date.now() / 1000) - 5 }) })).status).toBe(401);
    const good = await tokenFor(BEN, "ben");
    const forged = `${btoa(JSON.stringify({ id: OWNER, login: "owner", exp: 9e9 })).replace(/=+$/, "")}.${good.split(".")[1]}`;
    expect((await call("GET", "/session", { token: forged })).status).toBe(401);
    expect((await call("GET", "/session", { token: await sign({ id: OWNER, login: "owner", exp: 9e9 }, "x".repeat(40)) })).status).toBe(401);
  });

  it("won't run without a proper signing key", async () => {
    env.SESSION_KEY = "short";
    expect((await call("GET", "/session", { as: owner })).status).toBe(500);
  });
});

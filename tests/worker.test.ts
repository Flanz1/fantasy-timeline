// The timeline API (worker/src/handler.ts), run in Node against an in-memory GitHub: sign-in, sessions, who may do
// what, and what a save must pass before it reaches the repository.

import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import sample from "../content/timelines/inara.timeline.json";
import timelineSchema from "../schema/timeline.schema.json";
import type { AccessFile, Permission } from "../src/core/access";
import { describeSchemaErrors } from "../src/core/schema-errors.js";
import type { TimelineDoc } from "../src/core/types";
import { MAX_ENTRIES, MAX_EVENTS, MAX_SCHEMA_ERRORS, MAX_SCHEMA_LINE, sizeProblem } from "../worker/src/check";
import { sign } from "../worker/src/crypto";
import { MAX_TIMELINE_BODY, handle, resetCaches, returnAllowed, type Env, type KV, type Session } from "../worker/src/handler";
import { logError } from "../worker/src/http";
import { resetRateLimits } from "../worker/src/ratelimit";
import { HttpError } from "../worker/src/types";
import { MockGitHub } from "./mock-github";

const REPO = "someone/timelines";
const SITE = "https://timeline.example/";
const API = "https://api.example";
const OWNER = 1;
const ANN = 2;
const BEN = 3;
const CAT = 4;
const NEW = 5;

class MemoryKV implements KV {
  readonly data = new Map<string, { value: string; metadata?: unknown }>();
  async get(key: string) {
    return this.data.get(key)?.value ?? null;
  }
  async put(key: string, value: string, opts?: { metadata?: unknown }) {
    this.data.set(key, { value, metadata: opts?.metadata });
  }
  async delete(key: string) {
    this.data.delete(key);
  }
  async list(opts?: { prefix?: string }) {
    return { keys: [...this.data].filter(([k]) => k.startsWith(opts?.prefix ?? "")).map(([name, v]) => ({ name, metadata: v.metadata })) };
  }
}

let gh: MockGitHub;
let waiting: MemoryKV;
let env: Env;
let logged: MockInstance<typeof console.error>;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const doc = (over: Partial<TimelineDoc> = {}): TimelineDoc => ({ ...(structuredClone(sample) as unknown as TimelineDoc), ...over });
const access = (users: [number, string, Permission[]][]): string => JSON.stringify({ users: users.map(([id, login, permissions]) => ({ id, login, permissions })) } satisfies AccessFile);

beforeEach(() => {
  resetCaches();
  resetRateLimits();
  gh = new MockGitHub(REPO);
  gh.accounts.push({ id: OWNER, login: "owner" }, { id: ANN, login: "ann" }, { id: BEN, login: "ben" }, { id: CAT, login: "cat" }, { id: NEW, login: "newcomer" }, { id: 90, login: "some-org", type: "Organization" });
  gh.put("content/access.json", access([[ANN, "ann", ["edit"]], [BEN, "ben", []], [CAT, "cat", ["edit", "users"]]]));
  waiting = new MemoryKV();
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  env = { REPO, BRANCH: "master", OWNER_ID: String(OWNER), SITE_URLS: SITE, APP_ID: "123", APP_PRIVATE_KEY: "unused", APP_CLIENT_ID: "client", APP_CLIENT_SECRET: "secret", SESSION_KEY: "k".repeat(40), WAITING: waiting };
});

// The App's JWT needs a real RSA key; one is made once for the whole file.
const keyPem = (async () => {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----`;
})();

const tokenFor = (id: number, login: string, over: Partial<Session> = {}) => sign({ id, login, exp: Math.floor(Date.now() / 1000) + 3600, ...over }, env.SESSION_KEY);

async function call(method: string, path: string, opts: { as?: [number, string]; token?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<{ status: number; body: any; headers: Headers }> {
  env.APP_PRIVATE_KEY = await keyPem;
  const token = opts.token ?? (opts.as ? await tokenFor(...opts.as) : undefined);
  const r = await handle(
    new Request(`${API}${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}), ...opts.headers },
      body: opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body),
    }),
    env,
    gh.fetch,
  );
  const raw = await r.text();
  let body: unknown = raw;
  try {
    body = JSON.parse(raw);
  } catch {
    // Plain text (the hello, the sign-in refusals) stays as it is.
  }
  return { status: r.status, body, headers: r.headers };
}

const owner: [number, string] = [OWNER, "owner"];
const ann: [number, string] = [ANN, "ann"];
const ben: [number, string] = [BEN, "ben"];
const cat: [number, string] = [CAT, "cat"];

describe("sign-in", () => {
  const nonce = "n".repeat(24);

  it("only returns to the site itself", () => {
    expect(returnAllowed(SITE, env)).toBe(true);
    expect(returnAllowed(`${SITE}v/inara/?t=x`, env)).toBe(true);
    for (const bad of ["https://timeline.example.evil.test/", "https://evil.test/", "http://timeline.example/", "https://user@timeline.example/", "javascript:alert(1)", "", `${SITE}\n`]) expect(returnAllowed(bad, env), bad).toBe(false);
    expect(returnAllowed("https://pages.example/timeline-other/", { ...env, SITE_URLS: "https://pages.example/timeline" })).toBe(false);
  });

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

  it("gives the owner everything without being listed", async () => {
    expect((await call("GET", "/session", { as: owner })).body).toMatchObject({ owner: true, permissions: ["edit", "delete", "users"] });
  });

  it("puts someone who is not listed on the waiting list, once, and only from the sign-in check", async () => {
    const r = await call("GET", "/timelines", { as: [NEW, "newcomer"] });
    expect(r.status).toBe(403);
    expect(waiting.data.size).toBe(0);
    const s = await call("GET", "/session", { as: [NEW, "newcomer"] });
    expect(s.status).toBe(403);
    expect(s.body).toMatchObject({ notListed: true, login: "newcomer" });
    await call("GET", "/session", { as: [NEW, "newcomer"] });
    expect([...waiting.data.keys()]).toEqual([`w:${NEW}`]);
    const list = await call("GET", "/waiting", { as: cat });
    expect(list.body).toEqual([expect.objectContaining({ id: NEW, login: "newcomer" })]);
    expect((await call("GET", "/waiting", { as: ann })).status).toBe(403);
    expect((await call("DELETE", `/waiting/${NEW}`, { as: cat })).status).toBe(204);
    expect(waiting.data.size).toBe(0);
  });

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

  it("won't run without a proper signing key", async () => {
    env.SESSION_KEY = "short";
    expect((await call("GET", "/session", { as: owner })).status).toBe(500);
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
      expect(sizeProblem(sample)).toBeNull();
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

  it("refuses a body that is too big or is not JSON", async () => {
    const big = await call("PUT", "/timelines/inara", { as: ann, body: JSON.stringify({ doc: doc({ description: "x".repeat(MAX_TIMELINE_BODY) }), base: null }) });
    expect(big.status).toBe(413);
    expect((await call("PUT", "/timelines/inara", { as: ann, body: "{not json" })).status).toBe(400);
    expect((await call("PUT", "/timelines/inara", { as: ann, body: { doc: doc(), base: "main" } })).status).toBe(400);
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

describe("the people list", () => {
  const sha = () => gh.files.get("content/access.json")!.sha;
  const listed = () => (JSON.parse(gh.text("content/access.json")!) as AccessFile).users;
  const current = () => listed().map((u) => ({ id: u.id, permissions: u.permissions }));

  it("is shown only to those who manage people", async () => {
    expect((await call("GET", "/access", { as: ann })).status).toBe(403);
    const r = await call("GET", "/access", { as: cat });
    expect(r.body).toMatchObject({ sha: sha(), owner: OWNER });
    expect(r.body.users).toHaveLength(3);
  });

  it("adds someone under the name GitHub has for their id, and takes them off the waiting list", async () => {
    await call("GET", "/session", { as: [NEW, "newcomer"] });
    expect(waiting.data.size).toBe(1);
    const r = await call("PUT", "/access", { as: cat, body: { users: [...current(), { id: NEW, login: "owner", permissions: ["edit"] }], base: sha() } });
    expect(r.status).toBe(200);
    expect(listed().at(-1)).toMatchObject({ id: NEW, login: "newcomer", permissions: ["edit"], addedBy: "cat" });
    expect(listed().at(-1)!.added).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(listed()[0]).toEqual({ id: ANN, login: "ann", permissions: ["edit"] });
    expect(waiting.data.size).toBe(0);
    expect(gh.commits[0]).toMatchObject({ path: "content/access.json", author: { name: "cat" } });
    // The newcomer can save at once.
    expect((await call("PUT", "/timelines/inara", { as: [NEW, "newcomer"], body: { doc: doc(), base: null } })).status).toBe(201);
  });

  it("lets a manager hand out only what they hold, and never touch themselves or the owner", async () => {
    const put = (users: unknown[], as = cat) => call("PUT", "/access", { as, body: { users, base: sha() } });
    const withBen = (permissions: string[]) => current().map((u) => (u.id === BEN ? { ...u, permissions } : u));
    expect((await put(withBen(["delete"]))).status).toBe(403);
    expect((await put(current().map((u) => (u.id === CAT ? { ...u, permissions: ["edit", "users", "delete"] } : u)))).status).toBe(403);
    expect((await put(current().filter((u) => u.id !== CAT))).status).toBe(403);
    expect((await put([...current(), { id: OWNER, permissions: [] }])).status).toBe(403);
    expect((await put(withBen(["edit"]), ann)).status).toBe(403);
    expect(gh.commits).toHaveLength(0);
    expect((await put(withBen(["edit"]))).status).toBe(200);
    expect((await put(current().filter((u) => u.id !== BEN))).status).toBe(200);
    // Saving the list as it is writes nothing.
    const commits = gh.commits.length;
    expect((await put(current(), owner)).body).toMatchObject({ unchanged: true });
    expect(gh.commits).toHaveLength(commits);
    // Someone who holds a permission Cat lacks is out of her reach altogether.
    expect((await put(current().filter((u) => u.id !== ANN))).status).toBe(200);
    expect((await put([...current(), { id: ANN, permissions: ["edit", "delete"] }], owner)).status).toBe(200);
    expect((await put(current().filter((u) => u.id !== ANN))).status).toBe(403);
  });

  it("refuses a list that would not match its schema, with every schema error", async () => {
    // An entry already in the file carries a field the schema doesn't know; the API keeps it as it was.
    gh.put("content/access.json", JSON.stringify({ users: [{ id: ANN, login: "ann", permissions: ["edit"], nickname: "Annie" }, { id: BEN, login: "ben", permissions: [] }] }));
    const r = await call("PUT", "/access", { as: owner, body: { users: [{ id: ANN, permissions: ["edit"] }, { id: BEN, permissions: ["edit"] }], base: sha() } });
    expect(r.status).toBe(422);
    expect(r.body).toEqual({
      message: `The people list doesn't match its schema: users.0 has an unknown field "nickname".`,
      schemaErrors: [`content/access.json: users.0 has an unknown field "nickname"`],
    });
    expect(gh.commits).toHaveLength(0);
  });

  it("refuses a stale list, a doubled person, a made-up permission or an account that does not exist", async () => {
    const put = (users: unknown[], base: string | null = sha()) => call("PUT", "/access", { as: owner, body: { users, base } });
    expect((await put(current(), "f".repeat(40))).status).toBe(409);
    expect((await put([...current(), current()[0]])).status).toBe(403);
    expect((await put([{ id: ANN, permissions: ["admin"] }])).status).toBe(403);
    expect((await put([{ id: 4242, permissions: [] }])).status).toBe(422);
    expect((await put([{ id: 90, permissions: [] }])).status).toBe(422);
    expect((await put("everyone" as unknown as unknown[])).status).toBe(400);
    for (const bad of ["abc", "F".repeat(40), "f".repeat(41), 42]) {
      const r = await call("PUT", "/access", { as: owner, body: { users: current(), base: bad } });
      expect(r.status, String(bad)).toBe(400);
      expect(r.body.message).toBe("Bad base.");
    }
    expect(gh.commits).toHaveLength(0);
  });

  it("looks an account up by username", async () => {
    expect((await call("GET", "/users/Newcomer", { as: cat })).body).toEqual({ id: NEW, login: "newcomer" });
    expect((await call("GET", "/users/nobody", { as: cat })).status).toBe(404);
    expect((await call("GET", "/users/some-org", { as: cat })).status).toBe(400);
    expect((await call("GET", "/users/newcomer", { as: ann })).status).toBe(403);
  });
});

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

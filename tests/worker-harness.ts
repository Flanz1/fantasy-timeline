/**
 * What the timeline API tests (tests/worker-*.test.ts) share: the real Worker handler (worker/src/handler.ts) run in
 * Node against the in-memory GitHub in tests/mock-github.ts, the people on its access list, an in-memory waiting list,
 * and helpers that sign sessions and call the API.
 *
 * A test file calls `useTimelineApi()` once at its top. Before each test that resets the Worker's caches and rate
 * limits, makes a fresh repository (`gh`), waiting list (`waiting`) and `env`, and silences console.error into
 * `logged`; after each it restores the mocks and stubbed environment variables. `gh`, `waiting`, `env` and `logged`
 * are live bindings: read them inside a test, never at a file's top level.
 */
import { afterEach, beforeEach, vi, type MockInstance } from "vitest";
import sample from "../content/timelines/inara.timeline.json";
import type { AccessFile, Permission } from "../src/core/access";
import type { TimelineDoc } from "../src/core/types";
import { sign } from "../worker/src/crypto";
import { handle, resetCaches, type Env, type KV, type Session } from "../worker/src/handler";
import { resetRateLimits } from "../worker/src/ratelimit";
import { MockGitHub } from "./mock-github";

export const REPO = "someone/timelines";
export const SITE = "https://timeline.example/";
export const API = "https://api.example";
export const OWNER = 1;
export const ANN = 2;
export const BEN = 3;
export const CAT = 4;
export const NEW = 5;

export class MemoryKV implements KV {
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

export let gh: MockGitHub;
export let waiting: MemoryKV;
export let env: Env;
export let logged: MockInstance<typeof console.error>;

export const doc = (over: Partial<TimelineDoc> = {}): TimelineDoc => ({ ...(structuredClone(sample) as unknown as TimelineDoc), ...over });
export const access = (users: [number, string, Permission[]][]): string => JSON.stringify({ users: users.map(([id, login, permissions]) => ({ id, login, permissions })) } satisfies AccessFile);

/** A fresh repository, waiting list and Env before each test of the calling file, with console.error silenced into `logged`. */
export function useTimelineApi(): void {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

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
}

// The App's JWT needs a real RSA key; one is made once for each test file.
export const keyPem = (async () => {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----`;
})();

export const tokenFor = (id: number, login: string, over: Partial<Session> = {}) => sign({ id, login, exp: Math.floor(Date.now() / 1000) + 3600, ...over }, env.SESSION_KEY);

/** One request to the API, as `as` (or with `token`); the body comes back parsed when it is JSON. */
// The tests read whatever the API answered (body.message, body.schemaErrors, …) without a type for every route.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function call(method: string, path: string, opts: { as?: [number, string]; token?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<{ status: number; body: any; headers: Headers }> {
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

export const owner: [number, string] = [OWNER, "owner"];
export const ann: [number, string] = [ANN, "ann"];
export const ben: [number, string] = [BEN, "ben"];
export const cat: [number, string] = [CAT, "cat"];

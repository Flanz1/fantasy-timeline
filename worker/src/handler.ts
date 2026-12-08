/**
 * The timeline API: a Cloudflare Worker that is the only thing allowed to write timelines to the repository.
 * It works the way the globe editor's admin API does (Flanz1/world-globe-embed, worker/). `returnAllowed`, `corsHeaders`, `authCallback` and
 * `refreshSession` are hand-kept copies of the globe's (each is marked where it starts):
 *
 * - People sign in with GitHub (the GitHub App's user authorization). The API learns their account id and login,
 *   then hands the page a session token signed with SESSION_KEY. The person's GitHub token is never kept.
 * - Who may do what is content/access.json in the repository (src/core/access.ts); the repository owner
 *   (OWNER_ID) may always do everything.
 * - A save is one request: the API checks the person's permissions, checks the timeline against its schema and the
 *   rules in src/core/model.ts (check.ts), and commits it as the site's GitHub App, credited to the person.
 *
 * `handle` takes the upstream fetch as an argument so tests can point it at an in-memory GitHub.
 */
import { ACCESS_PATH, PERMISSIONS, SLUG, TIMELINES_DIR, can, checkAccessChange, permissionsOf, timelineIdOf, timelinePath, type AccessFile, type AccessRequest, type AccessUser, type Actor, type Permission } from "../../src/core/access";
import { schemaError, timelineProblems } from "./check";
import { appJwt, nonce, sign, verify } from "./crypto";
import { validateAccess } from "./generated/validators.js";
import { rateLimited, type RateLimiter } from "./ratelimit";

export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number; metadata?: unknown }): Promise<void>;
  delete(key: string): Promise<void>;
  list(opts?: { prefix?: string; limit?: number; cursor?: string }): Promise<{ keys: { name: string; metadata?: unknown }[]; list_complete?: boolean; cursor?: string }>;
}

export interface Env {
  /** owner/name of the repository the timelines are kept in. */
  REPO: string;
  /** Branch the API writes to (the one GitHub Pages deploys). */
  BRANCH?: string;
  /** GitHub account id of the repository owner: always has every permission. */
  OWNER_ID: string;
  /** Comma-separated URL prefixes the sign-in may return to (the site's address, e.g. https://timeline.garmeley.com/). */
  SITE_URLS: string;
  APP_ID: string;
  APP_PRIVATE_KEY: string;
  APP_CLIENT_ID: string;
  APP_CLIENT_SECRET: string;
  /** Random secret (32+ characters) that signs sessions. Changing it signs everyone out. */
  SESSION_KEY: string;
  /** People who signed in but aren't on the list yet, shown in the People dialog. Optional. */
  WAITING?: KV;
  /** Cloudflare rate-limiting binding (wrangler.toml). Optional: each Worker instance also counts on its own. */
  RATE_LIMITER?: RateLimiter;
  /** The stricter binding for the sign-in endpoints (/auth/*). Optional: without it they count against RATE_LIMITER. */
  AUTH_RATE_LIMITER?: RateLimiter;
}

export type Upstream = (url: string, init?: RequestInit) => Promise<Response>;

const API = "https://api.github.com";
const WEB = "https://github.com";
const AGENT = "fantasy-timeline-api";
const SESSION_HOURS = 12;
/** "Keep me signed in": a longer session that the page renews as it is used (POST /session/refresh). */
const REMEMBER_DAYS = 30;
const sessionSeconds = (remember: boolean) => (remember ? REMEMBER_DAYS * 86400 : SESSION_HOURS * 3600);
const WAITING_DAYS = 30;
/** A saved timeline, as JSON. The sample is 9 KB; a thousand events are about 300 KB. */
export const MAX_TIMELINE_BODY = 2 * 1024 * 1024;
/** The largest JSON body the other routes take. */
const MAX_SMALL_BODY = 64 * 1024;
const MAX_MESSAGE = 200;

export interface Session {
  id: number;
  login: string;
  exp: number;
  /** 1 when the person ticked "Keep me signed in". */
  m?: 1;
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/* ── Small caches (per Worker instance) ── */

let installToken: { key: string; token: string; until: number } | null = null;
let accessCache: { key: string; at: number; access: AccessFile | null } | null = null;
/** Forget cached tokens and access lists (tests). */
export function resetCaches(): void {
  installToken = null;
  accessCache = null;
}

/* ── Helpers ── */

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });

const text = (status: number, body: string) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

const allowedUrls = (env: Env) =>
  env.SITE_URLS.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

// Copy of returnAllowed in world-globe-embed worker/src/handler.ts (https://github.com/Flanz1/world-globe-embed/blob/03ce325/worker/src/handler.ts#L128), kept by hand.
/** Whether the sign-in may send its session to `url`: only the site itself, never anywhere else. */
export function returnAllowed(url: string, env: Env): boolean {
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return false;
  }
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.origin === "null" || u.username || u.password) return false;
  const clean = `${u.origin}${u.pathname}`;
  return allowedUrls(env).some((p) => {
    try {
      const a = new URL(p);
      const base = `${a.origin}${a.pathname}`;
      return u.origin === a.origin && (clean === base || clean.startsWith(base.endsWith("/") ? base : `${base}/`));
    } catch {
      return false;
    }
  });
}

// Copy of corsHeaders in world-globe-embed worker/src/handler.ts (https://github.com/Flanz1/world-globe-embed/blob/03ce325/worker/src/handler.ts#L152), kept by hand.
function corsHeaders(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get("Origin");
  if (!origin) return {};
  const ok = allowedUrls(env).some((p) => {
    try {
      return new URL(p).origin === origin;
    } catch {
      return false;
    }
  });
  return ok ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : { Vary: "Origin" };
}

const ownerId = (env: Env) => Number(env.OWNER_ID);
const repoPath = (env: Env) => `/repos/${env.REPO}`;
const branchOf = (env: Env) => env.BRANCH || "master";

async function readJson<T>(r: Response): Promise<T> {
  try {
    return (await r.json()) as T;
  } catch {
    return {} as T;
  }
}

/**
 * The request body as UTF-8 text, refused with 413 once it is over `maxBytes`: by its Content-Length header first, then
 * while it streams in, so a body that lies about (or leaves out) its length is never held in memory whole.
 */
async function readBodyText(req: Request, maxBytes: number): Promise<string> {
  const tooBig = "That request is too big.";
  if (Number(req.headers.get("Content-Length") ?? NaN) > maxBytes) throw new HttpError(413, tooBig);
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, tooBig);
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    buf.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(buf);
}

/** A JSON body of at most `maxBytes` (413 over it); anything that isn't a JSON object is refused. */
async function readObject(req: Request, maxBytes = MAX_SMALL_BODY): Promise<Record<string, unknown>> {
  const raw = await readBodyText(req, maxBytes);
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "That request isn't JSON.");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "That request isn't a JSON object.");
  return v as Record<string, unknown>;
}

function decodeParam(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    throw new HttpError(400, "Bad URL.");
  }
}

const fromBase64 = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

function toBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/* ── GitHub, as the App ── */

/** An installation token for the App, limited to this repository (contents write). */
async function appToken(env: Env, up: Upstream): Promise<string> {
  const key = `${env.APP_ID}:${env.REPO}`;
  if (installToken && installToken.key === key && installToken.until > Date.now()) return installToken.token;
  const jwt = await appJwt(env.APP_ID, env.APP_PRIVATE_KEY);
  const h = { Authorization: `Bearer ${jwt}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": AGENT };
  const inst = await up(`${API}${repoPath(env)}/installation`, { headers: h });
  if (!inst.ok) throw new HttpError(502, `The timeline API's GitHub App isn't installed on ${env.REPO} (GitHub said ${inst.status}).`);
  const { id } = await readJson<{ id: number }>(inst);
  const r = await up(`${API}/app/installations/${id}/access_tokens`, {
    method: "POST",
    headers: { ...h, "Content-Type": "application/json" },
    body: JSON.stringify({ repositories: [env.REPO.split("/")[1]], permissions: { contents: "write", metadata: "read" } }),
  });
  if (!r.ok) throw new HttpError(502, `GitHub refused the timeline API a token (${r.status}).`);
  const t = await readJson<{ token: string; expires_at: string }>(r);
  // Renew five minutes early.
  installToken = { key, token: t.token, until: Date.parse(t.expires_at) - 5 * 60_000 };
  return t.token;
}

/** Calls the GitHub API as the App. */
async function gh(env: Env, up: Upstream, path: string, init: RequestInit = {}): Promise<Response> {
  const token = await appToken(env, up);
  return up(`${API}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": AGENT,
      Authorization: `Bearer ${token}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
  });
}

/** A file on the branch: its text and blob SHA, or null when there is none. */
async function readFile(env: Env, up: Upstream, path: string): Promise<{ text: string; sha: string } | null> {
  const r = await gh(env, up, `${repoPath(env)}/contents/${path}?ref=${encodeURIComponent(branchOf(env))}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new HttpError(502, `Couldn't read ${path} (GitHub said ${r.status}).`);
  const f = await readJson<{ type?: string; content?: string; encoding?: string; sha?: string }>(r);
  if (f.type !== "file" || typeof f.sha !== "string") throw new HttpError(502, `${path} isn't a file.`);
  if (f.content && f.encoding === "base64") return { text: fromBase64(f.content), sha: f.sha };
  // GitHub leaves `content` out of files over 1 MB: read the blob instead.
  const b = await gh(env, up, `${repoPath(env)}/git/blobs/${f.sha}`);
  if (!b.ok) throw new HttpError(502, `Couldn't read ${path} (GitHub said ${b.status}).`);
  const blob = await readJson<{ content?: string; encoding?: string }>(b);
  return { text: blob.encoding === "base64" ? fromBase64(blob.content ?? "") : (blob.content ?? ""), sha: f.sha };
}

/** The address GitHub links to a person's account; commits made through the API carry it as their author. */
const noreplyEmail = (a: { id: number; login: string }) => `${a.id}+${a.login}@users.noreply.github.com`;

/** One line, no control characters, capped. */
const oneLine = (s: unknown) => (typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, MAX_MESSAGE) : "");

/**
 * Writes (or with `content: null` deletes) one file as a commit on the branch, credited to `actor`. `sha` is the blob
 * the change builds on (null: the file must not exist yet); GitHub refuses the write when the file has moved on.
 */
async function writeFile(env: Env, up: Upstream, actor: Actor, path: string, content: string | null, sha: string | null, message: string): Promise<{ sha: string | null; commit: string }> {
  const body = {
    message,
    branch: branchOf(env),
    author: { name: actor.login, email: noreplyEmail(actor) },
    ...(sha ? { sha } : {}),
    ...(content === null ? {} : { content: toBase64(content) }),
  };
  const r = await gh(env, up, `${repoPath(env)}/contents/${path}`, { method: content === null ? "DELETE" : "PUT", body: JSON.stringify(body) });
  // 409: the file changed since `sha`. 422: it exists and no `sha` was sent. 404 on a delete: it is already gone.
  if (r.status === 409 || r.status === 422 || (content === null && r.status === 404)) throw new HttpError(409, CONFLICT, { conflict: true });
  if (!r.ok) throw new HttpError(502, `GitHub refused the save (${r.status}).`);
  const out = await readJson<{ content?: { sha?: string } | null; commit?: { sha?: string } }>(r);
  return { sha: out.content?.sha ?? null, commit: out.commit?.sha ?? "" };
}

const CONFLICT = "Someone else saved this since you opened it.";

/* ── Who is asking ── */

function parseAccess(raw: string): AccessFile | null {
  try {
    const a = JSON.parse(raw) as AccessFile;
    return Array.isArray(a?.users) ? a : null;
  } catch {
    return null;
  }
}

/** content/access.json on the branch, read fresh (null when there is none or it doesn't parse). */
async function loadAccess(env: Env, up: Upstream): Promise<{ access: AccessFile | null; sha: string | null }> {
  const f = await readFile(env, up, ACCESS_PATH);
  const access = f ? parseAccess(f.text) : null;
  accessCache = { key: `${env.REPO}@${branchOf(env)}`, at: Date.now(), access };
  return { access, sha: f?.sha ?? null };
}

/** The access list, cached for 30 s. Anything that writes reads it fresh instead. */
async function cachedAccess(env: Env, up: Upstream): Promise<AccessFile | null> {
  const key = `${env.REPO}@${branchOf(env)}`;
  if (accessCache && accessCache.key === key && Date.now() - accessCache.at < 30_000) return accessCache.access;
  return (await loadAccess(env, up)).access;
}

function actorOf(s: Session, access: AccessFile | null, env: Env): Actor | null {
  const perms = permissionsOf(access, s.id, ownerId(env));
  return perms ? { id: s.id, login: s.login, permissions: perms, owner: s.id === ownerId(env) } : null;
}

async function session(req: Request, env: Env): Promise<Session> {
  const m = /^Bearer (\S+)$/.exec(req.headers.get("Authorization") ?? "");
  const s = m ? await verify<Session>(m[1], env.SESSION_KEY) : null;
  if (!s || !Number.isSafeInteger(s.id) || typeof s.login !== "string") throw new HttpError(401, "You're signed out (the session expired). Sign in again.");
  return s;
}

async function noteWaiting(env: Env, s: { id: number; login: string }): Promise<void> {
  if (!env.WAITING) return;
  try {
    // KV's free plan allows 1,000 writes a day: only write for someone who isn't waiting yet.
    if ((await env.WAITING.get(`w:${s.id}`)) !== null) return;
    await env.WAITING.put(`w:${s.id}`, "", { expirationTtl: WAITING_DAYS * 86400, metadata: { id: s.id, login: s.login, at: new Date().toISOString() } });
  } catch {
    /* The waiting list is a convenience; never fail sign-in over it. */
  }
}

/**
 * A signed-in person who is on the list (or the owner). With `need`, they must hold that permission, and the list is
 * read fresh so that someone taken off it loses the ability to write at once.
 */
async function listedActor(req: Request, env: Env, up: Upstream, opts: { need?: Permission; noteWaiting?: boolean } = {}): Promise<Actor> {
  const s = await session(req, env);
  const actor = actorOf(s, opts.need ? (await loadAccess(env, up)).access : await cachedAccess(env, up), env);
  if (!actor) {
    // Only the page's own sign-in check (/session) puts someone on the waiting list, not every refused request.
    if (opts.noteWaiting) await noteWaiting(env, s);
    throw new HttpError(403, `${s.login} isn't on the list yet. Ask the site's owner to add you.`, { notListed: true, login: s.login });
  }
  if (opts.need && !can(actor, opts.need)) throw new HttpError(403, REFUSED[opts.need]);
  return actor;
}

const REFUSED: Record<Permission, string> = {
  edit: "You can look around, but you don't have permission to change timelines.",
  delete: "You don't have permission to delete timelines.",
  users: "You don't have permission to manage people.",
};

/* ── Sign-in ── */

const NOT_FROM_SITE = "This sign-in link doesn't come from the timeline site.";

async function authLogin(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const ret = url.searchParams.get("return") ?? "";
  if (!returnAllowed(ret, env)) return text(400, NOT_FROM_SITE);
  const normalizedRet = new URL(ret).href;
  // The page keeps a random value for this tab and gets it back with the session, so a session link from somewhere else is refused.
  const tab = url.searchParams.get("nonce") ?? "";
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(tab)) return text(400, NOT_FROM_SITE);
  const state = await sign({ r: normalizedRet, n: nonce(), c: tab, ...(url.searchParams.get("remember") === "1" ? { m: 1 } : {}), exp: Math.floor(Date.now() / 1000) + 600 }, env.SESSION_KEY);
  const to = new URL(`${WEB}/login/oauth/authorize`);
  to.searchParams.set("client_id", env.APP_CLIENT_ID);
  to.searchParams.set("redirect_uri", new URL("/auth/callback", url).href);
  to.searchParams.set("state", state);
  to.searchParams.set("allow_signup", "false");
  return new Response(null, { status: 302, headers: { Location: to.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}

// Copy of authCallback in world-globe-embed worker/src/handler.ts (https://github.com/Flanz1/world-globe-embed/blob/03ce325/worker/src/handler.ts#L386), kept by hand.
// Intended differences: the User-Agent, the copy text and the text() helper.
async function authCallback(req: Request, env: Env, up: Upstream): Promise<Response> {
  const url = new URL(req.url);
  const st = await verify<{ r: string; c?: string; m?: 1; exp: number }>(url.searchParams.get("state") ?? "", env.SESSION_KEY);
  if (!st || typeof st.r !== "string" || !returnAllowed(st.r, env)) return text(400, "This sign-in link has expired. Go back to the timeline and sign in again.");
  const retUrl = new URL(st.r);
  retUrl.hash = "";
  const back = (fragment: string) => new Response(null, { status: 302, headers: { Location: `${retUrl.href}#${fragment}&nonce=${encodeURIComponent(st.c ?? "")}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  const code = url.searchParams.get("code");
  if (!code) return back(`signin-error=${encodeURIComponent("GitHub sign-in was cancelled.")}`);
  const tok = await up(`${WEB}/login/oauth/access_token`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": AGENT },
    body: JSON.stringify({ client_id: env.APP_CLIENT_ID, client_secret: env.APP_CLIENT_SECRET, code, redirect_uri: new URL("/auth/callback", url).href }),
  });
  const t = await readJson<{ access_token?: string }>(tok);
  if (!tok.ok || !t.access_token) return back(`signin-error=${encodeURIComponent("GitHub didn't confirm the sign-in. Try again.")}`);
  const me = await up(`${API}/user`, { headers: { Authorization: `Bearer ${t.access_token}`, Accept: "application/vnd.github+json", "User-Agent": AGENT } });
  const u = await readJson<{ id?: number; login?: string }>(me);
  if (!me.ok || !Number.isSafeInteger(u.id) || typeof u.login !== "string") return back(`signin-error=${encodeURIComponent("Couldn't read your GitHub account. Try again.")}`);
  // The person's GitHub token isn't kept: the API only needed to learn who they are.
  const s: Session = { id: u.id!, login: u.login, ...(st.m ? { m: 1 as const } : {}), exp: Math.floor(Date.now() / 1000) + sessionSeconds(!!st.m) };
  return back(`session=${await sign(s, env.SESSION_KEY)}`);
}

// Copy of refreshSession in world-globe-embed worker/src/handler.ts (https://github.com/Flanz1/world-globe-embed/blob/03ce325/worker/src/handler.ts#L415), kept by hand.
/**
 * Renews a "Keep me signed in" session for another 30 days. It is stateless (nothing stored) and only works while the
 * old session is still valid; sessions without the tick are returned unchanged and never grow. Access is still
 * checked on every real request, so someone removed from the list loses access at once.
 */
async function refreshSession(req: Request, env: Env): Promise<Response> {
  const s = await session(req, env);
  if (!s.m) return json(200, { session: req.headers.get("Authorization")!.slice(7), exp: s.exp });
  const exp = Math.floor(Date.now() / 1000) + sessionSeconds(true);
  return json(200, { session: await sign({ id: s.id, login: s.login, m: 1, exp }, env.SESSION_KEY), exp });
}

async function sessionInfo(req: Request, env: Env, up: Upstream): Promise<Response> {
  const a = await listedActor(req, env, up, { noteWaiting: true });
  return json(200, { id: a.id, login: a.login, owner: a.owner, permissions: PERMISSIONS.filter((p) => can(a, p)), repo: env.REPO, branch: branchOf(env) });
}

/* ── Timelines ── */

function timelineId(raw: string): string {
  const id = decodeParam(raw);
  if (!SLUG.test(id)) throw new HttpError(400, "That isn't a timeline id (lower-case letters, digits and hyphens).");
  return id;
}

/** GET /timelines: the timelines on the branch, as `[{ id, sha }]`. */
async function listTimelines(req: Request, env: Env, up: Upstream): Promise<Response> {
  await listedActor(req, env, up);
  const r = await gh(env, up, `${repoPath(env)}/contents/${TIMELINES_DIR}?ref=${encodeURIComponent(branchOf(env))}`);
  if (r.status === 404) return json(200, []);
  if (!r.ok) throw new HttpError(502, `Couldn't list the timelines (GitHub said ${r.status}).`);
  const files = await readJson<{ name?: string; type?: string; sha?: string }[]>(r);
  const out = (Array.isArray(files) ? files : []).flatMap((f) => {
    const id = f.type === "file" && typeof f.name === "string" ? timelineIdOf(f.name) : null;
    return id && typeof f.sha === "string" ? [{ id, sha: f.sha }] : [];
  });
  return json(200, out);
}

/** GET /timelines/<id>: the timeline as it is on the branch now (newer than the published site until the next deploy). */
async function readTimeline(req: Request, env: Env, up: Upstream, id: string): Promise<Response> {
  await listedActor(req, env, up);
  const f = await readFile(env, up, timelinePath(id));
  if (!f) throw new HttpError(404, `There's no timeline called "${id}".`);
  let doc: unknown;
  try {
    doc = JSON.parse(f.text);
  } catch {
    throw new HttpError(502, `The saved timeline "${id}" isn't valid JSON.`);
  }
  return json(200, { id, sha: f.sha, doc });
}

/**
 * PUT /timelines/<id> with `{ doc, base, message? }`: saves the timeline as one commit. `base` is the `sha` the page
 * last read (null for a new timeline); when the file has changed since, the answer is 409 and nothing is written.
 */
async function saveTimeline(req: Request, env: Env, up: Upstream, id: string): Promise<Response> {
  const actor = await listedActor(req, env, up, { need: "edit" });
  const body = await readObject(req, MAX_TIMELINE_BODY);
  const base = body.base ?? null;
  if (base !== null && (typeof base !== "string" || !/^[0-9a-f]{40}$/.test(base))) throw new HttpError(400, "Bad base.");
  const problems = timelineProblems(body.doc, id);
  if (problems.length) throw new HttpError(422, problems.length === 1 ? problems[0] : `${problems[0]} (and ${problems.length - 1} more)`, { errors: problems });
  const path = timelinePath(id);
  const current = await readFile(env, up, path);
  if ((current?.sha ?? null) !== base) throw new HttpError(409, CONFLICT, { conflict: true, current: current?.sha ?? null });
  const next = `${JSON.stringify(body.doc, null, 2)}\n`;
  // Nothing changed: no empty commit, no deploy.
  if (current && current.text === next) return json(200, { id, sha: current.sha, commit: null, unchanged: true });
  const note = oneLine(body.message);
  const done = await writeFile(env, up, actor, path, next, base, `${current ? "Save" : "Add"} timeline ${id}${note ? `: ${note}` : ""}`);
  return json(current ? 200 : 201, { id, sha: done.sha, commit: done.commit });
}

/** DELETE /timelines/<id> with `{ base }`: removes the timeline in one commit (it stays in the repository's history). */
async function deleteTimeline(req: Request, env: Env, up: Upstream, id: string): Promise<Response> {
  const actor = await listedActor(req, env, up, { need: "delete" });
  const body = await readObject(req);
  if (typeof body.base !== "string" || !/^[0-9a-f]{40}$/.test(body.base)) throw new HttpError(400, "Bad base.");
  const path = timelinePath(id);
  const current = await readFile(env, up, path);
  if (!current) throw new HttpError(404, `There's no timeline called "${id}".`);
  if (current.sha !== body.base) throw new HttpError(409, CONFLICT, { conflict: true, current: current.sha });
  const done = await writeFile(env, up, actor, path, null, current.sha, `Delete timeline ${id}`);
  return json(200, { id, commit: done.commit });
}

/* ── People: the access list, looking accounts up, the waiting list ── */

/** GET /access: the list as it is on the branch, for the People dialog. */
async function readAccess(req: Request, env: Env, up: Upstream): Promise<Response> {
  await listedActor(req, env, up, { need: "users" });
  const { access, sha } = await loadAccess(env, up);
  return json(200, { users: access?.users ?? [], sha, owner: ownerId(env) });
}

/** A person's GitHub account by id (null: no such account, or it isn't a person). */
async function accountById(env: Env, up: Upstream, id: number): Promise<{ id: number; login: string } | null> {
  const r = await gh(env, up, `/user/${id}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new HttpError(502, "Couldn't look the account up on GitHub.");
  const u = await readJson<{ id?: number; login?: string; type?: string }>(r);
  return u.type === "User" && u.id === id && typeof u.login === "string" ? { id, login: u.login } : null;
}

/**
 * PUT /access with `{ users: [{ id, permissions }], base }`: replaces the list. The page only says who and what; the
 * API fills in the rest itself (the username GitHub has for a new person's id, when and by whom they were added), and
 * keeps those fields as they were for people already on the list.
 */
async function saveAccess(req: Request, env: Env, up: Upstream): Promise<Response> {
  const actor = await listedActor(req, env, up, { need: "users" });
  const body = await readObject(req);
  const base = body.base ?? null;
  if (base !== null && typeof base !== "string") throw new HttpError(400, "Bad base.");
  if (!Array.isArray(body.users) || body.users.some((u) => !u || typeof u !== "object" || Array.isArray(u))) throw new HttpError(400, "Bad people list.");
  const wanted = (body.users as Record<string, unknown>[]).map((u) => ({ id: u.id, permissions: u.permissions }) as AccessRequest);
  const { access: before, sha } = await loadAccess(env, up);
  if (sha !== base) throw new HttpError(409, CONFLICT, { conflict: true, current: sha });
  const why = checkAccessChange(before, wanted, actor, ownerId(env));
  if (why) throw new HttpError(403, why);
  const old = new Map((before?.users ?? []).map((u) => [u.id, u]));
  const added = wanted.filter((u) => !old.has(u.id));
  if (added.length > 20) throw new HttpError(422, "Add at most 20 people at a time.");
  const accounts = await Promise.all(added.map((u) => accountById(env, up, u.id)));
  const missing = added.find((_, i) => !accounts[i]);
  if (missing) throw new HttpError(422, `There's no GitHub account with the id ${missing.id}.`);
  const logins = new Map(accounts.map((a) => [a!.id, a!.login]));
  const stamp = new Date().toISOString();
  const users: AccessUser[] = wanted.map((u) => {
    const was = old.get(u.id);
    const permissions = PERMISSIONS.filter((p) => u.permissions.includes(p));
    return was ? { ...was, permissions } : { id: u.id, login: logins.get(u.id)!, permissions, added: stamp, addedBy: actor.login };
  });
  // Nothing changed: no empty commit, no deploy.
  if (before && JSON.stringify(users) === JSON.stringify(before.users)) return json(200, { users, sha, owner: ownerId(env), unchanged: true });
  const file: AccessFile = { $schema: "../schema/access.schema.json", users };
  const bad = schemaError(validateAccess, file, "The people list");
  if (bad) throw new HttpError(422, bad);
  const next = `${JSON.stringify(file, null, 2)}\n`;
  const done = await writeFile(env, up, actor, ACCESS_PATH, next, sha, "Change who has access");
  accessCache = null;
  if (env.WAITING) await Promise.all(added.map((u) => env.WAITING!.delete(`w:${u.id}`).catch(() => {})));
  return json(200, { users, sha: done.sha, owner: ownerId(env) });
}

/** GET /users/<login>: a GitHub account by username, for adding someone. People only, not organizations or bots. */
async function lookupUser(req: Request, env: Env, up: Upstream, login: string): Promise<Response> {
  await listedActor(req, env, up, { need: "users" });
  if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) throw new HttpError(400, "That isn't a GitHub username.");
  const r = await gh(env, up, `/users/${encodeURIComponent(login)}`);
  if (r.status === 404) throw new HttpError(404, `There's no GitHub account called "${login}".`);
  const u = await readJson<{ id: number; login: string; type: string }>(r);
  if (!r.ok) throw new HttpError(502, "Couldn't look the account up on GitHub.");
  if (u.type !== "User") throw new HttpError(400, `"${u.login}" is an organization or bot, not a person.`);
  return json(200, { id: u.id, login: u.login });
}

async function waitingList(req: Request, env: Env, up: Upstream): Promise<Response> {
  await listedActor(req, env, up, { need: "users" });
  if (!env.WAITING) return json(200, []);
  const { keys } = await env.WAITING.list({ prefix: "w:", limit: 100 });
  return json(200, keys.map((k) => k.metadata).filter(Boolean));
}

async function dismissWaiting(req: Request, env: Env, up: Upstream, id: string): Promise<Response> {
  await listedActor(req, env, up, { need: "users" });
  if (!/^\d{1,15}$/.test(id)) throw new HttpError(400, "Bad account id.");
  await env.WAITING?.delete(`w:${id}`);
  return new Response(null, { status: 204 });
}

/* ── Entry ── */

export async function handle(req: Request, env: Env, up: Upstream): Promise<Response> {
  const cors = corsHeaders(req, env);
  const withCors = (r: Response) => {
    const out = new Response(r.body, r);
    for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
    return out;
  };
  if (req.method === "OPTIONS")
    return new Response(null, {
      status: 204,
      headers: { ...cors, "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE", "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept", "Access-Control-Max-Age": "600" },
    });
  const url = new URL(req.url);
  const p = url.pathname;
  if (await rateLimited(req.headers.get("CF-Connecting-IP"), p, env.RATE_LIMITER, env.AUTH_RATE_LIMITER))
    return withCors(json(429, { message: "Too many requests. Wait a minute and try again." }, { "Retry-After": "60" }));
  try {
    if (!env.SESSION_KEY || env.SESSION_KEY.length < 32) throw new HttpError(500, "The timeline API isn't set up yet (SESSION_KEY is missing or too short).");
    const method = req.method;
    if (method === "GET" && p === "/auth/login") return await authLogin(req, env);
    if (method === "GET" && p === "/auth/callback") return await authCallback(req, env, up);
    let m: RegExpExecArray | null;
    if (method === "GET" && p === "/session") return withCors(await sessionInfo(req, env, up));
    if (method === "POST" && p === "/session/refresh") return withCors(await refreshSession(req, env));
    if (method === "GET" && p === "/timelines") return withCors(await listTimelines(req, env, up));
    if ((m = /^\/timelines\/([^/]+)$/.exec(p))) {
      if (method === "GET") return withCors(await readTimeline(req, env, up, timelineId(m[1])));
      if (method === "PUT") return withCors(await saveTimeline(req, env, up, timelineId(m[1])));
      if (method === "DELETE") return withCors(await deleteTimeline(req, env, up, timelineId(m[1])));
    }
    if (method === "GET" && p === "/access") return withCors(await readAccess(req, env, up));
    if (method === "PUT" && p === "/access") return withCors(await saveAccess(req, env, up));
    if (method === "GET" && (m = /^\/users\/([^/]+)$/.exec(p))) return withCors(await lookupUser(req, env, up, decodeParam(m[1])));
    if (method === "GET" && p === "/waiting") return withCors(await waitingList(req, env, up));
    if (method === "DELETE" && (m = /^\/waiting\/([^/]+)$/.exec(p))) return withCors(await dismissWaiting(req, env, up, decodeParam(m[1])));
    if (p === "/") return text(200, "Timeline API. Sign in from the timeline site.");
    throw new HttpError(404, "Not found.");
  } catch (e) {
    if (e instanceof HttpError) return withCors(json(e.status, { message: e.message, ...e.extra }));
    return withCors(json(500, { message: "The timeline API hit an unexpected error." }));
  }
}

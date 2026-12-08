/** Request and response helpers for the timeline API: JSON and text responses, CORS, the sign-in return check, capped body readers. */
import { HttpError, type Env } from "./types";

/* ── Helpers ── */

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });

export const text = (status: number, body: string) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

/**
 * Logs an error the API didn't expect (Workers Logs): a fixed "timeline API: <where>:" prefix and the error's name only
 * (or the type of something thrown that isn't an Error). Never its message or stack, the request, its headers or body:
 * any of them can hold a token or someone's content (a fetch error's message can name a URL). TIMELINE_API_DEBUG (local
 * runs only) prints the whole error. The globe's admin API logs the same way (logError in world-globe-embed
 * worker/src/http.ts, with "admin API" and ADMIN_API_DEBUG).
 */
export function logError(where: string, e: unknown): void {
  console.error(`timeline API: ${where}:`, e instanceof Error ? e.name : typeof e);
  if (debugging()) console.error(e);
}

/** TIMELINE_API_DEBUG, read as the globe reads ADMIN_API_DEBUG (globalThis.process?.env): set only in local Node runs. */
const debugging = () => !!(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.TIMELINE_API_DEBUG;

const allowedUrls = (env: Env) =>
  env.SITE_URLS.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

// Copy of returnAllowed in world-globe-embed worker/src/http.ts (https://github.com/Flanz1/world-globe-embed/blob/main/worker/src/http.ts), kept by hand; last compared at 93d3da6.
// Intended differences: the doc comment's wording ("the site" / "the admin page") and the list allowedUrls reads
// (SITE_URLS here, ADMIN_URLS there).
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

// Copy of corsHeaders in world-globe-embed worker/src/http.ts (https://github.com/Flanz1/world-globe-embed/blob/main/worker/src/http.ts), kept by hand; last compared at 93d3da6.
// Intended differences: the list allowedUrls reads (SITE_URLS here, ADMIN_URLS there).
export function corsHeaders(req: Request, env: Env): Record<string, string> {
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

export const ownerId = (env: Env) => Number(env.OWNER_ID);
export const repoPath = (env: Env) => `/repos/${env.REPO}`;
export const branchOf = (env: Env) => env.BRANCH || "master";

export async function readJson<T>(r: Response): Promise<T> {
  try {
    return (await r.json()) as T;
  } catch {
    return {} as T;
  }
}

/** A saved timeline, as JSON. The sample is 9 KB; a thousand events are about 300 KB. */
export const MAX_TIMELINE_BODY = 2 * 1024 * 1024;
/** The largest JSON body the other routes take. */
const MAX_SMALL_BODY = 64 * 1024;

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
export async function readObject(req: Request, maxBytes = MAX_SMALL_BODY): Promise<Record<string, unknown>> {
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

/**
 * A request's `base`: the blob SHA (40 hex digits) the change builds on. With `orNull`, null (or left out) means "no
 * file yet". Anything else is refused with 400 "Bad base.".
 */
export function baseOf(v: unknown, opts: { orNull: true }): string | null;
export function baseOf(v: unknown): string;
export function baseOf(v: unknown, opts: { orNull?: boolean } = {}): string | null {
  if (opts.orNull && (v === null || v === undefined)) return null;
  if (typeof v !== "string" || !/^[0-9a-f]{40}$/.test(v)) throw new HttpError(400, "Bad base.");
  return v;
}

export function decodeParam(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    throw new HttpError(400, "Bad URL.");
  }
}

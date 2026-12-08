/**
 * The timeline API: a Cloudflare Worker that is the only thing allowed to write timelines to the repository.
 * It works the way the globe editor's admin API does (Flanz1/world-globe-embed, worker/), and its files are split the
 * same way. `returnAllowed`, `corsHeaders` (http.ts), `authCallback` and `refreshSession` (auth.ts) are hand-kept
 * copies of the globe's (each is marked where it starts):
 *
 * - People sign in with GitHub (the GitHub App's user authorization). The API learns their account id and login,
 *   then hands the page a session token signed with SESSION_KEY. The person's GitHub token is never kept.
 * - Who may do what is content/access.json in the repository (src/core/access.ts); the repository owner
 *   (OWNER_ID) may always do everything.
 * - A save is one request: the API checks the person's permissions, checks the timeline against its schema and the
 *   rules in src/core/model.ts (check.ts), and commits it as the site's GitHub App, credited to the person.
 *
 * `handle` takes the upstream fetch as an argument so tests can point it at an in-memory GitHub.
 *
 * This file is the router. The routes live in: auth.ts (sign-in), account.ts (session info, looking accounts up, the
 * waiting list), timelines.ts (/timelines) and people.ts (/access). Shared pieces: types.ts, http.ts, github.ts (the
 * App), session.ts (who is calling).
 */
import { dismissWaiting, lookupUser, sessionInfo, waitingList } from "./account";
import { authCallback, authLogin, authRateLimited, refreshSession } from "./auth";
import { corsHeaders, decodeParam, json, logError, text } from "./http";
import { readAccess, saveAccess } from "./people";
import { rateLimited } from "./ratelimit";
import { deleteTimeline, listTimelines, readTimeline, saveTimeline, timelineId } from "./timelines";
import { HttpError, type Env, type Upstream } from "./types";

// What tests and index.ts import from here.
export type { Env, KV, Session, Upstream } from "./types";
export { MAX_TIMELINE_BODY, returnAllowed } from "./http";
export { resetCaches } from "./session";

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
    return (p.startsWith("/auth/") && (await authRateLimited(req, env))) || withCors(json(429, { message: "Too many requests. Wait a minute and try again." }, { "Retry-After": "60" }));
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
    // The message last, so an `extra` field called "message" can't replace it.
    if (e instanceof HttpError) return withCors(json(e.status, { ...e.extra, message: e.message }));
    // Always leave a trace in the Worker's logs, but only the error's name (logError).
    logError("unexpected error", e);
    return withCors(json(500, { message: "The timeline API hit an unexpected error." }));
  }
}

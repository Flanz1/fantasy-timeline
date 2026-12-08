/** Sign-in with GitHub (the App's user authorization) and session renewal. */
import { nonce, sign, verify } from "./crypto";
import { AGENT, API, WEB } from "./github";
import { json, readJson, returnAllowed, text } from "./http";
import { session } from "./session";
import type { Env, Session, Upstream } from "./types";

const SESSION_HOURS = 12;
/** "Keep me signed in": a longer session that the page renews as it is used (POST /session/refresh). */
const REMEMBER_DAYS = 30;
const sessionSeconds = (remember: boolean) => (remember ? REMEMBER_DAYS * 86400 : SESSION_HOURS * 3600);

/* ── Sign-in ── */

const NOT_FROM_SITE = "This sign-in link doesn't come from the timeline site.";

export async function authLogin(req: Request, env: Env): Promise<Response> {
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

// Copy of authCallback in world-globe-embed worker/src/auth.ts (https://github.com/Flanz1/world-globe-embed/blob/main/worker/src/auth.ts), kept by hand; last compared at 0e1ae53 (world-globe-embed#297).
// Intended differences: the User-Agent, the copy text (and one comment word) and the text() helper.
export async function authCallback(req: Request, env: Env, up: Upstream): Promise<Response> {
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

// Copy of refreshSession in world-globe-embed worker/src/auth.ts (https://github.com/Flanz1/world-globe-embed/blob/main/worker/src/auth.ts), kept by hand; last compared at 0e1ae53 (world-globe-embed#297).
/**
 * Renews a "Keep me signed in" session for another 30 days. It is stateless (nothing stored) and only works while the
 * old session is still valid; sessions without the tick are returned unchanged and never grow. Access is still
 * checked on every real request, so someone removed from the list loses access at once.
 */
export async function refreshSession(req: Request, env: Env): Promise<Response> {
  const s = await session(req, env);
  if (!s.m) return json(200, { session: req.headers.get("Authorization")!.slice(7), exp: s.exp });
  const exp = Math.floor(Date.now() / 1000) + sessionSeconds(true);
  return json(200, { session: await sign({ id: s.id, login: s.login, m: 1, exp }, env.SESSION_KEY), exp });
}

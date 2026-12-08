/** Who is calling: the session token, the access list (cached per Worker instance), the waiting list, and what a person may do. */
import { can, permissionsOf, type AccessFile, type Actor, type Permission } from "../../src/core/access";
import { ACCESS_PATH } from "../../src/core/paths";
import { verify } from "./crypto";
import { clearInstallToken, readFile } from "./github";
import { branchOf, ownerId } from "./http";
import { HttpError, type Env, type Session, type Upstream } from "./types";

const WAITING_DAYS = 30;

/* ── Small caches (per Worker instance) ── */

let accessCache: { key: string; at: number; access: AccessFile | null } | null = null;
/** Forget the cached access list (after the list is saved, and in tests through resetCaches). */
export function clearAccessCache(): void {
  accessCache = null;
}
/** Forget cached tokens and access lists (tests). */
export function resetCaches(): void {
  clearInstallToken();
  clearAccessCache();
}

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
export async function loadAccess(env: Env, up: Upstream): Promise<{ access: AccessFile | null; sha: string | null }> {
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

/** The caller's session from the Bearer token; throws a 401 when it is missing, expired or not ours. */
export async function requireSession(req: Request, env: Env): Promise<Session> {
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
export async function listedActor(req: Request, env: Env, up: Upstream, opts: { need?: Permission; noteWaiting?: boolean } = {}): Promise<Actor> {
  const s = await requireSession(req, env);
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

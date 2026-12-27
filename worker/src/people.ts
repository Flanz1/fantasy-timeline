/** The People dialog's access-list routes: read and replace content/access.json (the rules are in src/core/access.ts). */
import { PERMISSIONS, checkAccessChange, type AccessFile, type AccessRequest, type AccessUser } from "../../src/core/access";
import { ACCESS_PATH } from "../../src/core/paths";
import { schemaError } from "./check";
import { validateAccess } from "./generated/validators.js";
import { CONFLICT, gh, writeFile } from "./github";
import { baseOf, json, ownerId, readJson, readObject } from "./http";
import { clearAccessCache, listedActor, loadAccess } from "./session";
import { HttpError, type Env, type Upstream } from "./types";

/**
 * The list as it is now. A file that can't be read is not an empty list: showing it as one would let the next save
 * drop everybody who is in it.
 */
async function currentList(env: Env, up: Upstream): ReturnType<typeof loadAccess> {
  const now = await loadAccess(env, up);
  if (now.sha !== null && !now.access) throw new HttpError(502, `The people list (${ACCESS_PATH}) can't be read: there is a mistake in the file. Fix it in the repository first.`);
  return now;
}

/** GET /access: the list as it is on the branch, for the People dialog. */
export async function readAccess(req: Request, env: Env, up: Upstream): Promise<Response> {
  await listedActor(req, env, up, { need: "users" });
  const { access, sha } = await currentList(env, up);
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
export async function saveAccess(req: Request, env: Env, up: Upstream): Promise<Response> {
  const actor = await listedActor(req, env, up, { need: "users" });
  const body = await readObject(req);
  const base = baseOf(body.base, { orNull: true });
  if (!Array.isArray(body.users) || body.users.some((u) => !u || typeof u !== "object" || Array.isArray(u))) throw new HttpError(400, "Bad people list.");
  const wanted = (body.users as Record<string, unknown>[]).map((u) => ({ id: u.id, permissions: u.permissions }) as AccessRequest);
  const { access: before, sha } = await currentList(env, up);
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
  const bad = schemaError(validateAccess, file, ACCESS_PATH, "The people list");
  if (bad) throw new HttpError(422, bad.message, { schemaErrors: bad.errors });
  const next = `${JSON.stringify(file, null, 2)}\n`;
  const done = await writeFile(env, up, actor, ACCESS_PATH, next, sha, "Change who has access");
  clearAccessCache();
  if (env.WAITING) await Promise.all(added.map((u) => env.WAITING!.delete(`w:${u.id}`).catch(() => {})));
  return json(200, { users, sha: done.sha, owner: ownerId(env) });
}

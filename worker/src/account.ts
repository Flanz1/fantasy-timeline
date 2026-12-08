/** The signed-in person's session info, and the People dialog's account routes (look up an account, the waiting list). */
import { PERMISSIONS, can } from "../../src/core/access";
import { gh } from "./github";
import { branchOf, json, readJson } from "./http";
import { listedActor } from "./session";
import { HttpError, type Env, type Upstream } from "./types";

export async function sessionInfo(req: Request, env: Env, up: Upstream): Promise<Response> {
  const a = await listedActor(req, env, up, { noteWaiting: true });
  return json(200, { id: a.id, login: a.login, owner: a.owner, permissions: PERMISSIONS.filter((p) => can(a, p)), repo: env.REPO, branch: branchOf(env) });
}

/** GET /users/<login>: a GitHub account by username, for adding someone. People only, not organizations or bots. */
export async function lookupUser(req: Request, env: Env, up: Upstream, login: string): Promise<Response> {
  await listedActor(req, env, up, { need: "users" });
  if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) throw new HttpError(400, "That isn't a GitHub username.");
  const r = await gh(env, up, `/users/${encodeURIComponent(login)}`);
  if (r.status === 404) throw new HttpError(404, `There's no GitHub account called "${login}".`);
  const u = await readJson<{ id: number; login: string; type: string }>(r);
  if (!r.ok) throw new HttpError(502, "Couldn't look the account up on GitHub.");
  if (u.type !== "User") throw new HttpError(400, `"${u.login}" is an organization or bot, not a person.`);
  return json(200, { id: u.id, login: u.login });
}

export async function waitingList(req: Request, env: Env, up: Upstream): Promise<Response> {
  await listedActor(req, env, up, { need: "users" });
  if (!env.WAITING) return json(200, []);
  const { keys } = await env.WAITING.list({ prefix: "w:", limit: 100 });
  return json(200, keys.map((k) => k.metadata).filter(Boolean));
}

export async function dismissWaiting(req: Request, env: Env, up: Upstream, id: string): Promise<Response> {
  await listedActor(req, env, up, { need: "users" });
  if (!/^\d{1,15}$/.test(id)) throw new HttpError(400, "Bad account id.");
  await env.WAITING?.delete(`w:${id}`);
  return new Response(null, { status: 204 });
}

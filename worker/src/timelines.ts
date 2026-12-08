/** The timeline routes: list, read, save and delete content/timelines/<id>.timeline.json on the branch. */
import { SLUG, TIMELINES_DIR, timelineIdOf, timelinePath } from "../../src/core/paths";
import { checkTimeline } from "./check";
import { CONFLICT, gh, readFile, writeFile } from "./github";
import { MAX_TIMELINE_BODY, baseOf, branchOf, decodeParam, json, readJson, readObject, repoPath } from "./http";
import { listedActor } from "./session";
import { HttpError, type Env, type Upstream } from "./types";

const MAX_MESSAGE = 200;

/** One line, no control characters, capped. */
// eslint-disable-next-line no-control-regex
const oneLine = (s: unknown) => (typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, MAX_MESSAGE) : "");

/* ── Timelines ── */

export function timelineId(raw: string): string {
  const id = decodeParam(raw);
  if (!SLUG.test(id)) throw new HttpError(400, "That isn't a timeline id (lower-case letters, digits and hyphens).");
  return id;
}

/** GET /timelines: the timelines on the branch, as `[{ id, sha }]`. */
export async function listTimelines(req: Request, env: Env, up: Upstream): Promise<Response> {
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
export async function readTimeline(req: Request, env: Env, up: Upstream, id: string): Promise<Response> {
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
export async function saveTimeline(req: Request, env: Env, up: Upstream, id: string): Promise<Response> {
  const actor = await listedActor(req, env, up, { need: "edit" });
  const body = await readObject(req, MAX_TIMELINE_BODY);
  const base = baseOf(body.base, { orNull: true });
  const { problems, schemaErrors } = checkTimeline(body.doc, id);
  // `errors` is what the page shows; `schemaErrors` (only when the schema failed) lists every schema error, as the globe's admin API does.
  if (problems.length) throw new HttpError(422, problems.length === 1 ? problems[0] : `${problems[0]} (and ${problems.length - 1} more)`, { errors: problems, ...(schemaErrors.length ? { schemaErrors } : {}) });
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
export async function deleteTimeline(req: Request, env: Env, up: Upstream, id: string): Promise<Response> {
  const actor = await listedActor(req, env, up, { need: "delete" });
  const body = await readObject(req);
  const base = baseOf(body.base);
  const path = timelinePath(id);
  const current = await readFile(env, up, path);
  if (!current) throw new HttpError(404, `There's no timeline called "${id}".`);
  if (current.sha !== base) throw new HttpError(409, CONFLICT, { conflict: true, current: current.sha });
  const done = await writeFile(env, up, actor, path, null, current.sha, `Delete timeline ${id}`);
  return json(200, { id, commit: done.commit });
}

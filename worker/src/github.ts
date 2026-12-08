/** GitHub as the site's App: the installation token (cached per Worker instance), API calls, and reading and committing files. */
import type { Actor } from "../../src/core/access";
import { appJwt } from "./crypto";
import { branchOf, readJson, repoPath } from "./http";
import { HttpError, type Env, type Upstream } from "./types";

export const API = "https://api.github.com";
export const WEB = "https://github.com";
export const AGENT = "fantasy-timeline-api";

/**
 * The headers every GitHub API request sends, authenticated as `token` (the App's JWT, an installation token or, at
 * sign-in, the person's own token); `json` adds the body's Content-Type.
 */
export function ghHeaders(token: string, json = false): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": AGENT,
    Authorization: `Bearer ${token}`,
    ...(json ? { "Content-Type": "application/json" } : {}),
  };
}

let installToken: { key: string; token: string; until: number } | null = null;
/** Forget the cached installation token (tests, through resetCaches in session.ts). */
export function clearInstallToken(): void {
  installToken = null;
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
  const inst = await up(`${API}${repoPath(env)}/installation`, { headers: ghHeaders(jwt) });
  if (!inst.ok) throw new HttpError(502, `The timeline API's GitHub App isn't installed on ${env.REPO} (GitHub said ${inst.status}).`);
  const { id } = await readJson<{ id: number }>(inst);
  const r = await up(`${API}/app/installations/${id}/access_tokens`, {
    method: "POST",
    headers: ghHeaders(jwt, true),
    body: JSON.stringify({ repositories: [env.REPO.split("/")[1]], permissions: { contents: "write", metadata: "read" } }),
  });
  if (!r.ok) throw new HttpError(502, `GitHub refused the timeline API a token (${r.status}).`);
  const t = await readJson<{ token: string; expires_at: string }>(r);
  // Renew five minutes early.
  installToken = { key, token: t.token, until: Date.parse(t.expires_at) - 5 * 60_000 };
  return t.token;
}

/** Calls the GitHub API as the App. */
export async function gh(env: Env, up: Upstream, path: string, init: RequestInit = {}): Promise<Response> {
  const token = await appToken(env, up);
  return up(`${API}${path}`, { ...init, headers: ghHeaders(token, !!init.body) });
}

/** A file on the branch: its text and blob SHA, or null when there is none. */
export async function readFile(env: Env, up: Upstream, path: string): Promise<{ text: string; sha: string } | null> {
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
export const noreplyEmail = (a: { id: number; login: string }) => `${a.id}+${a.login}@users.noreply.github.com`;

/**
 * Writes (or with `content: null` deletes) one file as a commit on the branch, credited to `actor`. `sha` is the blob
 * the change builds on (null: the file must not exist yet); GitHub refuses the write when the file has moved on.
 */
export async function writeFile(env: Env, up: Upstream, actor: Actor, path: string, content: string | null, sha: string | null, message: string): Promise<{ sha: string | null; commit: string }> {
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

export const CONFLICT = "Someone else saved this since you opened it.";

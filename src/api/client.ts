// The page's side of the timeline API (worker/): who is signed in, reading and saving timelines, the people list.
// The session token is only ever placed in the Authorization header of requests to the API.

import type { AccessRequest, AccessUser, Permission } from "../core/access";
import type { TimelineDoc } from "../core/types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** The API's whole answer: `errors` for a refused save, `conflict` when someone else saved first. */
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** The API refused a request because the person isn't on the list (yet). */
export class NotListed extends ApiError {
  constructor(
    message: string,
    public login: string,
  ) {
    super(403, message);
  }
}

/** Who is signed in, from the API. */
export interface Me {
  id: number;
  login: string;
  /** The repository owner: every permission, always. */
  owner: boolean;
  permissions: Permission[];
  /** owner/name of the repository the timelines are kept in. */
  repo: string;
}

export interface Saved {
  /** The saved file's version: the `base` of the next save. */
  sha: string;
  /** Nothing had changed, so nothing was written. */
  unchanged?: boolean;
}

export interface People {
  users: AccessUser[];
  sha: string | null;
  /** The owner's GitHub account id. */
  owner: number;
}

/** Someone who signed in but isn't on the list yet. */
export interface Waiting {
  id: number;
  login: string;
  at: string;
}

export class Api {
  constructor(
    private readonly root: string,
    private token: string,
  ) {}

  private async send<T>(path: string, init: RequestInit = {}): Promise<T> {
    let r: Response;
    try {
      r = await fetch(`${this.root}${path}`, {
        cache: "no-store",
        ...init,
        headers: { Accept: "application/json", Authorization: `Bearer ${this.token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
      });
    } catch {
      throw new ApiError(0, "Couldn't reach the timeline API. Check your connection and try again.");
    }
    if (!r.ok) {
      let body: Record<string, unknown> = {};
      try {
        body = (await r.json()) as Record<string, unknown>;
      } catch {
        // No JSON body.
      }
      const message = typeof body.message === "string" ? body.message : `The timeline API answered ${r.status}.`;
      if (r.status === 403 && body.notListed) throw new NotListed(message, typeof body.login === "string" ? body.login : "");
      throw new ApiError(r.status, message, body);
    }
    return (r.status === 204 ? undefined : await r.json()) as T;
  }

  /** Who is signed in and what they may do. Throws NotListed for someone not on the list. */
  me(): Promise<Me> {
    return this.send<Me>("/session");
  }

  /** Asks for a fresh "Keep me signed in" token (30 more days) and uses it from now on. Returns it so the page can store it. */
  async refresh(): Promise<string> {
    const { session } = await this.send<{ session: string }>("/session/refresh", { method: "POST" });
    this.token = session;
    return session;
  }

  /** The timeline as it is in the repository now, or null when it has never been saved. */
  async timeline(id: string): Promise<{ sha: string; doc: TimelineDoc } | null> {
    try {
      return await this.send<{ sha: string; doc: TimelineDoc }>(`/timelines/${encodeURIComponent(id)}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  }

  /** Saves `doc` over the version `base` (null: it must be new). A 409 ApiError means someone else saved first. */
  saveTimeline(doc: TimelineDoc, base: string | null): Promise<Saved> {
    return this.send<Saved>(`/timelines/${encodeURIComponent(doc.id)}`, { method: "PUT", body: JSON.stringify({ doc, base }) });
  }

  people(): Promise<People> {
    return this.send<People>("/access");
  }

  savePeople(users: AccessRequest[], base: string | null): Promise<People> {
    return this.send<People>("/access", { method: "PUT", body: JSON.stringify({ users, base }) });
  }

  /** A GitHub account by username. */
  lookup(login: string): Promise<{ id: number; login: string }> {
    return this.send<{ id: number; login: string }>(`/users/${encodeURIComponent(login)}`);
  }

  waiting(): Promise<Waiting[]> {
    return this.send<Waiting[]>("/waiting");
  }

  async dismissWaiting(id: number): Promise<void> {
    await this.send(`/waiting/${id}`, { method: "DELETE" });
  }
}

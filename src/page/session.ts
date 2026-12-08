// Who is signed in on this page: the API client, the account's permissions, the username, and the timer that keeps a remembered session fresh.

import type { Api, Me } from "../api/client";

/** The timer functions, injectable so tests need no clock. */
export interface Timers {
  set(fn: () => void, ms: number): number;
  clear(id: number): void;
}

const browserTimers: Timers = {
  set: (fn, ms) => globalThis.setTimeout(fn, ms) as unknown as number,
  clear: (id) => globalThis.clearTimeout(id),
};

export class Session {
  #api: Api | null = null;
  #me: Me | null = null;
  #who = "";
  #timer = 0;
  #generation = 0;

  constructor(private readonly timers: Timers = browserTimers) {}

  /** The client for the signed-in account; null: signed out, or still waiting to be added. */
  get api(): Api | null {
    return this.#api;
  }
  /** The account's permissions; null: signed out, or still waiting to be added. */
  get me(): Me | null {
    return this.#me;
  }
  /** The username of whoever is signed in, also while they wait to be added to the list. "": nobody. */
  get who(): string {
    return this.#who;
  }

  /** The API knows the account: the client, its permissions and its username belong together from here. */
  signIn(client: Api, me: Me): void {
    this.#api = client;
    this.#me = me;
    this.#who = me.login;
  }

  /** Signed in, but nobody has added the account yet. */
  waitForAccess(login: string): void {
    this.clear();
    this.#who = login;
  }

  /** The session ended under the page: forget everything and stop renewing. */
  clear(): void {
    this.cancelRenew();
    this.#api = null;
    this.#me = null;
    this.#who = "";
  }

  /** Runs `fn` after `ms`, replacing a timer that is still pending. */
  scheduleRenew(fn: () => void, ms: number): void {
    this.timers.clear(this.#timer);
    this.#timer = this.timers.set(fn, ms);
  }

  /** Stops renewing. Also invalidates a renewal that is already waiting for the API (see `renewGeneration`). */
  cancelRenew(): void {
    this.#generation++;
    this.timers.clear(this.#timer);
    this.#timer = 0;
  }

  /** Changes whenever renewing is cancelled (sign-out, a newer keepFresh): a pending renewal that sees a new value must drop its result. */
  get renewGeneration(): number {
    return this.#generation;
  }

  /** Offline everyone edits their own copy; online it takes the owner or the edit permission. */
  mayEdit(online: boolean): boolean {
    const me = this.#me;
    return !online || (!!me && (me.owner || me.permissions.includes("edit")));
  }
}

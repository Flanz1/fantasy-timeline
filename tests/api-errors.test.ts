// One rule for an ended session, and renewal for tab-only sessions too.

import { describe, expect, it, vi } from "vitest";
import { ApiError, NotListed } from "../src/api/client";
import { RENEW_BELOW_SECONDS, RENEW_TAB_BELOW_SECONDS, needsRenewal, renewCheckMs } from "../src/api/session";
import { handleApiError, isSignedOut } from "../src/page/api-errors";
import { keepFresh } from "../src/page/renew";
import { Session, type Timers } from "../src/page/session";
import { sign } from "../worker/src/crypto";

const KEY = "k".repeat(40);
const now = () => Math.floor(Date.now() / 1000);
const token = (left: number, remember = false) => sign({ id: 2, login: "ann", exp: now() + left, ...(remember ? { m: 1 } : {}) }, KEY);

describe("handleApiError", () => {
  const sinks = () => ({ signedOut: vi.fn(), show: vi.fn() });

  it("401 means signed out and shows nothing else", () => {
    const s = sinks();
    handleApiError(new ApiError(401, "x"), s, () => "nope");
    expect(s.signedOut).toHaveBeenCalledOnce();
    expect(s.show).not.toHaveBeenCalled();
  });

  it("anything else is shown, with the caller's wording or the error's own", () => {
    const s = sinks();
    handleApiError(new ApiError(500, "boom"), s);
    handleApiError(new ApiError(422, "bad"), s, (e) => `Not saved: ${(e as Error).message}`);
    handleApiError("plain", s);
    expect(s.show.mock.calls.map((c) => c[0])).toEqual(["boom", "Not saved: bad", "plain"]);
    expect(s.signedOut).not.toHaveBeenCalled();
  });

  it("only a 401 ApiError counts as signed out", () => {
    expect(isSignedOut(new ApiError(401, ""))).toBe(true);
    expect(isSignedOut(new ApiError(403, ""))).toBe(false);
    expect(isSignedOut(new NotListed("", "a"))).toBe(false);
    expect(isSignedOut(new Error("401"))).toBe(false);
  });
});

describe("renewing tab-only sessions", () => {
  it("a 12-hour tab session is due once under 6 hours are left", async () => {
    expect(needsRenewal(await token(RENEW_TAB_BELOW_SECONDS - 60))).toBe(true);
    expect(needsRenewal(await token(RENEW_TAB_BELOW_SECONDS + 60))).toBe(false);
    expect(needsRenewal(await token(-60))).toBe(false);
    expect(needsRenewal(await token(RENEW_BELOW_SECONDS - 60, true))).toBe(true);
  });

  it("a tab session is checked hourly, so it is renewed well before it ends", async () => {
    expect(renewCheckMs(await token(3600))).toBe(3600_000);
    expect(renewCheckMs(await token(3600, true))).toBe(6 * 3600_000);
    expect(3600 < RENEW_TAB_BELOW_SECONDS).toBe(true);
  });

  function setup() {
    const pending: Array<[() => void, number]> = [];
    const timers: Timers = {
      set: (fn, ms) => pending.push([fn, ms]),
      clear: (id) => {
        if (id > 0) pending.splice(id - 1, 1, [() => {}, -1]);
      },
    };
    return { session: new Session(timers), pending };
  }

  it("stores the fresh token and checks again in an hour", async () => {
    const { session, pending } = setup();
    const old = await token(3600);
    const fresh = await token(12 * 3600);
    const store = { set: vi.fn() };
    keepFresh(session, { refresh: async () => fresh }, old, store);
    await vi.waitFor(() => expect(pending.length).toBe(1));
    expect(store.set).toHaveBeenCalledWith(fresh);
    expect(pending[0][1]).toBe(3600_000);
  });

  it("an API that returns the same token changes nothing", async () => {
    const { session, pending } = setup();
    const old = await token(3600);
    const store = { set: vi.fn() };
    keepFresh(session, { refresh: async () => old }, old, store);
    await vi.waitFor(() => expect(pending.length).toBe(1));
    expect(store.set).toHaveBeenCalledWith(old);
  });

  it("a failed renewal keeps the old token and tries again later", async () => {
    const { session, pending } = setup();
    const store = { set: vi.fn() };
    keepFresh(session, { refresh: async () => Promise.reject(new Error("offline")) }, await token(3600), store);
    await vi.waitFor(() => expect(pending.length).toBe(1));
    expect(store.set).not.toHaveBeenCalled();
  });

  const live = (pending: Array<[() => void, number]>) => pending.filter(([, ms]) => ms >= 0);
  const later = () => new Promise((r) => setTimeout(r, 0));

  it("signing out during a refresh that resolves stores nothing and arms no timer", async () => {
    const { session, pending } = setup();
    let done!: (t: string) => void;
    const store = { set: vi.fn() };
    keepFresh(session, { refresh: () => new Promise<string>((r) => (done = r)) }, await token(3600), store);
    session.clear();
    done(await token(12 * 3600));
    await later();
    expect(store.set).not.toHaveBeenCalled();
    expect(live(pending)).toEqual([]);
  });

  it("signing out during a refresh that fails arms no timer", async () => {
    const { session, pending } = setup();
    let fail!: (e: Error) => void;
    keepFresh(session, { refresh: () => new Promise<string>((_, r) => (fail = r)) }, await token(3600), { set: vi.fn() });
    session.clear();
    fail(new Error("offline"));
    await later();
    expect(live(pending)).toEqual([]);
  });

  it("a second keepFresh replaces the first: only the newer one stores and schedules", async () => {
    const { session, pending } = setup();
    let first!: (t: string) => void;
    const store = { set: vi.fn() };
    const stale = await token(12 * 3600 - 1);
    const newer = await token(3 * 3600);
    keepFresh(session, { refresh: () => new Promise<string>((r) => (first = r)) }, await token(3600), store);
    keepFresh(session, { refresh: async () => newer }, await token(3600), store);
    await vi.waitFor(() => expect(store.set).toHaveBeenCalledWith(newer));
    first(stale);
    await later();
    expect(store.set).toHaveBeenCalledTimes(1);
    expect(live(pending)).toHaveLength(1);
  });

  it("does not ask while plenty is left", async () => {
    const { session, pending } = setup();
    const refresh = vi.fn();
    keepFresh(session, { refresh }, await token(11 * 3600), { set: vi.fn() });
    await vi.waitFor(() => expect(pending.length).toBe(1));
    expect(refresh).not.toHaveBeenCalled();
  });
});

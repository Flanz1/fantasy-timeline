import { describe, expect, it } from "vitest";
import type { Api, Me } from "../src/api/client";
import { Session, type Timers } from "../src/app/session";

function fakeTimers() {
  let next = 1;
  const pending = new Map<number, () => void>();
  const cleared: number[] = [];
  const timers: Timers = {
    set: (fn) => {
      pending.set(next, fn);
      return next++;
    },
    clear: (id) => {
      cleared.push(id);
      pending.delete(id);
    },
  };
  return { timers, pending, cleared };
}

const client = {} as Api;
const me = (over: Partial<Me> = {}): Me => ({ login: "ana", owner: false, permissions: [], ...over }) as Me;

describe("Session", () => {
  it("starts signed out", () => {
    const s = new Session(fakeTimers().timers);
    expect([s.api, s.me, s.who]).toEqual([null, null, ""]);
  });

  it("signing in sets the client, the account and the name together", () => {
    const s = new Session(fakeTimers().timers);
    const m = me();
    s.signIn(client, m);
    expect(s.api).toBe(client);
    expect(s.me).toBe(m);
    expect(s.who).toBe("ana");
  });

  it("waiting for access sets only the name", () => {
    const s = new Session(fakeTimers().timers);
    s.waitForAccess("bo");
    expect([s.api, s.me, s.who]).toEqual([null, null, "bo"]);
  });

  it("clearing forgets everything and cancels a pending timer", () => {
    const t = fakeTimers();
    const s = new Session(t.timers);
    s.signIn(client, me());
    s.scheduleRenew(() => {}, 1000);
    expect(t.pending.size).toBe(1);
    s.clear();
    expect([s.api, s.me, s.who]).toEqual([null, null, ""]);
    expect(t.pending.size).toBe(0);
  });

  it("scheduling replaces a previous timer", () => {
    const t = fakeTimers();
    const s = new Session(t.timers);
    let ran = "";
    s.scheduleRenew(() => (ran += "a"), 1);
    s.scheduleRenew(() => (ran += "b"), 1);
    expect(t.pending.size).toBe(1);
    for (const fn of t.pending.values()) fn();
    expect(ran).toBe("b");
  });

  it("cancelling without a timer is harmless", () => {
    const s = new Session(fakeTimers().timers);
    expect(() => s.cancelRenew()).not.toThrow();
  });

  describe("mayEdit", () => {
    it("offline: always", () => {
      expect(new Session(fakeTimers().timers).mayEdit(false)).toBe(true);
    });
    it("signed-in owner", () => {
      const s = new Session(fakeTimers().timers);
      s.signIn(client, me({ owner: true }));
      expect(s.mayEdit(true)).toBe(true);
    });
    it("edit permission", () => {
      const s = new Session(fakeTimers().timers);
      s.signIn(client, me({ permissions: ["edit"] }));
      expect(s.mayEdit(true)).toBe(true);
    });
    it("no edit permission", () => {
      const s = new Session(fakeTimers().timers);
      s.signIn(client, me({ permissions: ["users"] }));
      expect(s.mayEdit(true)).toBe(false);
    });
    it("signed out or waiting", () => {
      const s = new Session(fakeTimers().timers);
      expect(s.mayEdit(true)).toBe(false);
      s.waitForAccess("bo");
      expect(s.mayEdit(true)).toBe(false);
    });
  });
});

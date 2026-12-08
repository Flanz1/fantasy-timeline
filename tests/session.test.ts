// What the page reads from its own session token: where to keep it and when to renew it.

import { describe, expect, it } from "vitest";
import { RENEW_BELOW_SECONDS, needsRenewal, sessionRemembers, tokenInfo } from "../src/api/session";
import { sign } from "../worker/src/crypto";

const KEY = "k".repeat(40);
const now = 1_800_000_000;

describe("the session token, as the page sees it", () => {
  it("reads the expiry and the remember mark of a token the API signed", async () => {
    const short = await sign({ id: 2, login: "ann", exp: now + 3600 }, KEY);
    const long = await sign({ id: 2, login: "änn-✓", m: 1, exp: now + 30 * 86400 }, KEY);
    expect(tokenInfo(short)).toEqual({ exp: now + 3600, remember: false });
    expect(tokenInfo(long)).toEqual({ exp: now + 30 * 86400, remember: true });
    expect(sessionRemembers(long)).toBe(true);
  });

  it("makes nothing of anything else", () => {
    for (const bad of ["", "abc", "e30.sig", "!!!.???"]) expect(tokenInfo(bad), bad).toBeNull();
    expect(sessionRemembers("abc")).toBe(false);
  });

  it("renews a session that has used up part of its time and has not expired", async () => {
    const token = (left: number, m?: 1) => sign({ id: 2, login: "ann", ...(m ? { m } : {}), exp: now + left }, KEY);
    expect(needsRenewal(await token(RENEW_BELOW_SECONDS - 60, 1), now)).toBe(true);
    expect(needsRenewal(await token(RENEW_BELOW_SECONDS + 60, 1), now)).toBe(false);
    expect(needsRenewal(await token(-60, 1), now)).toBe(false);
    expect(needsRenewal(await token(3600), now)).toBe(true); // a tab-only session is renewed too, once under 6 hours are left
    expect(needsRenewal(await token(7 * 3600), now)).toBe(false);
  });
});

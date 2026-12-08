/**
 * Timeline API account routes (worker/src/account.ts): the signed-in person's /session, the waiting list of people
 * not on the access list yet (/waiting), and looking an account up by username (/users). Setup: tests/worker-harness.ts.
 */
import { describe, expect, it } from "vitest";
import { NEW, ann, call, cat, owner, useTimelineApi, waiting } from "./worker-harness";

useTimelineApi();

describe("sessions", () => {
  it("gives the owner everything without being listed", async () => {
    expect((await call("GET", "/session", { as: owner })).body).toMatchObject({ owner: true, permissions: ["edit", "delete", "users"] });
  });

  it("puts someone who is not listed on the waiting list, once, and only from the sign-in check", async () => {
    const r = await call("GET", "/timelines", { as: [NEW, "newcomer"] });
    expect(r.status).toBe(403);
    expect(waiting.data.size).toBe(0);
    const s = await call("GET", "/session", { as: [NEW, "newcomer"] });
    expect(s.status).toBe(403);
    expect(s.body).toMatchObject({ notListed: true, login: "newcomer" });
    await call("GET", "/session", { as: [NEW, "newcomer"] });
    expect([...waiting.data.keys()]).toEqual([`w:${NEW}`]);
    const list = await call("GET", "/waiting", { as: cat });
    expect(list.body).toEqual([expect.objectContaining({ id: NEW, login: "newcomer" })]);
    expect((await call("GET", "/waiting", { as: ann })).status).toBe(403);
    expect((await call("DELETE", `/waiting/${NEW}`, { as: cat })).status).toBe(204);
    expect(waiting.data.size).toBe(0);
  });
});

describe("the people list", () => {
  it("looks an account up by username", async () => {
    expect((await call("GET", "/users/Newcomer", { as: cat })).body).toEqual({ id: NEW, login: "newcomer" });
    expect((await call("GET", "/users/nobody", { as: cat })).status).toBe(404);
    expect((await call("GET", "/users/some-org", { as: cat })).status).toBe(400);
    expect((await call("GET", "/users/newcomer", { as: ann })).status).toBe(403);
  });
});

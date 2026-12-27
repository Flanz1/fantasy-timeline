/**
 * Timeline API access-list routes (worker/src/people.ts, rules in src/core/access.ts): who sees the people list, adding
 * someone, what a manager may hand out, and the lists that are refused. Setup: tests/worker-harness.ts.
 */
import { describe, expect, it } from "vitest";
import type { AccessFile } from "../src/core/access";
import { ANN, BEN, CAT, NEW, OWNER, ann, call, cat, doc, gh, owner, useTimelineApi, waiting } from "./worker-harness";

useTimelineApi();

describe("the people list", () => {
  const sha = () => gh.files.get("content/access.json")!.sha;
  const listed = () => (JSON.parse(gh.text("content/access.json")!) as AccessFile).users;
  const current = () => listed().map((u) => ({ id: u.id, permissions: u.permissions }));

  it("is shown only to those who manage people", async () => {
    expect((await call("GET", "/access", { as: ann })).status).toBe(403);
    const r = await call("GET", "/access", { as: cat });
    expect(r.body).toMatchObject({ sha: sha(), owner: OWNER });
    expect(r.body.users).toHaveLength(3);
  });

  it("adds someone under the name GitHub has for their id, and takes them off the waiting list", async () => {
    await call("GET", "/session", { as: [NEW, "newcomer"] });
    expect(waiting.data.size).toBe(1);
    const r = await call("PUT", "/access", { as: cat, body: { users: [...current(), { id: NEW, login: "owner", permissions: ["edit"] }], base: sha() } });
    expect(r.status).toBe(200);
    expect(listed().at(-1)).toMatchObject({ id: NEW, login: "newcomer", permissions: ["edit"], addedBy: "cat" });
    expect(listed().at(-1)!.added).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(listed()[0]).toEqual({ id: ANN, login: "ann", permissions: ["edit"] });
    expect(waiting.data.size).toBe(0);
    expect(gh.commits[0]).toMatchObject({ path: "content/access.json", author: { name: "cat" } });
    // The newcomer can save at once.
    expect((await call("PUT", "/timelines/inara", { as: [NEW, "newcomer"], body: { doc: doc(), base: null } })).status).toBe(201);
  });

  it("lets a manager hand out only what they hold, and never touch themselves or the owner", async () => {
    const put = (users: unknown[], as = cat) => call("PUT", "/access", { as, body: { users, base: sha() } });
    const withBen = (permissions: string[]) => current().map((u) => (u.id === BEN ? { ...u, permissions } : u));
    expect((await put(withBen(["delete"]))).status).toBe(403);
    expect((await put(current().map((u) => (u.id === CAT ? { ...u, permissions: ["edit", "users", "delete"] } : u)))).status).toBe(403);
    expect((await put(current().filter((u) => u.id !== CAT))).status).toBe(403);
    expect((await put([...current(), { id: OWNER, permissions: [] }])).status).toBe(403);
    expect((await put(withBen(["edit"]), ann)).status).toBe(403);
    expect(gh.commits).toHaveLength(0);
    expect((await put(withBen(["edit"]))).status).toBe(200);
    expect((await put(current().filter((u) => u.id !== BEN))).status).toBe(200);
    // Saving the list as it is writes nothing.
    const commits = gh.commits.length;
    expect((await put(current(), owner)).body).toMatchObject({ unchanged: true });
    expect(gh.commits).toHaveLength(commits);
    // Someone who holds a permission Cat lacks is out of her reach altogether.
    expect((await put(current().filter((u) => u.id !== ANN))).status).toBe(200);
    expect((await put([...current(), { id: ANN, permissions: ["edit", "delete"] }], owner)).status).toBe(200);
    expect((await put(current().filter((u) => u.id !== ANN))).status).toBe(403);
  });

  it("refuses a list that would not match its schema, with every schema error", async () => {
    // An entry already in the file carries a field the schema doesn't know; the API keeps it as it was.
    gh.put("content/access.json", JSON.stringify({ users: [{ id: ANN, login: "ann", permissions: ["edit"], nickname: "Annie" }, { id: BEN, login: "ben", permissions: [] }] }));
    const r = await call("PUT", "/access", { as: owner, body: { users: [{ id: ANN, permissions: ["edit"] }, { id: BEN, permissions: ["edit"] }], base: sha() } });
    expect(r.status).toBe(422);
    expect(r.body).toEqual({
      message: `The people list doesn't match its schema: users.0 has an unknown field "nickname".`,
      schemaErrors: [`content/access.json: users.0 has an unknown field "nickname"`],
    });
    expect(gh.commits).toHaveLength(0);
  });

  it("is neither shown nor replaced while the file can't be read, so nobody is dropped from it", async () => {
    for (const broken of [`{"users": [{"id": ${ANN}, "login": "ann", "permissions": ["edit"]},]}`, "{}"]) {
      gh.put("content/access.json", broken);
      const read = await call("GET", "/access", { as: owner });
      expect(read.status).toBe(502);
      expect(read.body.message).toMatch(/content\/access\.json/);
      expect((await call("PUT", "/access", { as: owner, body: { users: [{ id: BEN, permissions: ["edit"] }], base: sha() } })).status).toBe(502);
      expect(gh.text("content/access.json")).toBe(broken);
    }
    expect(gh.commits).toHaveLength(0);
  });

  it("starts empty when there is no file yet", async () => {
    gh.files.delete("content/access.json");
    expect((await call("GET", "/access", { as: owner })).body).toMatchObject({ users: [], sha: null });
    expect((await call("PUT", "/access", { as: owner, body: { users: [{ id: BEN, permissions: ["edit"] }], base: null } })).status).toBe(200);
  });

  it("refuses a stale list, a doubled person, a made-up permission or an account that does not exist", async () => {
    const put = (users: unknown[], base: string | null = sha()) => call("PUT", "/access", { as: owner, body: { users, base } });
    expect((await put(current(), "f".repeat(40))).status).toBe(409);
    expect((await put([...current(), current()[0]])).status).toBe(403);
    expect((await put([{ id: ANN, permissions: ["admin"] }])).status).toBe(403);
    expect((await put([{ id: 4242, permissions: [] }])).status).toBe(422);
    expect((await put([{ id: 90, permissions: [] }])).status).toBe(422);
    expect((await put("everyone" as unknown as unknown[])).status).toBe(400);
    for (const bad of ["abc", "F".repeat(40), "f".repeat(41), 42]) {
      const r = await call("PUT", "/access", { as: owner, body: { users: current(), base: bad } });
      expect(r.status, String(bad)).toBe(400);
      expect(r.body.message).toBe("Bad base.");
    }
    expect(gh.commits).toHaveLength(0);
  });
});

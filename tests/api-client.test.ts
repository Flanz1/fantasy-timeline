// How the API client turns answers into errors: what the page can rely on when a request fails.

import { afterEach, describe, expect, it, vi } from "vitest";
import { Api, ApiError, NotListed } from "../src/api/client";

const reply = (status: number, body?: string) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body ?? null, { status })));
const json = (status: number, o: unknown) => reply(status, JSON.stringify(o));
const fail = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

afterEach(() => vi.unstubAllGlobals());

describe("Api error mapping", () => {
  const api = new Api("https://api.test", "tok");

  it("401 is an ApiError with the API's own message", async () => {
    json(401, { message: "You're signed out." });
    const e = (await fail(api.me())) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e).not.toBeInstanceOf(NotListed);
    expect([e.status, e.message]).toEqual([401, "You're signed out."]);
  });

  it("403 with notListed is NotListed carrying the login", async () => {
    json(403, { message: "Not on the list.", notListed: true, login: "ana" });
    const e = (await fail(api.me())) as NotListed;
    expect(e).toBeInstanceOf(NotListed);
    expect([e.status, e.login, e.message]).toEqual([403, "ana", "Not on the list."]);
  });

  it("403 without notListed stays a plain ApiError", async () => {
    json(403, { message: "No." });
    const e = await fail(api.people());
    expect(e).toBeInstanceOf(ApiError);
    expect(e).not.toBeInstanceOf(NotListed);
  });

  it("409 keeps the whole body so the page can see the conflict", async () => {
    json(409, { message: "Changed.", conflict: true });
    const e = (await fail(api.saveTimeline({ id: "x" } as never, "abc"))) as ApiError;
    expect([e.status, e.body.conflict]).toEqual([409, true]);
  });

  it("422 keeps the list of errors", async () => {
    json(422, { message: "Not valid.", errors: ["a", "b"] });
    const e = (await fail(api.saveTimeline({ id: "x" } as never, null))) as ApiError;
    expect([e.status, e.body.errors]).toEqual([422, ["a", "b"]]);
  });

  it("a network failure is status 0 with a readable message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const e = (await fail(api.me())) as ApiError;
    expect(e.status).toBe(0);
    expect(e.message).toMatch(/Couldn't reach the timeline API/);
  });

  it("a non-JSON error body gets a generic message with the status", async () => {
    reply(502, "<html>Bad gateway</html>");
    const e = (await fail(api.me())) as ApiError;
    expect([e.status, e.message, e.body]).toEqual([502, "The timeline API answered 502.", {}]);
  });

  it("a missing timeline (404) is null, other errors pass through", async () => {
    json(404, { message: "none" });
    expect(await api.timeline("x")).toBeNull();
    json(500, { message: "boom" });
    expect(((await fail(api.timeline("x"))) as ApiError).status).toBe(500);
  });

  it("sends the token only in the Authorization header", async () => {
    json(200, { login: "ana" });
    await api.me();
    const [url, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.test/session");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
  });
});

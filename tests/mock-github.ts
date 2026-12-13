// An in-memory GitHub for the timeline API's tests: the handful of endpoints the Worker (worker/src/) calls, over one
// repository's files. Pass `mock.fetch` to handle() as its upstream.

export interface MockCommit {
  path: string;
  message: string;
  author: { name: string; email: string };
  deleted: boolean;
}

export interface MockAccount {
  id: number;
  login: string;
  type?: "User" | "Organization" | "Bot";
}

/** In chunks: spreading a whole large file into one call overflows the argument limit. */
function b64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export class MockGitHub {
  readonly files = new Map<string, { text: string; sha: string }>();
  readonly commits: MockCommit[] = [];
  readonly accounts: MockAccount[] = [];
  /** OAuth codes the sign-in accepts, and whose account each one is. */
  readonly codes = new Map<string, number>();
  /** Every request made, as "METHOD url". */
  readonly calls: string[] = [];
  /** Files GitHub serves without their content, as it does over 1 MB. */
  readonly big = new Set<string>();
  private n = 0;

  constructor(readonly repo: string) {}

  private sha(): string {
    return (++this.n).toString(16).padStart(40, "0");
  }

  put(path: string, text: string): string {
    const sha = this.sha();
    this.files.set(path, { text, sha });
    return sha;
  }

  text(path: string): string | undefined {
    return this.files.get(path)?.text;
  }

  readonly fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const method = init.method ?? "GET";
    this.calls.push(`${method} ${url}`);
    const u = new URL(url);
    const auth = new Headers(init.headers).get("Authorization") ?? "";
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};

    if (u.origin === "https://github.com" && u.pathname === "/login/oauth/access_token") {
      const id = this.codes.get(String(body.code));
      return id === undefined ? reply(200, { error: "bad_verification_code" }) : reply(200, { access_token: `user-${id}` });
    }
    if (u.origin !== "https://api.github.com") return reply(404, { message: "Not Found" });
    const p = u.pathname;
    const root = `/repos/${this.repo}`;

    if (p === "/user") {
      const who = this.accounts.find((a) => auth === `Bearer user-${a.id}`);
      return who ? reply(200, { id: who.id, login: who.login, type: who.type ?? "User" }) : reply(401, { message: "Bad credentials" });
    }
    let m: RegExpExecArray | null;
    if ((m = /^\/user\/(\d+)$/.exec(p)) || (m = /^\/users\/([^/]+)$/.exec(p))) {
      const who = this.accounts.find((a) => String(a.id) === m![1] || a.login.toLowerCase() === m![1].toLowerCase());
      return who ? reply(200, { id: who.id, login: who.login, type: who.type ?? "User" }) : reply(404, { message: "Not Found" });
    }
    if (p === `${root}/installation`) return reply(200, { id: 7 });
    if (p === "/app/installations/7/access_tokens") return reply(201, { token: "installation-token", expires_at: new Date(Date.now() + 3600_000).toISOString() });
    if (auth !== "Bearer installation-token") return reply(401, { message: "Bad credentials" });

    if ((m = /^\/git\/blobs\/([0-9a-f]{40})$/.exec(p.slice(root.length))) && p.startsWith(root)) {
      const f = [...this.files.values()].find((x) => x.sha === m![1]);
      return f ? reply(200, { sha: f.sha, content: b64(f.text), encoding: "base64" }) : reply(404, { message: "Not Found" });
    }
    if (p.startsWith(`${root}/contents/`)) {
      const path = p.slice(`${root}/contents/`.length);
      const cur = this.files.get(path);
      if (method === "GET") {
        if (cur) return reply(200, { type: "file", name: path.split("/").pop(), path, sha: cur.sha, ...(this.big.has(path) ? { content: "", encoding: "none" } : { content: b64(cur.text), encoding: "base64" }) });
        const inside = [...this.files].filter(([k]) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes("/"));
        return inside.length ? reply(200, inside.map(([k, f]) => ({ type: "file", name: k.split("/").pop(), path: k, sha: f.sha }))) : reply(404, { message: "Not Found" });
      }
      const commit: MockCommit = { path, message: String(body.message), author: body.author as MockCommit["author"], deleted: method === "DELETE" };
      if (method === "PUT") {
        if (cur && body.sha === undefined) return reply(422, { message: '"sha" wasn\'t supplied.' });
        if ((cur?.sha ?? undefined) !== body.sha) return reply(409, { message: "does not match" });
        const sha = this.put(path, unb64(String(body.content)));
        this.commits.push(commit);
        return reply(cur ? 200 : 201, { content: { sha }, commit: { sha: this.sha() } });
      }
      if (method === "DELETE") {
        if (!cur) return reply(404, { message: "Not Found" });
        if (cur.sha !== body.sha) return reply(409, { message: "does not match" });
        this.files.delete(path);
        this.commits.push(commit);
        return reply(200, { content: null, commit: { sha: this.sha() } });
      }
    }
    return reply(404, { message: "Not Found" });
  };
}

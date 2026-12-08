/** The timeline API's shared types: its bindings (Env), the upstream fetch, the session token's payload, and HttpError. */
import type { RateLimiter } from "./ratelimit";

export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number; metadata?: unknown }): Promise<void>;
  delete(key: string): Promise<void>;
  list(opts?: { prefix?: string; limit?: number; cursor?: string }): Promise<{ keys: { name: string; metadata?: unknown }[]; list_complete?: boolean; cursor?: string }>;
}

export interface Env {
  /** owner/name of the repository the timelines are kept in. */
  REPO: string;
  /** Branch the API writes to (the one GitHub Pages deploys). */
  BRANCH?: string;
  /** GitHub account id of the repository owner: always has every permission. */
  OWNER_ID: string;
  /** Comma-separated URL prefixes the sign-in may return to (the site's address, e.g. https://timeline.garmeley.com/). */
  SITE_URLS: string;
  APP_ID: string;
  APP_PRIVATE_KEY: string;
  APP_CLIENT_ID: string;
  APP_CLIENT_SECRET: string;
  /** Random secret (32+ characters) that signs sessions. Changing it signs everyone out. */
  SESSION_KEY: string;
  /** People who signed in but aren't on the list yet, shown in the People dialog. Optional. */
  WAITING?: KV;
  /** Cloudflare rate-limiting binding (wrangler.toml). Optional: each Worker instance also counts on its own. */
  RATE_LIMITER?: RateLimiter;
  /** The stricter binding for the sign-in endpoints (/auth/*). Optional: without it they count against RATE_LIMITER. */
  AUTH_RATE_LIMITER?: RateLimiter;
}

export type Upstream = (url: string, init?: RequestInit) => Promise<Response>;

export interface Session {
  id: number;
  login: string;
  exp: number;
  /** 1 when the person ticked "Keep me signed in". */
  m?: 1;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Cloudflare Worker entry for the timeline API (see handler.ts). */
import { handle, type Env } from "./handler";

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env, (url, init) => fetch(url, init));
  },
};

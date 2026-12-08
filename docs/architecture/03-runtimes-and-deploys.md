# 3 · Runtimes and deploys

**How to read this.** Each box is a place code runs; each arrow is what reaches it and how. The left half is the static
site (GitHub Pages, rebuilt from `master` by `deploy.yml`), the right half the timeline API (a Cloudflare Worker, deployed
from `master` by `api.yml` when `worker/`, `src/core/` or the schemas change). Pull requests only run `ci.yml`; nothing is
deployed from a branch. Solid arrows are requests at run time, dashed arrows are builds and deploys. Drawn as of
`master` at `c8904f3`.

```mermaid
flowchart LR
  subgraph browser["Reader's browser"]
    page["timeline page<br/>index.html + src/main.ts"]
    globeFrame["globe iframe<br/>src/view/infobox.ts"]
    store[("localStorage<br/>demo copy, drafts, theme, session")]
  end

  subgraph pages["GitHub Pages · timeline.garmeley.com"]
    dist["dist/ index.html, assets<br/>timelines/index.json, timelines/ID.json<br/>v/ID/index.html"]
  end

  subgraph cf["Cloudflare · timeline-api.garmeley.com"]
    worker["Worker fantasy-timeline-api<br/>worker/src/index.ts → handler.ts<br/>routes in auth, account, timelines, people"]
    kv[("KV WAITING<br/>people waiting to be listed")]
    rl[("rate limits<br/>RATE_LIMITER 900/min, AUTH_RATE_LIMITER 20/min")]
  end

  subgraph gh["GitHub"]
    repo[("Flanz1/fantasy-timeline<br/>master: content/timelines, content/access.json")]
    app["GitHub App<br/>OAuth sign-in + installation token"]
    ci["Actions<br/>ci.yml · deploy.yml · api.yml"]
  end

  wiki["Obsidian Publish<br/>publish-01.obsidian.md"]
  globe["world-globe-embed<br/>editor.garmeley.com"]

  page -->|"GET page, timelines/ID.json"| dist
  page <-->|"edits, theme, token"| store
  page -->|"sign in, read newest, save · VITE_API only"| worker
  page -->|"wiki excerpt fetch"| wiki
  globeFrame -->|"iframe src = globeUrl"| globe
  worker --> kv
  worker --> rl
  worker -->|"OAuth code exchange, /user"| app
  worker -->|"read and commit content/ as the App"| repo

  repo -. "push to master" .-> ci
  ci -. "deploy.yml: validate, check, build, generate-pages" .-> dist
  ci -. "api.yml: worker tests, wrangler deploy" .-> worker
```

## Workflows

| Workflow | Runs on | Does | Deploys to |
|---|---|---|---|
| [`ci.yml`](../../.github/workflows/ci.yml) | every pull request, manual | job `check`: `npm ci`, `validate`, `check` (typecheck + vitest), `build`; job `e2e`: the Playwright browser check of the built demo page | nothing |
| [`deploy.yml`](../../.github/workflows/deploy.yml) | push to `master` (merged PRs and every save from the page), manual | the same checks, then `build` with `VITE_API` = repo variable `API_URL` | GitHub Pages (skips with a notice until Pages is on) |
| [`api.yml`](../../.github/workflows/api.yml) | push to `master` touching `worker/**`, `src/core/**`, `schema/*.schema.json` | worker tests, `wrangler deploy` with the App and session secrets | Cloudflare Worker (skips with a notice until the secrets are set) |

Without `VITE_API` (local `npm run dev`, CI builds, forks) the page never talks to the Worker: edits stay in
`localStorage` and leave through Export.

## Files

- [index.html](../../index.html), [src/main.ts](../../src/main.ts) — the page; `API_URL` from `VITE_API` at `src/main.ts:34`
- [scripts/generate-pages.mjs](../../scripts/generate-pages.mjs) — writes `dist/timelines/` and `dist/v/<id>/` after `vite build`
- [worker/wrangler.toml](../../worker/wrangler.toml) — route, `[vars]` (`REPO`, `BRANCH`, `OWNER_ID`, `SITE_URLS`), KV and rate-limit bindings
- [worker/src/index.ts](../../worker/src/index.ts), [worker/src/handler.ts](../../worker/src/handler.ts) — the API: `handler.ts` is the router; the routes are in `auth.ts`, `account.ts`, `timelines.ts` and `people.ts`, and the shared pieces in `types.ts`, `http.ts`, `github.ts` and `session.ts`
- [src/view/infobox.ts](../../src/view/infobox.ts), [src/view/links.ts](../../src/view/links.ts) — the globe iframe and the wiki excerpt
- [docs/backend.md](../backend.md) — secrets, variables and one-time setup

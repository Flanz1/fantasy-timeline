# 3 · Runtimes and deploys

**How to read this.** Each box is a place code runs; each arrow is what reaches it and how. The left half is the static
site (GitHub Pages, rebuilt from `master` by `deploy.yml`), the right half the timeline API (a Cloudflare Worker, deployed
from `master` by `api.yml` when `worker/`, `src/core/`, the schemas or the validator build change). Pull requests run
`ci.yml`, and `api.yml`'s secret-free `test` job when they touch the same paths; nothing is deployed from a branch.
Solid arrows are requests at run time, dashed arrows are builds, tests and deploys. Drawn after the round-2 fixes.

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
  ci -. "api.yml: test job, then deploy job on master only" .-> worker
```

## Workflows

| Workflow | Runs on | Does | Deploys to |
|---|---|---|---|
| [`ci.yml`](../../.github/workflows/ci.yml) | every pull request, manual | job `changes`: decides whether the browser check is needed; job `check`: `npm ci`, `validate` (schemas only), `check` (typecheck + vitest, which includes the model rules), `build`; job `e2e`: the Playwright browser check of the built demo page, skipped (and reported as skipped) on a pull request that changes only `docs/` or `.md` files | nothing |
| [`deploy.yml`](../../.github/workflows/deploy.yml) | push to `master` (merged PRs and every save from the page), manual | the same checks, then `build` with `VITE_API` = repo variable `API_URL` | GitHub Pages (skips with a notice until Pages is on; fails instead once the repo variable `PAGES_DEPLOY_REQUIRED` is `true`) |
| [`api.yml`](../../.github/workflows/api.yml) | pull request or push to `master` touching `worker/**`, `src/core/**`, `schema/*.schema.json`, `scripts/build-worker-validators.mjs`, `package.json`, `package-lock.json`, `tsconfig.json` or the workflow itself; manual | job `test` (no secrets, always runs): typecheck and the worker tests. Job `deploy` (needs `test`, `master` pushes only, the only job that reads secrets): `wrangler deploy` with the App and session secrets | Cloudflare Worker (the `deploy` job skips with a notice until the secrets are set; fails instead once the repo variable `API_DEPLOY_REQUIRED` is `true`) |
| [`copies.yml`](../../.github/workflows/copies.yml) "Hand-kept copies" | pull request touching a copy (path filter), Mondays 06:17, dispatch | [`check-copies.mjs`](../../scripts/check-copies.mjs) (world-globe-embed's script, kept by hand): compares the copies in `scripts/hand-kept-copies.json` with world-globe-embed's public files; warning annotations, never a failure ([diagram 2](02-embed-contract.md#hand-kept-copies)) | nothing |

Without `VITE_API` (local `npm run dev`, CI builds, forks) the page never talks to the Worker: edits stay in
`localStorage` and leave through Export.

## Files

- [index.html](../../index.html), [src/main.ts](../../src/main.ts), [src/page/env.ts](../../src/page/env.ts) — the page; `API_URL` from `VITE_API` in `src/page/env.ts:12`
- [scripts/generate-pages.mjs](../../scripts/generate-pages.mjs) — writes `dist/timelines/` and `dist/v/<id>/` after `vite build`
- [worker/wrangler.toml](../../worker/wrangler.toml) — route, `[vars]` (`REPO`, `BRANCH`, `OWNER_ID`, `SITE_URLS`), KV and rate-limit bindings
- [worker/src/index.ts](../../worker/src/index.ts), [worker/src/handler.ts](../../worker/src/handler.ts) — the API: `handler.ts` is the router; the routes are in `auth.ts`, `account.ts`, `timelines.ts` and `people.ts`, and the shared pieces in `types.ts`, `http.ts`, `github.ts` and `session.ts`; an unexpected error is logged (`logError`) and answered with a plain 500
- [src/view/infobox.ts](../../src/view/infobox.ts), [src/view/links.ts](../../src/view/links.ts) — the globe iframe and the wiki excerpt
- [.github/workflows/](../../.github/workflows) — `ci.yml`, `deploy.yml`, `api.yml`, `copies.yml`
- [docs/backend.md](../backend.md) — secrets, variables (including the two `…_DEPLOY_REQUIRED` switches) and one-time setup

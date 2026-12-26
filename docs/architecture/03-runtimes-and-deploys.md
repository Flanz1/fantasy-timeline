# 3 · Runtimes and deploys

**How to read this.** Each box is a place code runs; each arrow is what reaches it and how. The left half is the static
site (GitHub Pages, rebuilt from `master` by `deploy.yml`), the right half the timeline API (a Cloudflare Worker, deployed
from `master` by `api.yml` when `worker/`, `src/core/`, the schemas or the validator build change). Pull requests run
`ci.yml` (which calls `e2e.yml`); nothing is deployed from a branch. `deploy.yml` publishes `master` only after the browser check has passed on that commit.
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
    ci["Actions<br/>ci.yml · e2e.yml · deploy.yml · api.yml"]
  end

  wiki["Quartz wiki (GitHub Pages)<br/>wiki.garmeley.com"]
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
  ci -. "deploy.yml: e2e, check and build at the same time, then deploy<br/>(e2e and check only if the merged PR did not pass them on the same files)" .-> dist
  ci -. "api.yml: test job, then deploy job on master only" .-> worker
  ci -. "a failed or timed-out master run opens an issue; the next good run closes it" .-> repo
  ci -. "wiki-theme.yml: daily, a pull request when the wiki's colours change" .-> repo
```

## Workflows

| Workflow | Runs on | Does | Deploys to |
|---|---|---|---|
| [`ci.yml`](../../.github/workflows/ci.yml) | every pull request, manual | job `check`: setup, `validate` (schemas only), `check` (typecheck + ESLint + vitest, which includes the model rules), `bundle` (the build without a second typecheck); job `e2e`: calls `e2e.yml` at the same time as `check` (on a pull request that changes only `docs/` or `.md` files its shards end after a few seconds without opening a browser) | nothing |
| [`e2e.yml`](../../.github/workflows/e2e.yml) | called by `ci.yml` and `deploy.yml`, manual | the Playwright browser check of the built demo page (reading and edit mode, headless Chromium), in four shards (`e2e (1/4)` … `e2e (4/4)`) on four runners at once. Chromium is installed on the runner by `npx playwright install --only-shell chromium`, which takes the version `package-lock.json` installs, so a Dependabot bump moves the browser too; no container image | nothing |
| [`deploy.yml`](../../.github/workflows/deploy.yml) | push to `master` (merged PRs and every save from the page), manual | jobs `e2e` (calls `e2e.yml` on the commit being deployed), `test` (typecheck, ESLint, vitest) and `build` (`validate`, then the build with `VITE_API` = repo variable `API_URL`, uploaded as the Pages artifact) run at the same time; `deploy` publishes only when `e2e` and `test` have passed | GitHub Pages (skips with a notice until Pages is on; fails instead once the repo variable `PAGES_DEPLOY_REQUIRED` is `true`). A failed or timed-out `master` run opens (or comments on) the issue "Deploy failed"; the next run whose `deploy` succeeds closes it. |
| [`api.yml`](../../.github/workflows/api.yml) | push to `master` touching `worker/**`, `src/core/**`, `schema/*.schema.json`, `scripts/build-worker-validators.mjs`, `package.json`, `package-lock.json`, `tsconfig.json` or the workflow itself; manual | job `test` (no secrets, always runs): typecheck and the worker tests, which `ci.yml` already ran on the pull request. Job `deploy` (needs `test`, `master` pushes only, the only job that reads secrets): `wrangler deploy` with the App and session secrets | Cloudflare Worker (the `deploy` job skips with a notice until the secrets are set; fails instead once the repo variable `API_DEPLOY_REQUIRED` is `true`). A failed or timed-out `master` run opens (or comments on) the issue "Timeline API deploy failed"; the next run that deploys the Worker closes it. |
| [`wiki-theme.yml`](../../.github/workflows/wiki-theme.yml) "Wiki theme" | daily 05:23, dispatch, pull request touching the sync (path filter) | job `sync` ([`sync-wiki-theme.mjs`](../../scripts/sync-wiki-theme.mjs), no npm: reads the wiki's `quartz/styles/custom.scss` from LoopSimon/Garmeley, read only, and writes `src/css/wiki-theme.gen.css`); job `pr` (not on pull requests): opens or updates the pull request on `bot/wiki-theme` when the colours changed and starts `ci.yml` on it, or closes it when they match `master` again; job `report`: the "Wiki theme sync failed" issue, closed by the next run that reads the colours ([docs/wiki-theme.md](../wiki-theme.md)) | the `bot/wiki-theme` branch and its pull request, issues |
| [`copies.yml`](../../.github/workflows/copies.yml) "Hand-kept copies" | pull request touching a copy (path filter), Mondays 06:17, dispatch | [`check-copies.mjs`](../../scripts/check-copies.mjs) (world-globe-embed's script, kept by hand): compares the copies in `scripts/hand-kept-copies.json` with world-globe-embed's public files; warning annotations, never a failure ([diagram 2](02-embed-contract.md#hand-kept-copies)) | nothing |

`deploy.yml` starts with a job `tested` ([`scripts/tested-in-pr.mjs`](../../scripts/tested-in-pr.mjs)): when the commit is
the merge of an up-to-date pull request whose `ci.yml` run passed on the very same tree, `e2e` and `test`
are skipped, because they have passed on those files. Every other commit (a save from the page, a branch that was behind
`master`) and every manual run is tested in full.

Without `VITE_API` (local `npm run dev`, CI builds, forks) the page never talks to the Worker: edits stay in
`localStorage` and leave through Export.

## Files

- [index.html](../../index.html), [src/main.ts](../../src/main.ts), [src/page/env.ts](../../src/page/env.ts) — the page; `API_URL` from `VITE_API` in `src/page/env.ts:12`
- [scripts/generate-pages.mjs](../../scripts/generate-pages.mjs) — writes `dist/timelines/` and `dist/v/<id>/` after `vite build`
- [worker/wrangler.toml](../../worker/wrangler.toml) — route, `[vars]` (`REPO`, `BRANCH`, `OWNER_ID`, `SITE_URLS`), KV and rate-limit bindings
- [worker/src/index.ts](../../worker/src/index.ts), [worker/src/handler.ts](../../worker/src/handler.ts) — the API: `handler.ts` is the router; the routes are in `auth.ts`, `account.ts`, `timelines.ts` and `people.ts`, and the shared pieces in `types.ts`, `http.ts`, `github.ts` and `session.ts`; an unexpected error is logged (`logError`) and answered with a plain 500
- [src/view/infobox.ts](../../src/view/infobox.ts), [src/view/links.ts](../../src/view/links.ts) — the globe iframe and the wiki excerpt
- [.github/workflows/](../../.github/workflows) — `ci.yml`, `e2e.yml`, `deploy.yml`, `api.yml`, `copies.yml`, `wiki-theme.yml`
- [.github/actions/setup/action.yml](../../.github/actions/setup/action.yml) — the setup every job runs after its checkout: Node 22 with the npm cache, then `npm ci`
- [docs/backend.md](../backend.md) — secrets, variables (including the two `…_DEPLOY_REQUIRED` switches) and one-time setup

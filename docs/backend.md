# Backend: sign-in, saving and deploys

The site is static files on GitHub Pages. Everything that needs a server goes through the **timeline API**, a small
Cloudflare Worker in `worker/`. It works the way the globe editor's admin API does (`Flanz1/world-globe-embed`):
people **sign in with GitHub**, and the API is the only thing that writes to the repository. It checks each save and
commits it as the site's **GitHub App**, credited to the person who made it.

```
browser ── GET timelines/<id>.json ─────────────▶ GitHub Pages (built from master by deploy.yml)
   │
   └── sign in, read the newest version, Save ──▶ timeline API (Cloudflare Worker, worker/)
                                                     │  checks permissions, schema and model rules
                                                     └─ commits content/… to master as the GitHub App
                                                          └─ the push runs deploy.yml → the site updates
```

- `content/timelines/<id>.timeline.json` are the saved timelines; `content/access.json` is who may do what.
- A reader never talks to the API: the page loads the copy the site was built with (`timelines/<id>.json`, written
  by `scripts/generate-pages.mjs`). The Inara timeline (`content/timelines/inara.timeline.json`) is also bundled into
  the page as the fallback when a build has no timelines.
- Without `VITE_API` at build time (local `npm run dev`, a fork) the page is the old demo: edits stay in the browser.

## Signing in and permissions

**Sign in…** in the top bar goes to GitHub and comes back with a session: a token the API signs with `SESSION_KEY`.
It lasts 12 hours in that tab, or 30 days rolling with **Keep me signed in**. The API renews either kind from now
while it is still valid (`POST /session/refresh`); the page asks for it only for remembered sessions so far. The person's GitHub token is never
kept; the API only learns their account id and username. Sign-in is off inside an iframe.

| Permission | Lets someone |
|---|---|
| `edit` | create timelines and save changes to any of them |
| `delete` | delete timelines (API only for now; the page has no button) |
| `users` | open **People…** and add, change or remove people, but only with permissions they hold themselves, and never their own entry or the owner's |

The repository owner (`OWNER_ID` in `worker/wrangler.toml`) can always do everything, whatever `access.json` says.
Someone listed with no permissions can sign in and read. Someone who signs in before they are added is told they are
waiting and shows up under **Asked for access** in the People dialog. Removing someone takes effect on their next
save, even while they are still signed in.

The rules live in `src/core/access.ts` and are enforced in the API; the page only hides what someone can't do.

## Saving

**Save** (edit mode) sends the whole timeline in one request. The API refuses it unless the person has `edit`, it
matches `schema/timeline.schema.json`, it passes the rules in `src/core/model.ts` (unique ids, references that
resolve, an end not before its start, calendars that work out) and the limits in `worker/src/check.ts` (sizes, and
leap rules that repeat within 10,000 years). Only the model's errors refuse a save; its warnings (an era overlapping
another, a calendar named in a setting that doesn't exist) never do. Then it
commits the file. Each save names the version it was made on; if someone else saved in between, the answer is `409`
and the page asks before replacing their version. Unsaved changes are kept as a draft in the browser.

A save is a push to `master`, so `deploy.yml` rebuilds the site: readers see it a minute or two later, and the person
who saved sees it at once (signed in, the page reads the newest version from the API).

## API reference

Base address `https://timeline-api.garmeley.com`. Authentication: `Authorization: Bearer <session token>` on every
route except `/`, `/auth/*` and `OPTIONS`. Errors are JSON `{ "message": "…" }` with the HTTP status (other fields an
error carries never replace its `message`); an unexpected one is a `500` and is logged (Workers Logs) as
`timeline API: <where>:` and the error's name only, never its message or stack (either can hold an address or a
token), the request or a token, the way the globe's admin API logs. `TIMELINE_API_DEBUG` set in a local Node run (the
tests) also prints the whole error.
CORS allows the origins in `SITE_URLS`. Rate limit per caller IP: 20 requests a minute on `/auth/*`, 900 a minute on
the rest (`429` with `Retry-After: 60`).

`/auth/*` are full-page visits, so a refused sign-in goes back to the site with `#signin-error=<reason>&nonce=<tab
value>` (the page shows the reason) wherever the site's address is known and under `SITE_URLS`: GitHub declining,
cancelling or not answering, a sign-in that took longer than its 10 minutes, a missing or malformed tab value (sent
back without one, so the page ignores it), and the rate limit (the login's `return`, or the callback's `state` when
the API signed it). Only when the address is unknown or not the site's is the answer a plain-text `400` (or the JSON
`429`), never a redirect.

| Method and path | Who | What |
|---|---|---|
| `GET /` | anyone | Plain-text hello. |
| `GET /auth/login?return=&nonce=` | anyone | Starts GitHub sign-in. `return` must be under `SITE_URLS` (else plain-text `400`); `remember=1` asks for the 30-day session. |
| `GET /auth/callback` | anyone | Finishes sign-in and redirects to `return` with `#session=…&nonce=…` (or `#signin-error=…&nonce=…`). A `state` the API didn't sign: plain-text `400`. |
| `GET /session` | signed in | `{ id, login, owner, permissions, repo, branch }`. Not on the list: `403` with `notListed`, and they join the waiting list. |
| `POST /session/refresh` | signed in | Renews a still-valid session from now: `{ session, exp }`. 30 days with "Keep me signed in", 12 hours without (it stays tab-only). |
| `GET /timelines` | listed | `[{ id, sha }]` on the branch. |
| `GET /timelines/<id>` | listed | `{ id, sha, doc }` as it is on the branch now. |
| `PUT /timelines/<id>` | `edit` | Body `{ doc, base, message? }`; `base` is the `sha` last read, `null` for a new timeline. `201`/`200` with `{ id, sha, commit }`, `409` when the file moved on, `422` with `errors: […]` when the timeline is refused (see below). |
| `DELETE /timelines/<id>` | `delete` | Body `{ base }`. The file stays in the repository's history. |
| `GET /access` | `users` | `{ users, sha, owner }`. A `content/access.json` that can't be read is a `502` here and on `PUT`: fix the file in the repository. |
| `PUT /access` | `users` | Body `{ users: [{ id, permissions }], base }`; `base` is the `sha` last read (`null` when there is no list yet). The API fills in the username GitHub has for a new id and who added them. |
| `GET /users/<login>` | `users` | A GitHub account by username: `{ id, login }`. People only. |
| `GET /waiting`, `DELETE /waiting/<id>` | `users` | People who asked for access; dismiss one. |

A `base` that isn't a 40-hex-digit SHA (or `null` where one is allowed) is refused with `400` "Bad base.".

A refused save (`422`) has `message` and `errors`, the problems the page shows (at most 20 of the model's). When the
timeline fails its schema, `errors` is that one message, which names the first schema error and how many more there
are ("…, and 4 more problems."), and `schemaErrors` lists every schema error the way `npm run validate` prints them
(`content/timelines/<id>.timeline.json: events.3.color must be a colour like #c0392b or #c33`), at most 100, each cut
to 300 characters. Both word them with `src/core/schema-errors.js`, as the globe's admin API does. Before the schema
runs, a list over its limit (events, eras, calendars, months, an event's tags… see `MAX_ITEMS` in `worker/src/check.ts`),
an object with more than 100 fields, or more than 100,000 list entries and fields in the whole timeline (`MAX_ENTRIES`;
a full 2 MB timeline has about 60,000) is refused with one short message and no `schemaErrors`, so a hostile body
can't make the schema list millions of errors.

Bindings and settings (`worker/wrangler.toml`): `REPO`, `BRANCH`, `OWNER_ID`, `SITE_URLS` (vars); `APP_ID`,
`APP_CLIENT_ID`, `APP_PRIVATE_KEY`, `APP_CLIENT_SECRET` (the GitHub App); `SESSION_KEY` (32+ characters; changing it
signs everyone out); `WAITING` (KV, the waiting list; written once per new person); `RATE_LIMITER`,
`AUTH_RATE_LIMITER` (optional).

`worker/src/generated/validators.js` is built from `schema/*.json` by `npm run worker:validators` (Workers can't
compile schemas at run time). Run it after changing a schema; `tests/validators.test.ts` fails if you forget.
`tests/worker-*.test.ts` (one file per module: `worker-auth`, `worker-http`, `worker-account`, `worker-timelines`,
`worker-people`, `worker-ratelimit`) run the real handler in Node against the in-memory GitHub in `tests/mock-github.ts`;
their shared setup is `tests/worker-harness.ts`.

## One-time setup (repository owner)

The workflows only run from `master`, so merge the backend first; steps 1 to 3 can be done before that. Until
Pages is switched on `deploy.yml` skips itself with a notice, and `api.yml` does the same while any of its four
secrets or three variables (the two tables in step 2) is missing. Without `API_URL` the site is built as the read-only
demo. Once both are live, set the two switches in step 2 so a skipped deploy on `master` fails the run instead of
passing with a notice.

`deploy.yml` builds and publishes only after the browser tests (`e2e.yml`, the same ones pull requests run) pass on
the commit being deployed (or passed on the pull request it merged, when the files are the same: `scripts/tested-in-pr.mjs`), so a failing browser test holds the site back and opens the issue below. A run of
`deploy.yml` or `api.yml` on `master` that fails, or that times out, opens an issue (**Deploy failed** /
**Timeline API deploy failed**), or comments on the one already open with that title, with a link to the run and the
commit. The next run that goes through (the site published, or the Worker deployed) closes the issue with a link to
that run; a deploy skipped with a notice leaves it open. Pull requests never open one.

### 1. GitHub App

Either reuse the globe editor's App or make a new one (**GitHub → Settings → Developer settings → GitHub Apps**).

- **Reusing "World Globe Admin":** add `https://timeline-api.garmeley.com/auth/callback` as a second **Callback
  URL**, then **Install App → Configure** and add `fantasy-timeline` to its repositories. The App ID, Client ID,
  private key and client secret are the ones `world-globe-embed` already uses (generate a second private key and
  client secret rather than copying them out of anywhere).
- **A new App:** Homepage `https://timeline.garmeley.com/`, Callback URL
  `https://timeline-api.garmeley.com/auth/callback`, leave **Expire user authorization tokens** on, untick
  **Webhook → Active**, Repository permissions **Contents: Read and write** only, installable on **Any account**
  (other people can't sign in with a private App). Generate a client secret and a private key, then install it on
  `fantasy-timeline` only.

### 2. Repository secrets and variables

**fantasy-timeline → Settings → Secrets and variables → Actions.**

| Secret | Value |
|---|---|
| `CLOUDFLARE_API_TOKEN` | a token from the "Edit Cloudflare Workers" template, with Zone Resources → garmeley.com |
| `APP_PRIVATE_KEY` | the whole `.pem` file |
| `APP_CLIENT_SECRET` | the App's client secret |
| `SESSION_KEY` | a new long random string (32+ characters); don't reuse the globe editor's |

| Variable | Value |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | your Cloudflare account id |
| `APP_ID` | the App ID |
| `APP_CLIENT_ID` | the Client ID |
| `API_URL` | `https://timeline-api.garmeley.com` |
| `API_DEPLOY_REQUIRED` | `true` once the API is live: `api.yml` then fails on `master` when a secret or variable is missing, instead of skipping with a notice. Optional |
| `PAGES_DEPLOY_REQUIRED` | `true` once Pages is switched on: `deploy.yml` then fails on `master` when Pages is off. Optional |

**fantasy-timeline → Settings → Actions → General → Workflow permissions:** tick **Allow GitHub Actions to create and
approve pull requests**, so the wiki-theme workflow can open its sync pull request ([wiki-theme.md](wiki-theme.md)).

The KV namespace for the waiting list (`fantasy-timeline-waiting`) already exists and is set in
`worker/wrangler.toml`. The API's DNS record and certificate are created by its first deploy.

### 3. GitHub Pages and the site address

1. **fantasy-timeline → Settings → Pages → Source: GitHub Actions.** The repository is public, so this needs no
   paid plan. Being public gives nobody write access: only the GitHub App writes, and only what the API allows.
2. **Cloudflare → garmeley.com → DNS:** `CNAME` `timeline` → `flanz1.github.io`, **DNS only** (grey cloud).
3. **Settings → Pages → Custom domain:** `timeline.garmeley.com`, then **Enforce HTTPS** once the certificate is
   ready. (Verify the domain under your profile's **Settings → Pages** first, as for `editor.garmeley.com`.)

Sign-in only returns to addresses under `SITE_URLS`. To try the site at `flanz1.github.io/fantasy-timeline/` before
the domain is set up, add that address to `SITE_URLS` (comma-separated) for the time being.

### 4. Deploy

**Actions → Timeline API → Run workflow**, then **Actions → Deploy → Run workflow** (so the page is built with
`API_URL`). Open the site, **Sign in…**, **Edit**, **Save**: the save commits
`content/timelines/inara.timeline.json` to `master`.

### 5. Branch rules

If `master` is protected (pull requests required), give the GitHub App a bypass: saves are commits it pushes
straight to `master`.

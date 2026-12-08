# Sign-in sequence

## How to read this

This is the GitHub sign-in as the code does it today (master `c8904f3`; the Worker's file names and line numbers are after the `handler.ts` split, and the page's line numbers are still from `c8904f3`), from the **Sign in…** button to a renewed session. Each participant is named after the file that does the work; GitHub and the `WAITING` KV namespace are the only participants that are not files. The top half is one full-page round trip (page to Worker to GitHub and back with a hash session fragment); the bottom half is the page checking that token with `GET /session` and, for "Keep me signed in" only, renewing it with `POST /session/refresh` (there is no `/auth/refresh` route). `alt` and `opt` blocks are the failure branches that exist in the code; every Worker route first passes the per-IP rate limit, which is 20 a minute on `/auth/*` and 900 a minute elsewhere.

```mermaid
sequenceDiagram
  autonumber
  actor Person
  participant Page as src/main.ts
  participant Dialog as src/ui/dialog.ts
  participant Session as src/api/session.ts
  participant Client as src/api/client.ts
  participant Worker as worker/src/ handler.ts → auth.ts, account.ts, session.ts
  participant RL as worker/src/ratelimit.ts
  participant GH as GitHub
  participant KV as KV WAITING

  Person->>Dialog: Sign in button, Page opens signInDialog
  Dialog-->>Page: remember true or false, or null on Cancel
  Page->>Session: startSignIn with API_URL and remember
  Session->>Session: random 24-byte tab nonce kept in sessionStorage
  Session->>Worker: navigate to GET /auth/login with return, nonce and remember=1
  Worker->>RL: rateLimited, auth bucket of 20 a minute per IP
  alt over the limit
    Worker-->>Person: 429 JSON Too many requests with Retry-After 60, shown as a bare page
  else return not under SITE_URLS or nonce not 16 to 64 chars
    Worker-->>Person: 400 plain text, link does not come from the timeline site
  end
  Worker->>Worker: sign state with SESSION_KEY - return, server nonce, tab nonce, remember mark, 10 min expiry
  Worker-->>GH: 302 to github.com/login/oauth/authorize with client_id, redirect_uri and state
  Person->>GH: approves the GitHub App user authorization
  GH->>Worker: GET /auth/callback with code and state, rate limited again
  Worker->>Worker: verify state signature and expiry, returnAllowed again
  alt state bad or expired
    Worker-->>Person: 400 plain text, sign-in link has expired
  else no code
    Worker-->>Page: 302 back with hash signin-error cancelled and the tab nonce
  end
  Worker->>GH: POST /login/oauth/access_token with code and client secret
  Worker->>GH: GET api.github.com/user with the user token
  alt token exchange or user lookup failed
    Worker-->>Page: 302 back with hash signin-error and the tab nonce
  end
  Worker->>Worker: sign session id, login, exp 12 h or 30 d with m=1, GitHub token dropped
  Worker-->>Page: 302 to return URL with hash session and the tab nonce
  Page->>Session: takeFragment on load, then replaceState strips the hash
  alt nonce does not match this tab
    Session-->>Page: signin-error ignored, or error that sign-in did not start on this page
  else signin-error with this tab's nonce
    Session-->>Page: error text, Page shows it in the banner
  end
  Page->>Session: sessionStore.set, localStorage if m=1 else sessionStorage
  Page->>Client: enter with token and fresh, then me
  Client->>Worker: GET /session with Bearer token
  Worker->>Worker: session verify, then cachedAccess of content/access.json, 30 s per instance
  alt token invalid or expired
    Worker-->>Client: 401, Page clears the stored session without a banner
  else not on the list
    Worker->>KV: get w id, put once with 30 day TTL only if missing
    Worker-->>Client: 403 with notListed and login
    Client-->>Page: NotListed, Page shows Waiting for access dialog with Sign out
  else listed or owner
    Worker-->>Client: 200 id, login, owner, permissions, repo, branch
    Client-->>Page: Me, then openLatest when the person may edit
  end
  opt remembered session, keepFresh now and every 6 h
    Page->>Session: needsRenewal, true when under 29 days are left
    Client->>Worker: POST /session/refresh, general bucket of 900 a minute
    Worker-->>Client: 200 new session with 30 more days and exp
    Client-->>Page: token, Page calls sessionStore.set, errors are ignored
  end
  Note over Page,Worker: A tab session is never renewed. After 12 h the next openLatest or publish gets 401 and signedOut clears it and shows a banner.
```

## Files

- [src/main.ts](../../src/main.ts): `takeFragment` call at load (38), `keepFresh` (587), `signedOut` (606), `enter` (625, NotListed 630, silent 401 644), Sign in button (659), startup wiring (673)
- [src/ui/dialog.ts](../../src/ui/dialog.ts): `confirmDialog` (48), `signInDialog` (61)
- [src/api/session.ts](../../src/api/session.ts): `sessionStore` (17), `tokenInfo` (36), `RENEW_BELOW_SECONDS` (49), `needsRenewal` (52), `startSignIn` (58), `takeFragment` (69)
- [src/api/client.ts](../../src/api/client.ts): `NotListed` (19), `send` (66, 403 notListed 173), `me` (92), `refresh` (97)
- [worker/src/handler.ts](../../worker/src/handler.ts): routing and 429 (`handle` 35, 429 50, sign-in and session routes 54-58)
- [worker/src/auth.ts](../../worker/src/auth.ts): session lengths (8-11), `authLogin` (17), `authCallback` (36), `refreshSession` (66)
- [worker/src/http.ts](../../worker/src/http.ts): `returnAllowed` (18)
- [worker/src/session.ts](../../worker/src/session.ts): `cachedAccess` (43), `session` verify (54), `noteWaiting` (61), `listedActor` (76)
- [worker/src/account.ts](../../worker/src/account.ts): `sessionInfo` (8)
- [worker/src/ratelimit.ts](../../worker/src/ratelimit.ts): `AUTH` bucket (26), `bucketFor` (43), `rateLimited` (52)
- [worker/src/crypto.ts](../../worker/src/crypto.ts): `sign` (31), `verify` (38), `nonce` (108)
- [src/core/access.ts](../../src/core/access.ts): `ACCESS_PATH` (29), `permissionsOf` (48)

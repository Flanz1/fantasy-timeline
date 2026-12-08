# Sign-in sequence

## How to read this

This is the GitHub sign-in drawn after the round-2 fixes, from the **Sign in…** button to a renewed session. Each participant is named after the file that does the work; GitHub and the `WAITING` KV namespace are the only participants that are not files. The top half is one full-page round trip (page to Worker to GitHub and back with a hash session fragment); the bottom half is the page checking that token with `GET /session` and then renewing it with `POST /session/refresh` (there is no `/auth/refresh` route): a remembered session for another 30 days, a tab-only one for another 12 hours. `alt` and `opt` blocks are the failure branches that exist in the code; every Worker route first passes the per-IP rate limit, which is 20 a minute on `/auth/*` and 900 a minute elsewhere. A refused sign-in goes back to the page with `#signin-error=` whenever the page's address is known and allowed; only when it is not is the answer a plain-text 400 or the JSON 429.

```mermaid
sequenceDiagram
  autonumber
  actor Person
  participant Page as src/main.ts
  participant Dialog as src/ui/dialog.ts
  participant Renew as src/page/renew.ts
  participant Errors as src/api/errors.ts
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
  alt over the limit, return under SITE_URLS
    Worker-->>Page: 302 back with hash signin-error Too many sign-in attempts, the tab nonce and Retry-After 60
  else over the limit, return unknown, or on any other route
    Worker-->>Person: 429 JSON Too many requests with Retry-After 60, shown as a bare page
  else return not under SITE_URLS
    Worker-->>Person: 400 plain text, link does not come from the timeline site
  else tab nonce not 16 to 64 chars
    Worker-->>Page: 302 back with hash signin-error and no nonce, so the page ignores it
  end
  Worker->>Worker: sign state with SESSION_KEY - return, server nonce, tab nonce, remember mark, 10 min expiry
  Worker-->>GH: 302 to github.com/login/oauth/authorize with client_id, redirect_uri and state
  Person->>GH: approves the GitHub App user authorization
  GH->>Worker: GET /auth/callback with code and state, rate limited again
  Worker->>Worker: verify state signature and expiry, returnAllowed again
  alt state signed here but past its 10 minutes
    Worker-->>Page: 302 back with hash signin-error took too long and the tab nonce
  else state not signed here, or return not allowed
    Worker-->>Person: 400 plain text, sign-in link has expired
  else no code
    Worker-->>Page: 302 back with hash signin-error cancelled and the tab nonce
  end
  Worker->>GH: POST /login/oauth/access_token with code and client secret
  Worker->>GH: GET api.github.com/user with the user token
  alt token exchange or user lookup failed, or GitHub did not answer
    Note over Worker: A network failure is logged by logError, name, message and stack only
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
  Page->>Client: startSession with token and fresh, then me
  Client->>Worker: GET /session with Bearer token
  Worker->>Worker: requireSession verifies the token, then cachedAccess of content/access.json, 30 s per instance
  alt token invalid or expired
    Worker-->>Client: 401
    Client-->>Errors: ApiError 401, handleApiError
    Errors-->>Page: signedOut, which clears the stored session and shows the signed-out banner
  else not on the list
    Worker->>KV: get w id, put once with 30 day TTL only if missing
    Worker-->>Client: 403 with notListed and login
    Client-->>Page: NotListed, Page shows Waiting for access dialog with Sign out
  else listed or owner
    Worker-->>Client: 200 id, login, owner, permissions, repo, branch
    Client-->>Page: Me, then openLatest when the person may edit
  end
  opt signed in, keepFresh now and then every 6 h (remembered) or every hour (tab-only)
    Page->>Renew: keepFresh with session, client, token and sessionStore
    Renew->>Session: needsRenewal, true when under 29 days are left, or under 6 h for a tab-only session
    Renew->>Client: refresh
    Client->>Worker: POST /session/refresh, general bucket of 900 a minute
    Worker->>Worker: requireSession, then a new session for 30 days with the m mark, or 12 h without it
    Worker-->>Client: 200 new session and exp
    Client-->>Renew: token
    Renew->>Session: sessionStore.set, kept where its own m mark says. Errors are ignored, and an answer after sign-out or a newer keepFresh is dropped
  end
  Note over Page,Worker: A tab session stays valid while the tab keeps renewing it. A tab that was closed or offline for over 12 h gets 401 on its next request, and handleApiError calls signedOut, which clears the session and shows a banner.
```

## Files

- [src/main.ts](../../src/main.ts): `takeFragment` call at load (39), `signedOut` (435), `startSession` (452, NotListed 458, `keepFresh` call 475), Sign in button (484), startup wiring (498-503)
- [src/page/renew.ts](../../src/page/renew.ts): `keepFresh` (12)
- [src/api/errors.ts](../../src/api/errors.ts): `SIGNED_OUT_MESSAGE` (5), `isSignedOut` (7), `handleApiError` (20)
- [src/ui/dialog.ts](../../src/ui/dialog.ts): `confirmDialog` (48), `signInDialog` (65)
- [src/api/session.ts](../../src/api/session.ts): `sessionStore` (11), `tokenInfo` (30), `RENEW_BELOW_SECONDS` (43), `RENEW_TAB_BELOW_SECONDS` (45), `needsRenewal` (48), `renewCheckMs` (54), `startSignIn` (59), `takeFragment` (70)
- [src/api/client.ts](../../src/api/client.ts): `NotListed` (19), `send` (66, 403 notListed 85), `me` (92), `refresh` (97)
- [worker/src/handler.ts](../../worker/src/handler.ts): routing and 429 (`handle` 35, rate limit 49, sign-in and session routes 54-58, unexpected errors logged 74)
- [worker/src/auth.ts](../../worker/src/auth.ts): session lengths (8-11), `backTo` (25), `authRateLimited` (48), `authLogin` (66), `authCallback` (88), `refreshSession` (131)
- [worker/src/http.ts](../../worker/src/http.ts): `logError` (15), `returnAllowed` (27)
- [worker/src/github.ts](../../worker/src/github.ts): `ghHeaders` (15)
- [worker/src/session.ts](../../worker/src/session.ts): `cachedAccess` (44), `requireSession` (56), `noteWaiting` (63), `listedActor` (78)
- [worker/src/account.ts](../../worker/src/account.ts): `sessionInfo` (8)
- [worker/src/ratelimit.ts](../../worker/src/ratelimit.ts): `AUTH` bucket (26), `GENERAL` bucket (28), `bucketFor` (43), `rateLimited` (52)
- [worker/src/crypto.ts](../../worker/src/crypto.ts): `sign` (34), `verify` (41), `nonce` (111)
- [src/core/paths.ts](../../src/core/paths.ts): `ACCESS_PATH` (4); [src/core/access.ts](../../src/core/access.ts): `permissionsOf` (34)

# Save sequence

## How to read this

This is how an edit reaches the site, drawn after the round-2 fixes. Each participant is named after the file that does the work, and the localStorage keys are `fantasy-timeline:demo:ID` (or `fantasy-timeline:demo` when the site has no published copy) for the demo and `fantasy-timeline:draft:ID` for a draft; `localStorage`, GitHub and the deploy workflow are the only participants that are not source files. The first `opt` block is the demo build (no `VITE_API`), where nothing leaves the browser; everything after it is the online build, where every change becomes a draft and **Save** sends one `PUT /timelines/ID` with `doc` and `base`. Inside the Worker the checks run in this order: rate limit, timeline id, session, a fresh read of `content/access.json`, body and `base` shape, schema and model rules, then the conflict check against the file's current blob sha. The conflict answer is `409` with `conflict` and `current` (the newer file's blob sha) in the body. The page uses `current` as the sign that their version can be loaded: it reads that version with `GET /timelines/ID` (waiting at most 5 s), compares it with the version the draft started on, and lists in the dialog what **Replace theirs** would overwrite; without `current` (GitHub's own 409 or 422) the dialog says it could not load their version. Then it asks the person and, on **Replace theirs**, reads the newest sha again and saves over it. Before anything is sent, an event or era with an empty name blocks **Save**.

```mermaid
sequenceDiagram
  autonumber
  participant Editor as src/edit/editor.ts
  participant Page as src/main.ts
  participant LS as localStorage
  participant Conflict as src/page/conflict.ts
  participant Dialog as src/ui/dialog.ts
  participant Errors as src/api/errors.ts
  participant Client as src/api/client.ts
  participant Worker as worker/src/ handler.ts → timelines.ts, session.ts, github.ts
  participant Check as worker/src/check.ts
  participant GH as GitHub API
  participant Deploy as .github/workflows/deploy.yml

  opt demo build, VITE_API unset
    Editor->>Page: setDoc not transient, then storeInBrowser
    Page->>LS: setItem demo key, the whole doc on every change
    Note over Page,LS: No Save button. Chip says Saved in this browser, or failed when storage is blocked.
  end
  Editor->>Page: setDoc not transient, then storeInBrowser
  Page->>LS: setItem draft key with base and doc, chip Unsaved changes
  Note over Page,LS: base came from openLatest, the draft's base if a draft exists, else the sha from GET /timelines/ID
  Page->>Editor: Save click, saveToSite with over false asks blocker
  opt an event or era has an empty name, the rest of this diagram does not run
    Editor-->>Page: Every event and era needs a name
    Page->>Page: snackbar with that text, nothing is sent. The Save button is disabled with the same text as its title
  end
  Page->>Page: chip Saving
  Page->>Client: saveTimeline doc with base, null when doc id differs from baseId
  Client->>Worker: PUT /timelines/ID with doc and base, Bearer token
  Worker->>Worker: rateLimited 900 a minute per IP, SLUG id check, requireSession verifies the token
  Worker->>GH: loadAccess reads content/access.json fresh as the GitHub App
  Note over Worker,GH: appToken mints an installation token when its per-instance cache is empty or within 5 min of expiry
  Worker->>Worker: permissionsOf and can edit, readObject up to 2 MB, baseOf accepts null or 40 hex, else 400 Bad base
  Worker->>Check: checkTimeline doc and id
  Check->>Check: validateTimeline generated validator, id match, limitProblems, resolveDoc model rules
  Check-->>Worker: problems, at most 20, and every schema error worded by src/core/schema-errors.js, at most 100
  Worker->>GH: readFile content/timelines/ID.timeline.json on BRANCH for the current blob sha, only when there are no problems
  alt 429, 400, 403, 413, 422 problems, 500 unexpected, 502 or network error
    Worker-->>Client: status with message, plus errors for 422 and schemaErrors when the schema failed. A 500 is logged first by logError, the error's name only
    Client-->>Page: ApiError
    Page->>Errors: handleApiError with the Not saved wording
    Errors-->>Page: show, chip Not saved, banner with up to 3 errors, draft stays in localStorage
  else 401 session expired or key changed
    Worker-->>Client: 401
    Client-->>Page: ApiError 401
    Page->>Errors: handleApiError
    Errors-->>Page: signedOut clears session, leaves edit mode, banner, draft stays
  else current sha differs from base
    Worker-->>Client: 409 Someone else saved this since you opened it, conflict and current
    Client-->>Page: ApiError 409 with the body
    Page->>Conflict: conflictDetails with the body, a loader of their version, the version the draft started on and your doc
    alt body has no current
      Conflict-->>Page: Couldn't load their version
    else current is there
      Conflict->>Client: timeline ID, GET /timelines/ID, at most 5 s
      Client-->>Conflict: their doc, or nothing
      Conflict-->>Page: up to 5 lines, what they added, changed or removed that yours would overwrite
    end
    Page->>Dialog: confirmDialog Someone else saved this timeline, or A timeline called ID already exists, with What you would overwrite
    alt Cancel
      Dialog-->>Page: false, chip Unsaved changes, draft kept until Discard my changes runs openLatest
    else Replace theirs
      Dialog-->>Page: true, saveToSite with over true
      Page->>Client: timeline ID, GET /timelines/ID for the newest sha
      Page->>Client: saveTimeline doc with that sha, overwrite without merge
    end
  else same text as current
    Worker-->>Client: 200 unchanged true, no commit and no deploy
  else checks pass
    Worker->>GH: PUT /repos/REPO/contents/PATH with sha base, branch, author login and noreply email
    Note over Worker,GH: GitHub 409 or 422 becomes 409 conflict without current, other failures 502
    GH-->>Worker: new blob sha and commit sha
    Worker-->>Client: 201 for Add timeline ID, 200 for Save timeline ID, with id, sha, commit
    Client-->>Page: Saved sha
    Page->>LS: clearDraft, base becomes sha, replaceState to t=ID if the id changed
    Page->>Page: chip Saved, snackbar Saved. The site shows it in a minute or two.
    GH->>Deploy: push to master runs Deploy
    Deploy->>Deploy: npm ci, validate, check, build with VITE_API, deploy-pages
  end
```

## Files

- [src/edit/editor.ts](../../src/edit/editor.ts): host `setDoc(doc, transient)` (20), `blocker` (49), `commit` (54)
- [src/edit/names.ts](../../src/edit/names.ts): `unnamed` (6)
- [src/main.ts](../../src/main.ts): `storeInBrowser` (105, draft 109, demo 114), `openLatest` (328, base from draft 348), `saveToSite` (361, blocker 363, over 374, 409 at 390, conflict preview 397, errors 423-427), `signedOut` (435), Save button (483)
- [src/page/draft.ts](../../src/page/draft.ts): `demoKey` (13), `draftKey` (14), `readDraft` (16), `clearDraft` (27)
- [src/page/conflict.ts](../../src/page/conflict.ts): `NO_THEIRS` (6), `lossLines` (83), `conflictDetails` (104)
- [src/api/errors.ts](../../src/api/errors.ts): `handleApiError` (20)
- [src/ui/dialog.ts](../../src/ui/dialog.ts): `confirmDialog` (48, with `details`)
- [src/api/client.ts](../../src/api/client.ts): `ApiError` (7), `send` (66), `timeline` (104), `saveTimeline` (114)
- [worker/src/handler.ts](../../worker/src/handler.ts): `handle` (35, 429 at 49, PUT route 62, unexpected errors logged 74)
- [worker/src/timelines.ts](../../worker/src/timelines.ts): `timelineId` (16), `saveTimeline` (54, base 57, 422 at 59, 409 at 62, unchanged 65, commit 67)
- [worker/src/session.ts](../../worker/src/session.ts): `loadAccess` (36), `requireSession` (56), `listedActor` (78)
- [worker/src/github.ts](../../worker/src/github.ts): `ghHeaders` (15), `appToken` (43), `readFile` (69), `writeFile` (90, GitHub 409 or 422 mapped 100), `CONFLICT` (106)
- [worker/src/http.ts](../../worker/src/http.ts): `logError` (15), `MAX_TIMELINE_BODY` (78), `baseOf` (129)
- [worker/src/ratelimit.ts](../../worker/src/ratelimit.ts): `GENERAL` bucket (28), `rateLimited` (52)
- [worker/src/check.ts](../../worker/src/check.ts): `limitProblems` (46), `timelineProblems` (65, errors only)
- [worker/src/generated/validators.js](../../worker/src/generated/validators.js): `validateTimeline` (18), built by `npm run worker:validators`
- [src/core/model.ts](../../src/core/model.ts): `resolveDoc` (131)
- [src/core/paths.ts](../../src/core/paths.ts): `ACCESS_PATH` (4), `timelinePath` (11); [src/core/access.ts](../../src/core/access.ts): `permissionsOf` (34), `can` (40)
- [.github/workflows/deploy.yml](../../.github/workflows/deploy.yml): push trigger (6-8), validate and check (59-63), build with `VITE_API` (73-74), deploy (95)

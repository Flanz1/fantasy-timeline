# Save sequence

## How to read this

This is how an edit reaches the site as the code does it today (master `c8904f3`; the Worker's file names and line numbers are after the `handler.ts` split, and the page's line numbers are still from `c8904f3`). Each participant is named after the file that does the work, and the localStorage keys are `fantasy-timeline:demo:ID` (or `fantasy-timeline:demo` when the site has no published copy) for the demo and `fantasy-timeline:draft:ID` for a draft; `localStorage`, GitHub and the deploy workflow are the only participants that are not source files. The first `opt` block is the demo build (no `VITE_API`), where nothing leaves the browser; everything after it is the online build, where every change becomes a draft and **Save** sends one `PUT /timelines/ID` with `doc` and `base`. Inside the Worker the checks run in this order: rate limit, timeline id, session, a fresh read of `content/access.json`, body and `base` shape, schema and model rules, then the conflict check against the file's current blob sha. The conflict answer is `409` with `conflict` and `current` in the body; the page does not use `current`, it asks the person and, on **Replace theirs**, reads the newest sha again and saves over it.

```mermaid
sequenceDiagram
  autonumber
  participant Editor as src/edit/editor.ts
  participant Page as src/main.ts
  participant LS as localStorage
  participant Dialog as src/ui/dialog.ts
  participant Client as src/api/client.ts
  participant Worker as worker/src/ handler.ts → timelines.ts, session.ts, github.ts
  participant Check as worker/src/check.ts
  participant GH as GitHub API
  participant Deploy as .github/workflows/deploy.yml

  opt demo build, VITE_API unset
    Editor->>Page: setDoc not transient, then save
    Page->>LS: setItem demo key, the whole doc on every change
    Note over Page,LS: No Save button. Chip says Saved in this browser, or failed when storage is blocked.
  end
  Editor->>Page: setDoc not transient, then save
  Page->>LS: setItem draft key with base and doc, chip Unsaved changes
  Note over Page,LS: base came from openLatest, the draft's base if a draft exists, else the sha from GET /timelines/ID
  Page->>Page: Save click, publish with over false, chip Saving
  Page->>Client: saveTimeline doc with base, null when doc id differs from baseId
  Client->>Worker: PUT /timelines/ID with doc and base, Bearer token
  Worker->>Worker: rateLimited 900 a minute per IP, SLUG id check, session verify
  Worker->>GH: loadAccess reads content/access.json fresh as the GitHub App
  Note over Worker,GH: appToken mints an installation token when its per-instance cache is empty or within 5 min of expiry
  Worker->>Worker: permissionsOf and can edit, readObject up to 2 MB, base null or 40 hex
  Worker->>Check: timelineProblems doc and id
  Check->>Check: validateTimeline generated validator, id match, limitProblems, resolveDoc model rules
  Check-->>Worker: problems, at most 20
  Worker->>GH: readFile content/timelines/ID.timeline.json on BRANCH for the current blob sha, only when there are no problems
  alt 429, 400, 403, 413, 422 problems, 502 or network error
    Worker-->>Client: status with message, plus errors for 422
    Client-->>Page: ApiError
    Page->>Page: chip Not saved, banner with up to 3 errors, draft stays in localStorage
  else 401 session expired or key changed
    Worker-->>Client: 401
    Client-->>Page: ApiError 401
    Page->>Page: signedOut clears session, leaves edit mode, banner, draft stays
  else current sha differs from base
    Worker-->>Client: 409 Someone else saved this since you opened it, conflict and current
    Client-->>Page: ApiError 409
    Page->>Dialog: confirmDialog Someone else saved this timeline, or A timeline called ID already exists
    alt Cancel
      Dialog-->>Page: false, chip Unsaved changes, draft kept until Discard my changes runs openLatest
    else Replace theirs
      Dialog-->>Page: true, publish with over true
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

- [src/edit/editor.ts](../../src/edit/editor.ts): host `setDoc(doc, transient)` (17), `commit` (75)
- [src/main.ts](../../src/main.ts): `demoKey` and `draftKey` (77-78), `readDraft` (80), `clearDraft` (93), `save` (203, draft 207, demo 215), `openLatest` (499, base from draft 517), `publish` (533, over 541, 401 558, 409 559, errors 576), `signedOut` (606), Save button (658)
- [src/ui/dialog.ts](../../src/ui/dialog.ts): `confirmDialog` (48)
- [src/api/client.ts](../../src/api/client.ts): `ApiError` (7), `send` (66), `timeline` (104), `saveTimeline` (114)
- [worker/src/handler.ts](../../worker/src/handler.ts): `handle` (35, 429 50, PUT route 62)
- [worker/src/timelines.ts](../../worker/src/timelines.ts): `timelineId` (16), `saveTimeline` (54, base 57, 422 60, 409 63, unchanged 66, commit 68)
- [worker/src/session.ts](../../worker/src/session.ts): `loadAccess` (35), `session` (54), `listedActor` (76, fresh read 78)
- [worker/src/github.ts](../../worker/src/github.ts): `appToken` (29), `readFile` (65), `writeFile` (86, GitHub 409 or 422 mapped 96), `CONFLICT` (102)
- [worker/src/http.ts](../../worker/src/http.ts): `MAX_TIMELINE_BODY` (69)
- [worker/src/ratelimit.ts](../../worker/src/ratelimit.ts): `GENERAL` bucket (28), `rateLimited` (52)
- [worker/src/check.ts](../../worker/src/check.ts): `limitProblems` (53), `timelineProblems` (72)
- [worker/src/generated/validators.js](../../worker/src/generated/validators.js): `validateTimeline` (18), built by `npm run worker:validators`
- [src/core/model.ts](../../src/core/model.ts): `resolveDoc` (65)
- [src/core/access.ts](../../src/core/access.ts): `ACCESS_PATH` (29), `timelinePath` (37), `permissionsOf` (48), `can` (54)
- [.github/workflows/deploy.yml](../../.github/workflows/deploy.yml): push trigger (6-9), validate and check (57-63), build with `VITE_API` (69-74), deploy (81-95)

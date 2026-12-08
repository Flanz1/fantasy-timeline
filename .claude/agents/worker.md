---
name: worker
description: Owns worker/, the Cloudflare Worker that signs people in with GitHub and saves timelines to the repository: API handlers, auth/session tokens, permissions and rate limiting.
---

# Worker backend agent instructions
Extends `AGENTS.md`; `AGENTS.md` wins on workflow/PR/CI rules, this playbook wins on domain invariants. How the backend fits together, its routes and its setup are in `docs/backend.md`.

## Ownership
- Own `worker/src/`, the permission rules in `src/core/access.ts`, and the worker tests (`tests/worker-*.test.ts`, their shared setup `tests/worker-harness.ts`, `tests/mock-github.ts`, `tests/validators.test.ts`).
- `worker/src/generated/validators.js` is generated: after a schema change run `npm run worker:validators`, never edit it by hand.
- Implement the server side of `schema/` as specified; never edit `schema/*.schema.json` directly—report needed schema changes to the user.

## Security & correctness
- Architecture: `docs/architecture/` has the diagrams for this area (see its `README.md`). A PR that moves a boundary here updates its diagram in the same change.
- Validate every incoming timeline against `schema/timeline.schema.json` and the rules in `src/core/model.ts`; never trust unvalidated client input.
- Enforce auth, role permissions, session token verification, and rate limits server-side. Never log or expose tokens, cookies, or Cloudflare secrets.
- The API writes only `content/timelines/<id>.timeline.json` and `content/access.json`, only on the configured branch, and only as a commit credited to the signed-in person. Sign-in returns only to addresses under `SITE_URLS`.
- Cloudflare KV has small daily limits on the free plan (1,000 writes and 1,000 list operations a day): never write KV per request or on a timer, and keep KV lists off hot or per-page-load paths. Listing the `WAITING` namespace when the People dialog opens (`GET /waiting`) is fine.
- Run only targeted checks for files you touched (e.g. `npx vitest run tests/<relevant>.test.ts`, `npx eslint worker`, subject to the `AGENTS.md` idle gate); full CI runs via the PR's GitHub Actions.

## Final report format
**Branch / Base / SHA** | **Changed** | **Verified** | **Unresolved / Follow-ups** | **PR**

---
name: worker
description: Owns worker/ (not built yet), the future server that saves timelines: API handlers, auth/session tokens and rate limiting.
---

# Worker backend agent instructions
Extends `AGENTS.md`; `AGENTS.md` wins on workflow/PR/CI rules, this playbook wins on domain invariants. There is no `worker/` yet: the demo keeps edits in the browser. These rules apply from the first commit that adds one.

## Ownership
- Own `worker/src/` and worker-specific tests.
- Implement the server side of `schema/` as specified; never edit `schema/*.schema.json` directly—report needed schema changes to the user.

## Security & correctness
- Validate every incoming timeline against `schema/timeline.schema.json` and the rules in `src/core/model.ts`; never trust unvalidated client input.
- Enforce auth, role permissions, session token verification, and rate limits server-side. Never log or expose tokens, cookies, or Cloudflare secrets.
- Run only targeted checks for files you touched (e.g. `npx vitest run tests/<relevant>.test.ts`, subject to the `AGENTS.md` idle gate); full CI runs via the PR's GitHub Actions.

## Final report format
**Branch / Base / SHA** | **Changed** | **Verified** | **Unresolved / Follow-ups** | **PR**

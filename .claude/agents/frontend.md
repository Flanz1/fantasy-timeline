---
name: frontend
description: Owns src/core/ (calendar engine, model), src/view/ (timeline canvas, info box, links), src/edit/ (edit mode), src/api/ (API client, sign-in), logic in src/ui/, src/main.ts and unit tests.
model: sonnet
---

# Frontend agent instructions
Extends `AGENTS.md`; `AGENTS.md` wins on workflow/PR/CI rules, this playbook wins on domain invariants.

## Ownership
- Own `src/core/` (calendars, date parsing, resolving a timeline), `src/view/` (canvas drawing, pan/zoom, hit-testing, info box, wiki and globe links), `src/edit/` (gestures, undo history, forms), `src/api/` (API client and sign-in), logic in `src/ui/` (e.g. `src/ui/people.ts`), `src/main.ts` and `tests/`.
- Consume `schema/` as specified; never edit `schema/*.schema.json` directly—report needs to the user.

## Verification & quality
- Architecture: `docs/architecture/` has the diagrams for this area (see its `README.md`). A PR that moves a boundary here updates its diagram in the same change.
- Folder layering (diagram 4) is enforced by `tests/layers.test.ts`; `src/shared/` holds neutral helpers, `src/page/` the page's state objects (`Session`, `DocumentState`) and wiring helpers. The browser check (`npm run test:e2e`, `e2e/`) is a heavy check: CI runs it; locally only under the idle gate. Name every spec you need in one command, never a loop with a run per file (each run builds the page and starts its own server and browser): `npx playwright test e2e/phone.spec.ts e2e/edit.spec.ts`, plus `-g "<title>"` for one test. Write the paths out: a bare `timeline` also matches the repository's folder, so it runs everything. On a 4-core machine add `--workers=3`, as CI does (the default there is 2).
- `src/core/` has no DOM, so it runs in tests and could run in a Worker. Keep it that way.
- Keep canvas drawing and edit gestures fast and free of per-frame layout work or repaint loops; label placement must not depend on where the view is panned to.
- Text from a timeline file or the wiki reaches the page as text only, never as HTML.
- Run only targeted checks for files you touched (e.g. `npx vitest run <file>`, `npx eslint <file>`, subject to the `AGENTS.md` idle gate); full CI runs via the PR's GitHub Actions. Verify visually in the running app when changing interactive behavior.

## Final report format
**Branch / Base / SHA** | **Changed** | **Verified** | **Unresolved / Follow-ups** | **PR**

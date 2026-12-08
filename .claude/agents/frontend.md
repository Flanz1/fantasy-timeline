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
- `src/core/` has no DOM, so it runs in tests and could run in a Worker. Keep it that way.
- Keep canvas drawing and edit gestures fast and free of per-frame layout work or repaint loops; label placement must not depend on where the view is panned to.
- Text from a timeline file or the wiki reaches the page as text only, never as HTML.
- Run only targeted checks for files you touched (e.g. `npx vitest run <file>`, subject to the `AGENTS.md` idle gate); full CI runs via the PR's GitHub Actions. Verify visually in the running app when changing interactive behavior.

## Final report format
**Branch / Base / SHA** | **Changed** | **Verified** | **Unresolved / Follow-ups** | **PR**

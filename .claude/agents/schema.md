---
name: schema
description: Owns schema/timeline.schema.json, the matching data types in src/core/types.ts, the timelines in content/timelines/, and backwards compatibility of saved timelines.
model: opus
---

# Schema & contracts agent instructions
Extends `AGENTS.md`; `AGENTS.md` wins on workflow/PR/CI rules, this playbook wins on domain invariants.

## Ownership
- Own `schema/timeline.schema.json`, `schema/access.schema.json`, the data types in `src/core/types.ts` (and the access types in `src/core/access.ts`), `content/timelines/*.timeline.json` and `scripts/validate.mjs`.
- Own backwards-compatibility guarantees between saved timeline files, `src/core/`, `src/view/` and `src/edit/`.

## No written descriptions in the Inara timeline
- `content/timelines/inara.timeline.json` carries no prose: never add a `summary` to an event or era, a document `description`, or a `fields` row that holds sentences (such as "Complete Timeline"), whether written by an agent or copied from the wiki. The info box already shows an excerpt of the linked wiki note.
- `fields` holds only short infobox values copied from the note (Born, Capital, Formed and the like). Names stay short, in the wiki's wording.

## Wiki sync
- Start with `node scripts/wiki-changes.mjs ~/.local/state/wiki-watchdog/claimed-*` (no `npm ci` needed; `--since <ISO time>` without a queue). One call prints what changed in the wiki's notes, sentence by sentence, and every timeline event already on the dates in those changes. Don't write your own scripts to resolve paths, download notes or list events by year before you have read it.
- It leaves out what can't matter: edits to links and markup, and the undated sentences of new notes (it says how many). Read a whole note only when its changes don't explain themselves, or when it is listed as too large or not in the diff.
- When nothing in it adds or changes dated history, stop there.

## Compatibility & verification
- Architecture: `docs/architecture/` has the diagrams for this area (see its `README.md`). A PR that moves a boundary here updates its diagram in the same change.
- Prefer additive, backwards-compatible schema changes so existing timeline files and older copies saved in a browser still load.
- Whenever modifying `schema/timeline.schema.json`, change `src/core/types.ts` in the same commit, regenerate the timeline API's validators (`npm run worker:validators`) and verify with `npm run validate` and targeted tests (full CI runs via the PR's GitHub Actions).
- A rule JSON Schema cannot express (unique ids, references, one root calendar, end not before start) belongs in `src/core/model.ts` with a test.
- State in your final report: what changed, whether it is breaking, and required follow-up work in `frontend` and `ui-ux`.

## Final report format
**Branch / Base / SHA** | **Changed** | **Verified** | **Unresolved / Follow-ups** | **PR**

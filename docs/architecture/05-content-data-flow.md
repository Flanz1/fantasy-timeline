# 5 · Content data flow

**How to read this.** A timeline is one JSON file. This diagram follows it from the schema that describes it, through
the checks that guard it, into the built site and back out of the browser when someone saves. Cylinders are files,
boxes are scripts, tests or code, and each edge says which command or call moves the data. `npm run validate` checks the
files against the schemas only; the rules a schema can't state run as tests (`npm run check`), with the same code the
page and the Worker use. Drawn after the round-2 fixes.

```mermaid
flowchart LR
  schema[("schema/timeline.schema.json<br/>schema/access.schema.json")]
  types["src/core/types.ts<br/>TypeScript mirror, kept by hand"]
  content[("content/timelines/ID.timeline.json<br/>content/access.json")]
  wikisync["wiki sync task (remote host)<br/>opens PRs for inara.timeline.json"]

  subgraph checks["Checks"]
    validate["scripts/validate.mjs<br/>npm run validate: schemas only"]
    model["src/core/model.ts resolveDoc<br/>rules a schema can't express, as errors and warnings"]
    rules["tests/model-rules.test.ts<br/>npm run check: id = file name, no issues, one account per person"]
    genval["scripts/build-worker-validators.mjs<br/>npm run worker:validators"]
    gen[("worker/src/generated/validators.js")]
    vtest["tests/validators.test.ts<br/>generated file is fresh"]
  end

  subgraph build["npm run build"]
    vite["vite build<br/>bundles src/; the inara sample is a chunk of its own"]
    pagesgen["scripts/generate-pages.mjs"]
    dist[("dist/timelines/index.json<br/>dist/timelines/ID.json<br/>dist/v/ID/index.html")]
  end

  subgraph run["In the browser"]
    published["src/page/page.ts published()<br/>fetch timelines/ID.json"]
    resolve["resolveDoc → TimelineView<br/>no usable calendar: empty, with an issue"]
    save["Save · src/api/client.ts"]
  end

  worker["Worker PUT timeline<br/>worker/src/check.ts timelineProblems<br/>(errors refuse a save, warnings never do)"]

  schema -.-> types
  schema --> validate
  content --> validate
  schema --> genval --> gen
  gen --> vtest
  content --> rules
  model --> rules
  content --> vite
  content --> pagesgen
  vite --> pagesgen --> dist
  dist -->|"GET"| published --> resolve
  model --> resolve
  resolve --> save -->|"doc + base sha"| worker
  gen --> worker
  model --> worker
  worker -.->|"timelineProblems, run on each file"| rules
  worker -->|"commit to master"| content
  wikisync -->|"PR"| content
```

## Where each rule is checked

| Rule | `npm run validate` | Tests (`npm run check`) | Worker on save | Page on load |
|---|---|---|---|---|
| JSON Schema (types, required fields, enums) | yes ([validate.mjs](../../scripts/validate.mjs); before `npm ci` with the generated validators, without address formats) | `tests/validators.test.ts`: the generated validators are fresh; `tests/schema-parity.test.ts`: `types.ts` and `access.ts` match the schemas | yes (generated validators) | no |
| file name = `id` | no | yes, on every file in `content/timelines/` ([model-rules.test.ts](../../tests/model-rules.test.ts)) | yes ([check.ts](../../worker/src/check.ts): the id in the URL) | – |
| each account listed once in `access.json` | no | yes (model-rules.test.ts, through `checkAccessChange`) | yes (`PUT /access`) | – |
| model rules: unique ids, references, dates parse, end ≥ start, one root calendar | no | yes, on every file in `content/timelines/` (`resolveDoc` has no issues) | yes (`timelineProblems` → `resolveDoc`, errors only) | yes (`resolveDoc` issues) |
| model warnings: a calendar, band or globe calendar that does not exist, overlapping eras, a parent chain that loops | no | listed only as warnings; a content file must have none | never refuse a save | shown in the info box as "worth a look" |
| a document with no usable calendar | no | – | refused (no calendar) | opens empty, with its issue in the info box |
| size limits (events, eras, calendars, leap years) | no | no | yes ([check.ts](../../worker/src/check.ts)) | no |

## Files

- [schema/timeline.schema.json](../../schema/timeline.schema.json), [schema/access.schema.json](../../schema/access.schema.json), [src/core/types.ts](../../src/core/types.ts)
- [scripts/validate.mjs](../../scripts/validate.mjs), [scripts/build-worker-validators.mjs](../../scripts/build-worker-validators.mjs), [scripts/generate-pages.mjs](../../scripts/generate-pages.mjs)
- [src/core/model.ts](../../src/core/model.ts) (`resolveDoc`, `Issue.severity`), [src/core/paths.ts](../../src/core/paths.ts), [worker/src/check.ts](../../worker/src/check.ts), [worker/src/generated/validators.js](../../worker/src/generated/validators.js)
- [src/page/page.ts](../../src/page/page.ts) (`published`), [src/main.ts](../../src/main.ts) (`loadDoc`), [src/api/client.ts](../../src/api/client.ts)
- [tests/model-rules.test.ts](../../tests/model-rules.test.ts), [tests/schema-parity.test.ts](../../tests/schema-parity.test.ts), [tests/validators.test.ts](../../tests/validators.test.ts)

# 5 · Content data flow

**How to read this.** A timeline is one JSON file. This diagram follows it from the schema that describes it, through
the checks that guard it, into the built site and back out of the browser when someone saves. Cylinders are files,
boxes are scripts or code, and each edge says which command or call moves the data. Drawn as of `master` at `c8904f3`.

```mermaid
flowchart LR
  schema[("schema/timeline.schema.json<br/>schema/access.schema.json")]
  types["src/core/types.ts<br/>TypeScript mirror, kept by hand"]
  content[("content/timelines/ID.timeline.json<br/>content/access.json")]
  wikisync["wiki sync task (VPS)<br/>opens PRs for inara.timeline.json"]

  subgraph checks["Checks"]
    validate["scripts/validate.mjs<br/>npm run validate: schema, id = file name, unique accounts"]
    model["src/core/model.ts resolveDoc<br/>rules a schema can't express"]
    genval["scripts/build-worker-validators.mjs<br/>npm run worker:validators"]
    gen[("worker/src/generated/validators.js")]
    vtest["tests/validators.test.ts<br/>generated file is fresh"]
  end

  subgraph build["npm run build"]
    vite["vite build<br/>bundles src/ + inara sample"]
    pagesgen["scripts/generate-pages.mjs"]
    dist[("dist/timelines/index.json<br/>dist/timelines/ID.json<br/>dist/v/ID/index.html")]
  end

  subgraph run["In the browser"]
    published["src/main.ts published()<br/>fetch timelines/ID.json"]
    resolve["resolveDoc → TimelineView"]
    save["Save · src/api/client.ts"]
  end

  worker["Worker PUT timeline<br/>worker/src/check.ts timelineProblems"]

  schema -.-> types
  schema --> validate
  content --> validate
  schema --> genval --> gen
  gen --> vtest
  content --> vite
  content --> pagesgen
  vite --> pagesgen --> dist
  dist -->|"GET"| published --> resolve
  model --> resolve
  resolve --> save -->|"doc + base sha"| worker
  gen --> worker
  model --> worker
  worker -->|"commit to master"| content
  wikisync -->|"PR"| content
```

## Where each rule is checked

| Rule | `npm run validate` | Worker on save | Page on load |
|---|---|---|---|
| JSON Schema (types, required fields, enums) | yes ([validate.mjs](../../scripts/validate.mjs)) | yes (generated validators) | no |
| file name = `id` | yes | yes ([check.ts](../../worker/src/check.ts)) | – |
| model rules: unique ids, references, dates parse, end ≥ start, one root calendar | only via `tests/calendar.test.ts` for `inara` | yes (`timelineProblems` → `resolveDoc`) | yes (`resolveDoc` issues) |
| size limits (events, eras, calendars, leap years) | no | yes ([check.ts](../../worker/src/check.ts)) | no |

## Files

- [schema/timeline.schema.json](../../schema/timeline.schema.json), [schema/access.schema.json](../../schema/access.schema.json), [src/core/types.ts](../../src/core/types.ts)
- [scripts/validate.mjs](../../scripts/validate.mjs), [scripts/build-worker-validators.mjs](../../scripts/build-worker-validators.mjs), [scripts/generate-pages.mjs](../../scripts/generate-pages.mjs)
- [src/core/model.ts](../../src/core/model.ts), [worker/src/check.ts](../../worker/src/check.ts), [worker/src/generated/validators.js](../../worker/src/generated/validators.js)
- [src/main.ts](../../src/main.ts) (`published`, `loadDoc`), [src/api/client.ts](../../src/api/client.ts)
- [tests/validators.test.ts](../../tests/validators.test.ts), [tests/calendar.test.ts](../../tests/calendar.test.ts)

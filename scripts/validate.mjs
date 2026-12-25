// Checks every timeline in content/timelines/ against schema/timeline.schema.json, and
// content/access.json against schema/access.schema.json. The rules a schema cannot state (a timeline's id is its file
// name, each account is listed once, the model's rules) run on the same files in tests/model-rules.test.ts, with the
// code the page and the API use. Schema errors are worded by src/core/schema-errors.js, the same words the timeline
// API sends back when it refuses a save (`schemaErrors`).
//
// Run with: npm run validate. It works in a fresh checkout too, before npm ci: without Ajv it uses the validators the
// timeline API ships (worker/src/generated/validators.js, the same schemas compiled), which check everything but the
// "uri" format of a few addresses. CI always has Ajv, and fails here when it does not.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describeSchemaErrors } from "../src/core/schema-errors.js";

const read = (url) => JSON.parse(readFileSync(url, "utf8"));
const at = (rel) => new URL(`../${rel}`, import.meta.url);
const { timeline, access } = await validators();

async function validators() {
  let Ajv2020, addFormats;
  try {
    ({ default: Ajv2020 } = await import("ajv/dist/2020.js"));
    ({ default: addFormats } = await import("ajv-formats"));
  } catch (e) {
    if (e.code !== "ERR_MODULE_NOT_FOUND" || process.env.CI) throw e;
    console.log("Ajv is not installed: using the timeline API's validators, which leave the format of addresses to CI.");
    const { validateTimeline, validateAccess } = await import("../worker/src/generated/validators.js");
    return { timeline: validateTimeline, access: validateAccess };
  }
  const ajv = new Ajv2020({ allErrors: true });
  addFormats(ajv);
  return { timeline: ajv.compile(read(at("schema/timeline.schema.json"))), access: ajv.compile(read(at("schema/access.schema.json"))) };
}

let failed = 0;

function check(rel, validate) {
  let doc;
  try {
    doc = read(at(rel));
  } catch (e) {
    failed++;
    console.error(`✗ ${rel}: not JSON (${e.message})`);
    return;
  }
  const errors = validate(doc) ? [] : describeSchemaErrors(rel, validate.errors);
  if (!errors.length) return void console.log(`✓ ${rel}`);
  failed++;
  console.error(`✗ ${rel}`);
  for (const line of errors) console.error(`    ${line}`);
}

const timelinesIn = (dir) => (existsSync(at(dir)) ? readdirSync(at(dir)).filter((f) => f.endsWith(".timeline.json")) : []);

const saved = timelinesIn("content/timelines");
if (!saved.length) {
  console.error("No content/timelines/*.timeline.json to check.");
  failed++;
}
for (const file of saved) check(`content/timelines/${file}`, timeline);

if (existsSync(at("content/access.json"))) check("content/access.json", access);

process.exit(failed ? 1 : 0);

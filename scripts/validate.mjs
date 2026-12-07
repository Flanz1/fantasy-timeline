// Checks every timeline in examples/ and content/timelines/ against schema/timeline.schema.json, and
// content/access.json against schema/access.schema.json.
// Run with: npm run validate

import { existsSync, readdirSync, readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const read = (url) => JSON.parse(readFileSync(url, "utf8"));
const at = (rel) => new URL(`../${rel}`, import.meta.url);
const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
const timeline = ajv.compile(read(at("schema/timeline.schema.json")));
const access = ajv.compile(read(at("schema/access.schema.json")));

let failed = 0;

/** Checks one file; `also` adds a rule the schema cannot state and returns what is wrong, if anything. */
function check(rel, validate, also) {
  let doc;
  try {
    doc = read(at(rel));
  } catch (e) {
    failed++;
    console.error(`✗ ${rel}: not JSON (${e.message})`);
    return;
  }
  const errors = validate(doc) ? [] : (validate.errors ?? []).map((err) => `${err.instancePath || "/"} ${err.message}`);
  const extra = errors.length ? null : also?.(doc);
  if (extra) errors.push(extra);
  if (!errors.length) return void console.log(`✓ ${rel}`);
  failed++;
  console.error(`✗ ${rel}`);
  for (const line of errors) console.error(`    ${line}`);
}

const timelinesIn = (dir) => (existsSync(at(dir)) ? readdirSync(at(dir)).filter((f) => f.endsWith(".timeline.json")) : []);

const examples = timelinesIn("examples");
for (const file of examples) check(`examples/${file}`, timeline);
if (!examples.length) {
  console.error("No examples/*.timeline.json to check.");
  failed++;
}

// A saved timeline is found by its file name, so the two must agree (the timeline API saves them that way).
for (const file of timelinesIn("content/timelines")) {
  const id = file.slice(0, -".timeline.json".length);
  check(`content/timelines/${file}`, timeline, (doc) => (doc.id === id ? null : `/id must be "${id}", the name of the file`));
}

if (existsSync(at("content/access.json"))) {
  check("content/access.json", access, (doc) => (new Set(doc.users.map((u) => u.id)).size === doc.users.length ? null : "/users lists the same account id twice"));
}

process.exit(failed ? 1 : 0);

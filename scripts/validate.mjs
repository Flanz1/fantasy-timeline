// Checks every timeline in examples/ against schema/timeline.schema.json.
// Run with: npm run validate

import { readdirSync, readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const read = (url) => JSON.parse(readFileSync(url, "utf8"));
const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(read(new URL("../schema/timeline.schema.json", import.meta.url)));

const dir = new URL("../examples/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".timeline.json"));
let failed = 0;
for (const file of files) {
  let doc;
  try {
    doc = read(new URL(file, dir));
  } catch (e) {
    failed++;
    console.error(`✗ examples/${file}: not JSON (${e.message})`);
    continue;
  }
  if (validate(doc)) {
    console.log(`✓ examples/${file}`);
    continue;
  }
  failed++;
  console.error(`✗ examples/${file}`);
  for (const err of validate.errors ?? []) console.error(`    ${err.instancePath || "/"} ${err.message}`);
}
if (!files.length) {
  console.error("No examples/*.timeline.json to check.");
  process.exit(1);
}
process.exit(failed ? 1 : 0);

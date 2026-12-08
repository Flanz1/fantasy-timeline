// Schema errors in words: how `npm run validate` (scripts/validate.mjs) and the timeline API (worker/src/check.ts) say
// what a JSON schema found wrong with a file, so both say it the same way. Plain JavaScript with no imports, so the
// validate script (plain Node, no TypeScript) and the Worker load this one copy; its types are in schema-errors.d.ts.
// The errors are typed by their shape, so nothing here needs Ajv. No DOM, like the rest of src/core.
//
// Adapted from world-globe-embed src/shared/schema-errors.ts (https://github.com/Flanz1/world-globe-embed/blob/main/src/shared/schema-errors.ts),
// last compared at 93d3da6. Intended differences: plain JavaScript (types in schema-errors.d.ts) instead of TypeScript,
// and only the wording the timeline schema needs: the globe's `propertyNames` (map slot names) and `minItems` (polygon
// rings) wordings are left out; `additionalProperties`, `enum` and the `.color` pattern are the same.

/** @typedef {import("./schema-errors").SchemaErrorLike} SchemaErrorLike */
/** @typedef {import("./schema-errors").SchemaProblem} SchemaProblem */

/**
 * Each error in words, leaving out the ones that only repeat another (an if/then failure always comes with the error
 * inside the branch).
 * @param {readonly SchemaErrorLike[] | null | undefined} errors
 * @returns {SchemaProblem[]}
 */
export function schemaProblems(errors) {
  return (errors ?? [])
    .filter((e) => e.keyword !== "if")
    .map((e) => {
      const at = e.instancePath ? e.instancePath.replace(/^\//, "").replace(/\//g, ".") : "(top level)";
      let msg = e.message ?? "is invalid";
      if (e.keyword === "additionalProperties") msg = `has an unknown field "${e.params?.additionalProperty}"`;
      if (e.keyword === "enum") msg += `: ${JSON.stringify(e.params?.allowedValues)}`;
      if (e.keyword === "pattern" && at.endsWith(".color")) msg = "must be a colour like #c0392b or #c33";
      return { at, msg };
    });
}

/**
 * One line per error, `<file>: <where> <what>`, as `npm run validate` lists them.
 * @param {string} file
 * @param {readonly SchemaErrorLike[] | null | undefined} errors
 * @returns {string[]}
 */
export function describeSchemaErrors(file, errors) {
  return schemaProblems(errors).map((p) => `${file}: ${p.at} ${p.msg}`);
}

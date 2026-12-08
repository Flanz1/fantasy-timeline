// Types for schema-errors.js (plain JavaScript so scripts/validate.mjs can load it without TypeScript).

/** One schema error, as much of Ajv's ErrorObject as the wording reads. */
export interface SchemaErrorLike {
  keyword: string;
  /** JSON Pointer to the value, "" for the whole file. */
  instancePath: string;
  message?: string;
  params?: Record<string, unknown>;
}

/** Where in the file ("events.3.color", or "(top level)") and what is wrong there. */
export interface SchemaProblem {
  at: string;
  msg: string;
}

/** Each error in words, leaving out the ones that only repeat another (an if/then failure always comes with the error inside the branch). */
export function schemaProblems(errors: readonly SchemaErrorLike[] | null | undefined): SchemaProblem[];

/** One line per error, `<file>: <where> <what>`, as `npm run validate` lists them. */
export function describeSchemaErrors(file: string, errors: readonly SchemaErrorLike[] | null | undefined): string[];

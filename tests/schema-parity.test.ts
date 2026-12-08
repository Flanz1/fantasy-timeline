/**
 * The JSON schemas (schema/*.schema.json) and the hand-written TypeScript that mirrors them (src/core/types.ts,
 * src/core/access.ts, SLUG in src/core/paths.ts) must say the same thing. The types are read with the TypeScript
 * checker (the same approach as the globe's tests/schema-parity.test.ts), so this compares each object's keys and
 * required keys, each enum with its constant or literal union, and the limits that have a named constant. A schema change
 * without the matching TS change (or the reverse) fails here.
 *
 * The checker is the one in the `typescript` package (7.x), whose JavaScript API is `typescript/unstable/sync`: it runs
 * the native compiler as a child process, so this file needs no probe file. Types are named by a path from an exported
 * name, e.g. "TimelineDoc.calendars[].yearCount" (`[]` is an array's element type; optional and null are stripped).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { API, SymbolFlags, type Checker, type Project, type Type } from "typescript/unstable/sync";
import timeline from "../schema/timeline.schema.json";
import access from "../schema/access.schema.json";
import { MAX_USERS, PERMISSIONS } from "../src/core/access";
import { SLUG } from "../src/core/paths";

/** The repository root as a path the compiler accepts ("C:/…/repo" on Windows too); this file is in tests/. */
const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/(?=[A-Za-z]:)/, "").replace(/\/$/, "");

type Json = { [k: string]: unknown };
const schema = (name: string): Json => ({ timeline, access })[name as "timeline" | "access"] as Json;

/** The node at a JSON pointer ("timeline#/$defs/calendar"), following local $refs on the way and at the end. */
function at(ref: string): Json {
  const [name, pointer = ""] = ref.split("#");
  const doc = schema(name);
  const follow = (n: Json): Json => (typeof n.$ref === "string" ? follow(walk(n.$ref.slice(1))) : n);
  const walk = (p: string): Json =>
    p
      .split("/")
      .filter(Boolean)
      .reduce<Json>((n, key) => {
        const next = follow(n)[key] as Json | undefined;
        if (!next) throw new Error(`${ref}: no "${key}"`);
        return next;
      }, doc);
  return follow(walk(pointer));
}

const schemaKeys = (ref: string) => {
  const n = at(ref);
  return { keys: Object.keys(n.properties as Json).sort(), required: ((n.required as string[] | undefined) ?? []).slice().sort() };
};

/* ── The TypeScript side ── */

let api: API;
let checker: Checker;
let project: Project | undefined;
let modules: Map<string, ReadonlyMap<string, Type>>;

/** The exported types of a module, by name. */
function exportedTypes(file: string): ReadonlyMap<string, Type> {
  if (!modules.has(file)) {
    // One snapshot for the whole file: a second one would invalidate the types already read.
    project ??= api.updateSnapshot({ openProjects: [`${ROOT}/tsconfig.json`] }).getProjects()[0];
    checker = project.checker;
    const source = project.program.getSourceFile(`${ROOT}/${file}`);
    const mod = source && checker.getSymbolAtLocation(source);
    if (!mod) throw new Error(`${file} is not part of tsconfig.json`);
    modules.set(file, new Map(checker.getExportsOfModule(mod).map((s) => [s.name, checker.getDeclaredTypeOfSymbol(s)])));
  }
  return modules.get(file)!;
}

/** The type at `path` ("Name.prop.prop[]") from the exports of `file`, without null and undefined. */
function tsType(file: string, typePath: string): Type {
  const [name, ...rest] = typePath.split(".");
  let t = exportedTypes(file).get(name);
  if (!t) throw new Error(`${file} exports no type ${name}`);
  for (const step of rest) {
    const [prop, ...arrays] = step.split("[]");
    const symbol = checker.getPropertyOfType(t, prop);
    if (!symbol) throw new Error(`${typePath}: no property ${prop}`);
    t = checker.getNonNullableType(checker.getTypeOfSymbol(symbol)!)!;
    for (let i = 0; i < arrays.length; i++) {
      if (!checker.isArrayType(t)) throw new Error(`${typePath}: ${prop} is not an array`);
      t = checker.getNonNullableType(checker.getTypeArguments(t as never)[0])!;
    }
  }
  return t;
}

/** Property names of an object type, and those that are not optional. */
function tsKeys(file: string, typePath: string): { keys: string[]; required: string[] } {
  const type = tsType(file, typePath); // first: it sets up `checker`
  const props = checker.getPropertiesOfType(type);
  return {
    keys: props.map((p) => p.name).sort(),
    required: props.filter((p) => !(p.flags & SymbolFlags.Optional)).map((p) => p.name).sort(),
  };
}

/** The values of a literal type or union of literals. */
function tsLiterals(file: string, typePath: string): (string | number)[] {
  const t = tsType(file, typePath);
  const parts = t.isUnionType() ? t.getTypes() : [t];
  return parts.map((p) => {
    if (!p.isLiteralType()) throw new Error(`${typePath}: ${checker.typeToString(p)} is not a literal`);
    return p.value as string | number;
  });
}

beforeAll(() => {
  project = undefined; // a fresh snapshot per run
  api = new API({ cwd: ROOT });
  modules = new Map();
});
afterAll(() => api?.close());

/* ── What is compared ── */

const TYPES = "src/core/types.ts";
const ACCESS = "src/core/access.ts";
const T = "timeline#/$defs/";

/** Schema object (JSON pointer) → the file and type path of the TS type with the same keys and the same required keys. */
const OBJECTS: [string, string, string][] = [
  ["timeline", TYPES, "TimelineDoc"],
  [`${T}dateObject`, TYPES, "DateObject"],
  [`${T}calendar`, TYPES, "Calendar"],
  [`${T}calendar/properties/yearCount`, TYPES, "Calendar.yearCount"],
  [`${T}calendar/properties/yearCount/properties/after`, TYPES, "Calendar.yearCount.after"],
  [`${T}calendar/properties/anchors/items`, TYPES, "Calendar.anchors[]"],
  [`${T}yearSuffix`, TYPES, "YearSuffix"],
  [`${T}month`, TYPES, "Month"],
  [`${T}leapRule`, TYPES, "LeapRule"],
  [`${T}era`, TYPES, "Era"],
  [`${T}track`, TYPES, "Track"],
  [`${T}category`, TYPES, "Category"],
  [`${T}event`, TYPES, "TimelineEvent"],
  [`${T}event/properties/fields/items`, TYPES, "TimelineEvent.fields[]"],
  [`${T}globeRef`, TYPES, "GlobeRef"],
  ["timeline#/properties/integrations", TYPES, "TimelineDoc.integrations"],
  [`${T}wikiIntegration`, TYPES, "WikiIntegration"],
  [`${T}globeIntegration`, TYPES, "GlobeIntegration"],
  [`${T}globeIntegration/properties/year`, TYPES, "GlobeIntegration.year"],
  [`${T}view`, TYPES, "ViewConfig"],
  [`${T}view/properties/range`, TYPES, "ViewConfig.range"],
  [`${T}view/properties/axis`, TYPES, "ViewConfig.axis"],
  [`${T}view/properties/eraStrip`, TYPES, "ViewConfig.eraStrip"],
  [`${T}view/properties/infoBox`, TYPES, "ViewConfig.infoBox"],
  ["access", ACCESS, "AccessFile"],
  ["access#/properties/users/items", ACCESS, "AccessUser"],
];

/**
 * Differences that exist today and are left alone on purpose (this test does not change schema/ or the types), as
 * "<pointer> <key>" → why. They are left out of both the key and the required comparison. Remove the entry when the
 * two agree; the "every known difference still exists" test fails while one no longer differs. Empty today.
 */
const KNOWN_DIFF: Record<string, string> = {};

/** Schema enum (or const) → the TS literal union at a type path, and the constant in the code that lists the same values. */
const ENUMS: [string, string, string, (readonly (string | number)[])?][] = [
  [`${T}calendar/properties/kind`, TYPES, "Calendar.kind"],
  [`${T}globeRef/properties/view`, TYPES, "GlobeRef.view"],
  [`${T}globeIntegration/properties/year/properties/before`, TYPES, "GlobeIntegration.year.before"],
  [`${T}view/properties/scale`, TYPES, "ViewConfig.scale"],
  [`${T}view/properties/infoBox/properties/position`, TYPES, "ViewConfig.infoBox.position"],
  [`${T}wikiIntegration/properties/type`, TYPES, "WikiIntegration.type"],
  ["timeline#/properties/version", TYPES, "TimelineDoc.version"],
  ["access#/properties/users/items/properties/permissions/items", ACCESS, "AccessUser.permissions[]", PERMISSIONS],
];

/** Schema limit (pointer and keyword) → the constant the code checks against. */
const LIMITS: [string, "maxItems" | "pattern", number | string][] = [
  ["access#/properties/users", "maxItems", MAX_USERS],
  [`${T}slug`, "pattern", SLUG.source],
];

describe("the schemas and the TypeScript types say the same thing", { timeout: 60_000 }, () => {
  it("reads the types", () => {
    // A sanity check on the checker: a known type resolves, through an array and through an optional property.
    expect(tsKeys(TYPES, "TimelineEvent").required).toEqual(["id", "name", "start"]);
    expect(tsKeys(TYPES, "TimelineDoc.calendars[]").keys).toContain("kind");
    expect(tsKeys(TYPES, "TimelineDoc.view.infoBox").keys).toContain("globe");
    expect(tsLiterals(TYPES, "Calendar.kind").sort()).toEqual(["fixed", "lunar", "observed"]);
    expect(() => tsType(TYPES, "TimelineDoc.nope")).toThrow();
  });

  it("every object definition in the timeline schema is compared", () => {
    const defs = (schema("timeline").$defs ?? {}) as Record<string, Json>;
    const objects = Object.entries(defs).filter(([, d]) => d.type === "object" && d.properties).map(([name]) => `${T}${name}`);
    expect(objects.filter((o) => !OBJECTS.some(([ref]) => ref === o))).toEqual([]);
  });

  it.each(OBJECTS)("%s has the keys of %s", (ref, file, typePath) => {
    const s = schemaKeys(ref);
    const t = tsKeys(file, typePath);
    const known = (keys: string[]) => keys.filter((k) => !KNOWN_DIFF[`${ref} ${k}`]);
    expect(known(t.keys), `keys of ${typePath} vs ${ref}`).toEqual(known(s.keys));
    expect(known(t.required), `required keys of ${typePath} vs ${ref}`).toEqual(known(s.required));
  });

  it.each(ENUMS.map(([ref, file, typePath, constant]) => [ref, typePath, file, constant] as const))("%s matches %s", (ref, typePath, file, constant) => {
    const n = at(ref);
    const got = (n.enum ?? [n.const]) as (string | number)[];
    expect([...tsLiterals(file, typePath)].sort(), `${typePath} vs ${ref}`).toEqual([...got].sort());
    if (constant) expect([...constant], `constant vs ${ref}`).toEqual(got);
  });

  it.each(LIMITS)("%s %s is the constant", (ref, keyword, value) => {
    expect(at(ref)[keyword]).toBe(value);
  });

  it("every known difference still exists (remove it from KNOWN_DIFF when the two agree)", () => {
    const stale = Object.keys(KNOWN_DIFF).filter((k) => {
      const [ref, key] = k.split(" ");
      const row = OBJECTS.find(([r]) => r === ref);
      if (!row) return true;
      const s = schemaKeys(ref);
      const t = tsKeys(row[1], row[2]);
      // Stale only when the two agree on both: whether the key exists and whether it is required.
      return s.keys.includes(key) === t.keys.includes(key) && s.required.includes(key) === t.required.includes(key);
    });
    expect(stale).toEqual([]);
  });
});

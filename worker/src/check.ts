/**
 * Everything a timeline must pass before the API writes it to the repository: its schema, the rules the schema cannot
 * express (src/core/model.ts) and a few limits that keep one save from tying up the Worker or the page.
 */
import { leapCycle, leapTokens } from "../../src/core/calendar";
import { resolveDoc } from "../../src/core/model";
import { timelinePath } from "../../src/core/paths";
import { schemaProblems, type SchemaErrorLike } from "../../src/core/schema-errors.js";
import type { TimelineDoc } from "../../src/core/types";
import { validateTimeline, type ValidateFn } from "./generated/validators.js";

export const MAX_EVENTS = 20_000;
const MAX_ERAS = 2_000;
const MAX_CALENDARS = 50;
/** Months in one year of a calendar, counting every `repeat`. */
const MAX_MONTHS = 1_000;
const MAX_ANCHORS = 1_000;
const MAX_LEAP_RULES = 20;
/**
 * Years before a calendar's leap rules repeat (the Gregorian rule is 400). The calendar engine builds a table this long
 * whenever the timeline opens. It accepts up to MAX_LEAP_CYCLE (src/core/calendar.ts) so any copy still opens; a save
 * is held to this much shorter cycle so a shared timeline opens quickly for everyone.
 */
const MAX_LEAP_YEARS = 10_000;
/** How many of the model's problems are sent back; a broken file can have thousands. */
const MAX_PROBLEMS = 20;

/*
 * Sizes checked before the schema (sizeProblem). The schema validator lists every error, and a 2 MB body can fail in
 * a million places (each error is an object of up to about 300 bytes: far over a Worker's 128 MB), so any list the schema
 * looks into is held to a size the save would refuse anyway, or that no real timeline comes near.
 */
const MAX_TRACKS = 1_000;
const MAX_CATEGORIES = 1_000;
/** An event's tags and info-box rows. */
const MAX_TAGS = 100;
const MAX_FIELDS = 100;
/** The schema's own maxItems for an event's globe regions (it would still look at every item). */
const MAX_REGIONS = 12;
/** Fields in any one object: the schema's objects have at most 16, and the globe's extra URL parameters few. */
const MAX_KEYS = 100;
/** The schema looks no deeper than about 6 levels (calendars.0.anchors.0.date.year), so nothing deeper is counted. */
const MAX_DEPTH = 8;
/**
 * List entries and fields in the whole timeline, counted together. The lists above are limited one at a time, but they
 * multiply (20,000 events of 100 fields each), and an entry can fail the schema in about two places (an empty info-box
 * row lacks both label and value). The real timeline is about 35 bytes an entry, so a full 2 MB one holds some 60,000;
 * 100,000 holds a refused save's errors to some 60 MB (about 200,000 errors; world-globe-embed#348 measured 290 bytes
 * each), under the Worker's 128 MB.
 */
export const MAX_ENTRIES = 100_000;

/** The most entries a list may hold, by the field it is in (wherever that field is: "calendars" is also the info box's list). */
const MAX_ITEMS: Readonly<Record<string, number>> = {
  events: MAX_EVENTS,
  eras: MAX_ERAS,
  calendars: MAX_CALENDARS,
  tracks: MAX_TRACKS,
  categories: MAX_CATEGORIES,
  months: MAX_MONTHS,
  monthNames: MAX_MONTHS,
  anchors: MAX_ANCHORS,
  leap: MAX_LEAP_RULES,
  tags: MAX_TAGS,
  fields: MAX_FIELDS,
  regions: MAX_REGIONS,
  // The era strip's bands, named by the eras.
  bands: MAX_ERAS,
};

/**
 * Why `data` is too big to check against the schema, or null. Only what the schema would look into is counted: a list
 * under a field it doesn't know is refused by the schema without looking inside it.
 */
export function sizeProblem(data: unknown): string | null {
  let entries = 0;
  const tooMany = `A timeline holds at most ${MAX_ENTRIES} list entries and fields in all.`;
  const walk = (v: unknown, at: string, key: string, depth: number): string | null => {
    if (depth > MAX_DEPTH || !v || typeof v !== "object") return null;
    if (Array.isArray(v)) {
      const max = Object.hasOwn(MAX_ITEMS, key) ? MAX_ITEMS[key] : undefined;
      if (max === undefined) return null;
      if (v.length > max) return depth === 1 ? `A timeline holds at most ${max} ${key}.` : `${clip(at)} has more than ${max} entries.`;
      if ((entries += v.length) > MAX_ENTRIES) return tooMany;
      for (let i = 0; i < v.length; i++) {
        const p = walk(v[i], `${at}.${i}`, "", depth + 1);
        if (p) return p;
      }
      return null;
    }
    const keys = Object.keys(v);
    if (keys.length > MAX_KEYS) return `${at ? clip(at) : "The timeline"} has more than ${MAX_KEYS} fields.`;
    if ((entries += keys.length) > MAX_ENTRIES) return tooMany;
    for (const k of keys) {
      const p = walk((v as Record<string, unknown>)[k], at ? `${at}.${k}` : k, k, depth + 1);
      if (p) return p;
    }
    return null;
  };
  return walk(data, "", "", 0);
}

/* Schema errors, the way world-globe-embed worker/src/http.ts (schemaError) answers them. */

/** How many schema errors a response lists (a file can be mostly wrong; the message still counts them all). */
export const MAX_SCHEMA_ERRORS = 100;

/** Longest schema error line a response carries: a line can quote a field name from the request, which has no length limit. */
export const MAX_SCHEMA_LINE = 300;

const clip = (s: string) => (s.length > MAX_SCHEMA_LINE ? `${s.slice(0, MAX_SCHEMA_LINE - 1)}…` : s);

/** A file that fails its schema: one line for the message, and every error as `npm run validate` lists them. */
export interface SchemaFailure {
  /** "<what> doesn't match its schema: <where> <what is wrong>", naming the first error and how many more there are. */
  message: string;
  /** "<file>: <where> <what is wrong>", one per error (at most MAX_SCHEMA_ERRORS). */
  errors: string[];
}

/**
 * Null when `data` matches the schema; otherwise what is wrong, worded as the build words it (src/core/schema-errors.js).
 * `file` starts each listed error (the repository path, as `npm run validate` prints it); `what` starts the message.
 */
export function schemaError(v: ValidateFn, data: unknown, file: string, what = file): SchemaFailure | null {
  if (v(data)) return null;
  // Count every error, but keep and word only the ones the response lists: a hostile body can fail in tens of thousands
  // of places. One pass, no copy of the list.
  const kept: SchemaErrorLike[] = [];
  let count = 0;
  for (const e of v.errors ?? []) {
    if (e.keyword === "if") continue;
    count++;
    if (kept.length < MAX_SCHEMA_ERRORS) kept.push(e);
  }
  // The validator keeps its last errors until it runs again; let them go now.
  v.errors = null;
  const shown = schemaProblems(kept);
  const more = count - 1;
  const first = shown[0] ? `: ${clip(`${shown[0].at} ${shown[0].msg}`)}${more > 0 ? `, and ${more} more problem${more === 1 ? "" : "s"}` : ""}` : "";
  return { message: `${clip(what)} doesn't match its schema${first}.`, errors: shown.map((p) => clip(`${file}: ${p.at} ${p.msg}`)) };
}

/** Only http(s) may become a link or a frame on the page (never `javascript:` and the like). */
function webAddress(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/** How many years pass before the calendar's leap rules repeat, stopping once it is over the limit. */
const leapYears = (rules: readonly { rule: string }[]): number =>
  leapCycle(rules.flatMap((r) => leapTokens(r.rule).map((t) => t.n)), MAX_LEAP_YEARS);

/** The limits that need the whole timeline (the lists' lengths were checked by sizeProblem, before the schema). */
function limitProblems(doc: TimelineDoc): string[] {
  const out: string[] = [];
  for (const c of doc.calendars) {
    const months = (c.months ?? []).reduce((n, m) => n + (m.repeat ?? 1), 0);
    if (months > MAX_MONTHS || (c.monthsPerYear ?? 0) > MAX_MONTHS) out.push(`Calendar "${c.id}" has more than ${MAX_MONTHS} months in a year.`);
    if (leapYears(c.leap ?? []) > MAX_LEAP_YEARS) out.push(`Calendar "${c.id}": its leap rules repeat only after more than ${MAX_LEAP_YEARS} years.`);
  }
  const { wiki, globe } = doc.integrations ?? {};
  if (wiki && !webAddress(wiki.baseUrl)) out.push("The wiki's address must start with https:// or http://.");
  if (globe && !webAddress(globe.baseUrl)) out.push("The globe's address must start with https:// or http://.");
  return out;
}

/** Why `data` can't be saved as the timeline `id`. */
export interface TimelineCheck {
  /** Empty when it can be saved. A schema failure is one problem, its message. */
  problems: string[];
  /** Every schema error, as `npm run validate` lists them (at most MAX_SCHEMA_ERRORS); empty when the schema matched. */
  schemaErrors: string[];
}

export function checkTimeline(data: unknown, id: string): TimelineCheck {
  const only = (problems: string[]): TimelineCheck => ({ problems, schemaErrors: [] });
  const tooBig = sizeProblem(data);
  if (tooBig) return only([tooBig]);
  const bad = schemaError(validateTimeline, data, timelinePath(id), "The timeline");
  if (bad) return { problems: [bad.message], schemaErrors: bad.errors };
  const doc = data as TimelineDoc;
  if (doc.id !== id) return only([`This timeline's id is "${doc.id}", so it can't be saved as "${id}".`]);
  const limits = limitProblems(doc);
  if (limits.length) return only(limits);
  try {
    // Warnings (src/core/model.ts) never stop a save; only errors do.
    const issues = resolveDoc(doc).issues.filter((i) => i.severity === "error");
    return only(issues.slice(0, MAX_PROBLEMS).map((i) => (i.id ? `${i.kind === "era" ? "Era" : "Event"} "${i.id}": ${i.message}` : i.message)));
  } catch (e) {
    return only([e instanceof Error ? e.message : "The timeline's calendars can't be worked out."]);
  }
}

/** Why `data` can't be saved as the timeline `id` (empty = it can). */
export const timelineProblems = (data: unknown, id: string): string[] => checkTimeline(data, id).problems;

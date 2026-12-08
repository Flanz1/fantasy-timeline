/**
 * Everything a timeline must pass before the API writes it to the repository: its schema, the rules the schema cannot
 * express (src/core/model.ts) and a few limits that keep one save from tying up the Worker or the page.
 */
import { leapCycle, leapTokens } from "../../src/core/calendar";
import { resolveDoc } from "../../src/core/model";
import { timelinePath } from "../../src/core/paths";
import { schemaProblems } from "../../src/core/schema-errors.js";
import type { TimelineDoc } from "../../src/core/types";
import { validateTimeline, type ValidateFn } from "./generated/validators.js";

const MAX_EVENTS = 20_000;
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
  // Count every error, but word only the ones the response lists: a hostile body can fail in tens of thousands of places.
  const raw = (v.errors ?? []).filter((e) => e.keyword !== "if");
  const shown = schemaProblems(raw.slice(0, MAX_SCHEMA_ERRORS));
  const more = raw.length - 1;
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

function limitProblems(doc: TimelineDoc): string[] {
  const out: string[] = [];
  if (doc.events.length > MAX_EVENTS) out.push(`A timeline holds at most ${MAX_EVENTS} events.`);
  if ((doc.eras?.length ?? 0) > MAX_ERAS) out.push(`A timeline holds at most ${MAX_ERAS} eras.`);
  if (doc.calendars.length > MAX_CALENDARS) out.push(`A timeline holds at most ${MAX_CALENDARS} calendars.`);
  for (const c of doc.calendars) {
    const months = (c.months ?? []).reduce((n, m) => n + (m.repeat ?? 1), 0);
    if (months > MAX_MONTHS || (c.monthsPerYear ?? 0) > MAX_MONTHS) out.push(`Calendar "${c.id}" has more than ${MAX_MONTHS} months in a year.`);
    if ((c.anchors?.length ?? 0) > MAX_ANCHORS) out.push(`Calendar "${c.id}" has more than ${MAX_ANCHORS} anchors.`);
    if ((c.leap?.length ?? 0) > MAX_LEAP_RULES) out.push(`Calendar "${c.id}" has more than ${MAX_LEAP_RULES} leap rules.`);
    else if (leapYears(c.leap ?? []) > MAX_LEAP_YEARS) out.push(`Calendar "${c.id}": its leap rules repeat only after more than ${MAX_LEAP_YEARS} years.`);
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

/**
 * Everything a timeline must pass before the API writes it to the repository: its schema, the rules the schema cannot
 * express (src/core/model.ts) and a few limits that keep one save from tying up the Worker or the page.
 */
import { resolveDoc } from "../../src/core/model";
import type { TimelineDoc } from "../../src/core/types";
import { validateTimeline, type ValidateFn } from "./generated/validators.js";

export const MAX_EVENTS = 20_000;
export const MAX_ERAS = 2_000;
export const MAX_CALENDARS = 50;
/** Months in one year of a calendar, counting every `repeat`. */
export const MAX_MONTHS = 1_000;
export const MAX_ANCHORS = 1_000;
export const MAX_LEAP_RULES = 20;
/** Years before a calendar's leap rules repeat. The calendar engine builds a table this long (the Gregorian rule is 400). */
export const MAX_LEAP_YEARS = 10_000;
/** How many problems are sent back; a broken file can have thousands. */
const MAX_PROBLEMS = 20;

export function schemaError(v: ValidateFn, data: unknown, what: string): string | null {
  if (v(data)) return null;
  const e = v.errors?.[0];
  return `${what} doesn't match its schema${e ? `: ${e.instancePath || "(top level)"} ${e.message ?? ""}` : ""}.`;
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

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** How many years pass before the calendar's leap rules repeat, stopping once it is over the limit. */
function leapYears(rules: readonly { rule: string }[]): number {
  let cycle = 1;
  for (const r of rules) {
    for (const t of r.rule.split(",")) {
      const n = Number(t.replace("!", ""));
      if (!Number.isInteger(n) || n < 1) continue; // The calendar engine reports a rule it cannot read.
      cycle = (cycle * n) / gcd(cycle, n);
      if (cycle > MAX_LEAP_YEARS) return cycle;
    }
  }
  return cycle;
}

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

/** Why `data` can't be saved as the timeline `id` (empty = it can). */
export function timelineProblems(data: unknown, id: string): string[] {
  const bad = schemaError(validateTimeline, data, "The timeline");
  if (bad) return [bad];
  const doc = data as TimelineDoc;
  if (doc.id !== id) return [`This timeline's id is "${doc.id}", so it can't be saved as "${id}".`];
  const limits = limitProblems(doc);
  if (limits.length) return limits;
  try {
    // Warnings (src/core/model.ts) never stop a save; only errors do.
    const issues = resolveDoc(doc).issues.filter((i) => i.severity === "error");
    return issues.slice(0, MAX_PROBLEMS).map((i) => (i.id ? `${i.kind === "era" ? "Era" : "Event"} "${i.id}": ${i.message}` : i.message));
  } catch (e) {
    return [e instanceof Error ? e.message : "The timeline's calendars can't be worked out."];
  }
}

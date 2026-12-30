// Turns a timeline document into something drawable: every date resolved to
// absolute days, every reference checked. Never throws for bad content; what
// cannot be placed is reported in `issues` and left off the timeline. A document
// with no usable calendar resolves to an empty timeline (`usable` is false)
// with an issue that says why.

import { buildCalendars, DateError, parseDate, spanOf, type CalendarRt, type CalendarSet, type ParsedDate } from "./calendar";
import type { Era, TimelineDoc, TimelineEvent } from "./types";

export interface Issue {
  /** An error is content that cannot be placed or saved; a warning is odd but harmless, and never blocks a save. */
  severity: "error" | "warning";
  kind: "event" | "era" | "calendar" | "timeline";
  id?: string;
  message: string;
}

export interface REvent {
  ev: TimelineEvent;
  /** First and last day covered, inclusive. */
  start: number;
  end: number;
  /** A marker rather than a bar. */
  point: boolean;
  approx: boolean;
  startP: ParsedDate;
  endP?: ParsedDate;
}

export interface REra {
  era: Era;
  start: number;
  end: number;
  open: boolean;
  approx: boolean;
  band: string;
  startP: ParsedDate;
  endP?: ParsedDate;
}

export interface Resolved {
  doc: TimelineDoc;
  set: CalendarSet;
  /** Last day of the setting's present, or of the latest event when `now` is not set. */
  now: number;
  hasNow: boolean;
  events: REvent[];
  eras: REra[];
  bands: string[];
  issues: Issue[];
  /** False when the document has no usable calendar, so nothing could be resolved. */
  usable: boolean;
  /** Earliest and latest day anything occupies. */
  extent: { min: number; max: number };
  axisCal: CalendarRt;
}

const DEFAULT_BAND = "eras";

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of ids) (seen.has(id) ? dup : seen).add(id);
  return [...dup];
}

/** An event or era with its dates worked out. `end` is undefined for a single date. */
interface Dated<T> {
  item: T;
  startP: ParsedDate;
  endP?: ParsedDate;
  start: number;
  end?: number;
  approx: boolean;
}

/** Works out the dates of an event or era, or reports why it cannot be placed. */
function dateItem<T extends { id: string; start: TimelineEvent["start"]; end?: TimelineEvent["end"] }>(
  item: T,
  kind: "event" | "era",
  set: CalendarSet,
  issues: Issue[],
): Dated<T> | null {
  try {
    const startP = parseDate(item.start, set);
    const s = spanOf(startP);
    if (item.end === undefined) return { item, startP, start: s.start, end: undefined, approx: s.approx, endP: undefined };
    const endP = parseDate(item.end, set);
    const e = spanOf(endP);
    if (e.end < s.start) throw new DateError("It ends before it starts.");
    return { item, startP, endP, start: s.start, end: e.end, approx: s.approx || e.approx };
  } catch (e) {
    issues.push({ severity: "error", kind, id: item.id, message: message(e) });
    return null;
  }
}

function placeEvents(dated: Dated<TimelineEvent>[], now: number): REvent[] {
  return dated.map((d) => {
    const ev = d.item;
    const periodEnd = spanOf(d.startP).end;
    if (d.end !== undefined) return { ev, start: d.start, end: d.end, point: false, approx: d.approx, startP: d.startP, endP: d.endP };
    if (ev.ongoing) return { ev, start: d.start, end: Math.max(now, periodEnd), point: false, approx: d.approx, startP: d.startP };
    return { ev, start: d.start, end: periodEnd, point: true, approx: d.approx, startP: d.startP };
  });
}

function placeEras(dated: Dated<Era>[], now: number): { eras: REra[]; bands: string[] } {
  const bands: string[] = [];
  const eras = dated.map((d): REra => {
    const band = d.item.band ?? DEFAULT_BAND;
    if (!bands.includes(band)) bands.push(band);
    return {
      era: d.item,
      start: d.start,
      end: d.end ?? Math.max(now, spanOf(d.startP).end),
      open: d.end === undefined,
      approx: d.approx,
      band,
      startP: d.startP,
      endP: d.endP,
    };
  });
  return { eras, bands };
}

export function resolveDoc(doc: TimelineDoc): Resolved {
  const issues: Issue[] = [];
  let set: CalendarSet;
  try {
    set = buildCalendars(doc.calendars, doc.defaultCalendar);
  } catch (e) {
    return emptyResolved(doc, message(e));
  }
  for (const p of set.problems) issues.push({ severity: "error", kind: "calendar", message: p });
  checkDuplicateIds(doc, issues);

  // Everything dated, first without `now` so that `now` can default to the latest date.
  const datedEvents = doc.events.map((ev) => dateItem(ev, "event", set, issues)).filter((d): d is Dated<TimelineEvent> => !!d);
  const datedEras = (doc.eras ?? []).map((era) => dateItem(era, "era", set, issues)).filter((d): d is Dated<Era> => !!d);

  let latest = -Infinity;
  let earliest = Infinity;
  for (const d of [...datedEvents, ...datedEras]) {
    earliest = Math.min(earliest, d.start);
    latest = Math.max(latest, d.end ?? d.start);
  }
  // Point events and open-ended eras cover their whole starting period (a year, say); count its end too.
  for (const d of [...datedEvents, ...datedEras]) if (d.end === undefined) latest = Math.max(latest, spanOf(d.startP).end);

  let now = Number.isFinite(latest) ? latest : 0;
  let hasNow = false;
  if (doc.now !== undefined) {
    try {
      now = spanOf(parseDate(doc.now, set)).end;
      hasNow = true;
    } catch (e) {
      issues.push({ severity: "error", kind: "timeline", message: `The present day ("now"): ${message(e)}` });
    }
  }

  checkRefs(doc, datedEvents.map((d) => d.item), issues);
  const events = placeEvents(datedEvents, now);
  const { eras, bands } = placeEras(datedEras, now);

  const min = Number.isFinite(earliest) ? earliest : now - 400;
  const max = Math.max(now, Number.isFinite(latest) ? latest : now);

  let axisCal = set.defaultCal;
  const axisId = doc.view?.axis?.calendar;
  if (axisId) {
    const c = set.cals.get(axisId);
    if (c) axisCal = c;
    else issues.push({ severity: "error", kind: "timeline", message: `The axis calendar "${axisId}" does not exist.` });
  }

  checkViewRefs(doc, set, bands, issues);
  checkEraOverlaps(eras, issues);
  checkParentLoops(doc, issues);

  return { doc, set, now, hasNow, events, eras, bands, issues, usable: true, extent: { min, max }, axisCal };
}

const warn = (issues: Issue[], issue: Omit<Issue, "severity">): void => void issues.push({ severity: "warning", ...issue });

function checkDuplicateIds(doc: TimelineDoc, issues: Issue[]): void {
  for (const id of duplicates((doc.tracks ?? []).map((t) => t.id))) issues.push({ severity: "error", kind: "timeline", message: `Two tracks share the id "${id}".` });
  for (const id of duplicates((doc.categories ?? []).map((c) => c.id))) issues.push({ severity: "error", kind: "timeline", message: `Two categories share the id "${id}".` });
  for (const id of duplicates(doc.events.map((e) => e.id))) issues.push({ severity: "error", kind: "event", id, message: `Two events share the id "${id}".` });
  for (const id of duplicates((doc.eras ?? []).map((e) => e.id))) issues.push({ severity: "error", kind: "era", id, message: `Two eras share the id "${id}".` });
}

/** The tracks, categories and parents the placed events name, and the end/ongoing clash. */
function checkRefs(doc: TimelineDoc, events: TimelineEvent[], issues: Issue[]): void {
  const trackIds = new Set((doc.tracks ?? []).map((t) => t.id));
  const categoryIds = new Set((doc.categories ?? []).map((c) => c.id));
  const eventIds = new Set(doc.events.map((e) => e.id));
  const bad = (ev: TimelineEvent, text: string) => issues.push({ severity: "error", kind: "event", id: ev.id, message: text });
  for (const ev of events) {
    if (ev.track && !trackIds.has(ev.track)) bad(ev, `Its track "${ev.track}" does not exist.`);
    if (ev.category && !categoryIds.has(ev.category)) bad(ev, `Its category "${ev.category}" does not exist.`);
    if (ev.parent && (!eventIds.has(ev.parent) || ev.parent === ev.id)) bad(ev, `Its parent "${ev.parent}" does not exist.`);
    if (ev.ongoing && ev.end !== undefined) bad(ev, "It has both an end and “ongoing”.");
  }
}

/** The calendar and band names the view settings refer to (the schema promises they exist). */
function checkViewRefs(doc: TimelineDoc, set: CalendarSet, bands: string[], issues: Issue[]): void {
  for (const id of doc.view?.infoBox?.calendars ?? []) {
    if (!set.cals.has(id)) warn(issues, { kind: "timeline", message: `The details list the calendar "${id}", which does not exist.` });
  }
  for (const b of doc.view?.eraStrip?.bands ?? []) {
    if (!bands.includes(b)) warn(issues, { kind: "timeline", message: `The era strip lists the row "${b}", which has no eras.` });
  }
  const gc = doc.integrations?.globe?.year?.calendar;
  if (gc && !set.cals.has(gc)) warn(issues, { kind: "timeline", message: `The globe's year calendar "${gc}" does not exist.` });
}

/** Two eras of one band that cover a common day. */
function checkEraOverlaps(eras: REra[], issues: Issue[]): void {
  const byBand = new Map<string, REra[]>();
  for (const e of eras) {
    const list = byBand.get(e.band);
    if (list) list.push(e);
    else byBand.set(e.band, [e]);
  }
  for (const [band, list] of byBand) {
    list.sort((a, b) => a.start - b.start);
    let last: REra | undefined;
    for (const e of list) {
      if (last && e.start <= last.end) warn(issues, { kind: "era", id: e.era.id, message: `It overlaps the era "${last.era.id}" in the row "${band}".` });
      if (!last || e.end > last.end) last = e;
    }
  }
}

/** Events whose `parent` chain leads back to themselves. */
function checkParentLoops(doc: TimelineDoc, issues: Issue[]): void {
  const parent = new Map(doc.events.map((e) => [e.id, e.parent] as const));
  const done = new Set<string>();
  for (const ev of doc.events) {
    const chain: string[] = [];
    const at = new Map<string, number>();
    for (let cur: string | undefined = ev.id; cur !== undefined && parent.has(cur) && !done.has(cur); cur = parent.get(cur)) {
      const seen = at.get(cur);
      if (seen !== undefined) {
        // A loop of one is an event that is its own parent, which is an error already.
        if (chain.length - seen > 1) for (const id of chain.slice(seen)) warn(issues, { kind: "event", id, message: "Its parent chain loops back to itself." });
        break;
      }
      at.set(cur, chain.length);
      chain.push(cur);
    }
    for (const id of chain) done.add(id);
  }
}

/** What a document with no usable calendar resolves to: nothing to draw, and the reason. */
function emptyResolved(doc: TimelineDoc, why: string): Resolved {
  const set = buildCalendars([{ id: "none", name: "None", kind: "fixed", months: [{ days: 30, repeat: 12 }] }], "none");
  return {
    doc,
    set,
    now: 0,
    hasNow: false,
    events: [],
    eras: [],
    bands: [],
    issues: [{ severity: "error", kind: "calendar", message: why }],
    usable: false,
    extent: { min: -400, max: 0 },
    axisCal: set.defaultCal,
  };
}

/** `text` as a slug of at most `max` characters: "Époque (old)" is "epoque-old". Empty when nothing in it can be used. */
export function slug(text: string, max = 48): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
}

/** A slug that is unique among `taken`: "battle-of-greyfields", "battle-of-greyfields-2". */
export function uniqueId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = slug(name) || "item";
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) {
    const id = `${base.slice(0, 44)}-${i}`;
    if (!used.has(id)) return id;
  }
}

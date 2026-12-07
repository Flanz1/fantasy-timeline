// Turns a timeline document into something drawable: every date resolved to
// absolute days, every reference checked. Never throws for bad content; what
// cannot be placed is reported in `issues` and left off the timeline.

import { buildCalendars, DateError, parseDate, spanOf, type CalendarRt, type CalendarSet, type ParsedDate } from "./calendar";
import type { Era, TimelineDoc, TimelineEvent } from "./types";

export interface Issue {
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
  /** Earliest and latest day anything occupies. */
  extent: { min: number; max: number };
  axisCal: CalendarRt;
}

const DEFAULT_BAND = "eras";

function message(e: unknown): string {
  return e instanceof DateError || e instanceof Error ? e.message : String(e);
}

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of ids) (seen.has(id) ? dup : seen).add(id);
  return [...dup];
}

export function resolveDoc(doc: TimelineDoc): Resolved {
  const issues: Issue[] = [];
  const set = buildCalendars(doc.calendars, doc.defaultCalendar);
  for (const p of set.problems) issues.push({ kind: "calendar", message: p });

  const trackIds = new Set((doc.tracks ?? []).map((t) => t.id));
  const categoryIds = new Set((doc.categories ?? []).map((c) => c.id));
  const eventIds = new Set(doc.events.map((e) => e.id));

  for (const id of duplicates((doc.tracks ?? []).map((t) => t.id))) issues.push({ kind: "timeline", message: `Two tracks share the id "${id}".` });
  for (const id of duplicates((doc.categories ?? []).map((c) => c.id))) issues.push({ kind: "timeline", message: `Two categories share the id "${id}".` });
  for (const id of duplicates(doc.events.map((e) => e.id))) issues.push({ kind: "event", id, message: `Two events share the id "${id}".` });
  for (const id of duplicates((doc.eras ?? []).map((e) => e.id))) issues.push({ kind: "era", id, message: `Two eras share the id "${id}".` });

  // Everything dated, first without `now` so that `now` can default to the latest date.
  interface Dated<T> {
    item: T;
    startP: ParsedDate;
    endP?: ParsedDate;
    start: number;
    end?: number;
    approx: boolean;
  }
  const date = <T extends { id: string; start: TimelineEvent["start"]; end?: TimelineEvent["end"] }>(item: T, kind: "event" | "era"): Dated<T> | null => {
    try {
      const startP = parseDate(item.start, set);
      const s = spanOf(startP);
      if (item.end === undefined) return { item, startP, start: s.start, end: undefined, approx: s.approx, endP: undefined };
      const endP = parseDate(item.end, set);
      const e = spanOf(endP);
      if (e.end < s.start) throw new DateError("It ends before it starts.");
      return { item, startP, endP, start: s.start, end: e.end, approx: s.approx || e.approx };
    } catch (e) {
      issues.push({ kind, id: item.id, message: message(e) });
      return null;
    }
  };

  const datedEvents = doc.events.map((ev) => date(ev, "event")).filter((d): d is Dated<TimelineEvent> => !!d);
  const datedEras = (doc.eras ?? []).map((era) => date(era, "era")).filter((d): d is Dated<Era> => !!d);

  let latest = -Infinity;
  let earliest = Infinity;
  for (const d of [...datedEvents, ...datedEras]) {
    earliest = Math.min(earliest, d.start);
    latest = Math.max(latest, d.end ?? d.start);
  }
  // Point events cover their whole period (a year, say); count its end too.
  for (const d of datedEvents) if (d.end === undefined) latest = Math.max(latest, spanOf(d.startP).end);

  let now = Number.isFinite(latest) ? latest : 0;
  let hasNow = false;
  if (doc.now !== undefined) {
    try {
      now = spanOf(parseDate(doc.now, set)).end;
      hasNow = true;
    } catch (e) {
      issues.push({ kind: "timeline", message: `The present day ("now"): ${message(e)}` });
    }
  }

  const events: REvent[] = [];
  for (const d of datedEvents) {
    const ev = d.item;
    if (ev.track && !trackIds.has(ev.track)) issues.push({ kind: "event", id: ev.id, message: `Its track "${ev.track}" does not exist.` });
    if (ev.category && !categoryIds.has(ev.category)) issues.push({ kind: "event", id: ev.id, message: `Its category "${ev.category}" does not exist.` });
    if (ev.parent && (!eventIds.has(ev.parent) || ev.parent === ev.id)) issues.push({ kind: "event", id: ev.id, message: `Its parent "${ev.parent}" does not exist.` });
    if (ev.ongoing && ev.end !== undefined) issues.push({ kind: "event", id: ev.id, message: "It has both an end and “ongoing”." });
    const periodEnd = spanOf(d.startP).end;
    if (d.end !== undefined) {
      events.push({ ev, start: d.start, end: d.end, point: false, approx: d.approx, startP: d.startP, endP: d.endP });
    } else if (ev.ongoing) {
      events.push({ ev, start: d.start, end: Math.max(now, periodEnd), point: false, approx: d.approx, startP: d.startP });
    } else {
      events.push({ ev, start: d.start, end: periodEnd, point: true, approx: d.approx, startP: d.startP });
    }
  }

  const eras: REra[] = [];
  const bands: string[] = [];
  for (const d of datedEras) {
    const band = d.item.band ?? DEFAULT_BAND;
    if (!bands.includes(band)) bands.push(band);
    eras.push({
      era: d.item,
      start: d.start,
      end: d.end ?? Math.max(now, spanOf(d.startP).end),
      open: d.end === undefined,
      approx: d.approx,
      band,
      startP: d.startP,
      endP: d.endP,
    });
  }

  const min = Number.isFinite(earliest) ? earliest : now - 400;
  const max = Math.max(now, Number.isFinite(latest) ? latest : now);

  let axisCal = set.defaultCal;
  const axisId = doc.view?.axis?.calendar;
  if (axisId) {
    const c = set.cals.get(axisId);
    if (c) axisCal = c;
    else issues.push({ kind: "timeline", message: `The axis calendar "${axisId}" does not exist.` });
  }

  return { doc, set, now, hasNow, events, eras, bands, issues, extent: { min, max }, axisCal };
}

/** A slug that is unique among `taken`: "battle-of-greyfields", "battle-of-greyfields-2". */
export function uniqueId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48)
      .replace(/-+$/, "") || "item";
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) {
    const id = `${base.slice(0, 44)}-${i}`;
    if (!used.has(id)) return id;
  }
}

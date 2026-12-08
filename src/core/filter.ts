// What the page leaves out for now: whole tracks, whole categories. It is a way of looking at a timeline, never a
// change to it, so nothing here is saved with the document.

import type { TimelineDoc, TimelineEvent } from "./types";

/** Stands for the events without a track, or without a category. */
export const NONE = "";

/** Ids of the tracks and categories that are hidden. Empty sets: everything shows. */
export interface Filter {
  tracks: ReadonlySet<string>;
  categories: ReadonlySet<string>;
}

export const NO_FILTER: Filter = { tracks: new Set(), categories: new Set() };

export function isFiltering(f: Filter): boolean {
  return f.tracks.size > 0 || f.categories.size > 0;
}

interface Keyer {
  track(ev: TimelineEvent): string;
  category(ev: TimelineEvent): string;
}

/** An event whose track or category does not exist counts as having none, as it does on the timeline. */
function keyer(doc: TimelineDoc): Keyer {
  const tracks = new Set((doc.tracks ?? []).map((t) => t.id));
  const categories = new Set((doc.categories ?? []).map((c) => c.id));
  return {
    track: (ev) => (ev.track !== undefined && tracks.has(ev.track) ? ev.track : NONE),
    category: (ev) => (ev.category !== undefined && categories.has(ev.category) ? ev.category : NONE),
  };
}

/** Everything that can be hidden, in the document's order; NONE comes last, and only when some event has none. */
export function filterKeys(doc: TimelineDoc): { tracks: string[]; categories: string[] } {
  const key = keyer(doc);
  const tracks = [...new Set((doc.tracks ?? []).map((t) => t.id))];
  const categories = [...new Set((doc.categories ?? []).map((c) => c.id))];
  if (doc.events.some((e) => key.track(e) === NONE)) tracks.push(NONE);
  if (doc.events.some((e) => key.category(e) === NONE)) categories.push(NONE);
  return { tracks, categories };
}

/** Whether an event shows under a filter. */
export function matcher(doc: TimelineDoc, f: Filter): (ev: TimelineEvent) => boolean {
  if (!isFiltering(f)) return () => true;
  const key = keyer(doc);
  return (ev) => !f.tracks.has(key.track(ev)) && !f.categories.has(key.category(ev));
}

/** Hides everything in `all` except `keep`. */
export function only(all: readonly string[], keep: Iterable<string>): Set<string> {
  const hidden = new Set(all);
  for (const k of keep) hidden.delete(k);
  return hidden;
}

/** Focuses one entry: it alone stays. Doing it again on the entry that already stands alone brings the rest back. */
export function toggleOnly(hidden: ReadonlySet<string>, all: readonly string[], key: string): Set<string> {
  const alone = !hidden.has(key) && all.every((k) => k === key || hidden.has(k));
  return alone ? new Set() : only(all, [key]);
}

/** Drops what the document no longer has, so a filter never hides something that cannot be brought back. */
export function prune(f: Filter, doc: TimelineDoc): Filter {
  if (!isFiltering(f)) return f;
  const keys = filterKeys(doc);
  const tracks = new Set(keys.tracks.filter((k) => f.tracks.has(k)));
  const categories = new Set(keys.categories.filter((k) => f.categories.has(k)));
  return tracks.size === f.tracks.size && categories.size === f.categories.size ? f : { tracks, categories };
}

export interface FilterCounts {
  /** Per track, the events the category filter leaves; what ticking that track adds. */
  tracks: Map<string, number>;
  /** Per category, the events the track filter leaves. */
  categories: Map<string, number>;
  shown: number;
  total: number;
}

export function filterCounts(doc: TimelineDoc, f: Filter): FilterCounts {
  const key = keyer(doc);
  const tracks = new Map<string, number>();
  const categories = new Map<string, number>();
  let shown = 0;
  for (const ev of doc.events) {
    const t = key.track(ev);
    const c = key.category(ev);
    const trackOn = !f.tracks.has(t);
    const categoryOn = !f.categories.has(c);
    if (categoryOn) tracks.set(t, (tracks.get(t) ?? 0) + 1);
    if (trackOn) categories.set(c, (categories.get(c) ?? 0) + 1);
    if (trackOn && categoryOn) shown++;
  }
  return { tracks, categories, shown, total: doc.events.length };
}

/**
 * The filter an address asks for: ?tracks=ilrakhan,behera&categories=war shows only those. Ids the document does not
 * have are ignored, and a list with none left filters nothing.
 */
export function filterFromLists(doc: TimelineDoc, tracks: string | null, categories: string | null): Filter {
  const keys = filterKeys(doc);
  const pick = (all: string[], list: string | null): Set<string> => {
    const keep = (list ?? "").split(",").map((s) => s.trim()).filter((s) => s !== NONE && all.includes(s));
    return keep.length ? only(all, keep) : new Set();
  };
  return { tracks: pick(keys.tracks, tracks), categories: pick(keys.categories, categories) };
}

/** One entry of the colour legend: a track or category whose colour some event is drawn in. */
export interface LegendEntry {
  group: "tracks" | "categories";
  key: string;
  name: string;
  color: string;
}

/**
 * What the colours on the timeline stand for, in the document's order: categories first, then tracks. An event takes
 * its own colour, else its category's, else its track's (as the timeline draws it), so an entry is listed only when
 * some event really is drawn in its colour.
 */
export function legendEntries(doc: TimelineDoc): LegendEntry[] {
  const key = keyer(doc);
  const categories = new Map((doc.categories ?? []).map((c) => [c.id, c]));
  const tracks = new Map((doc.tracks ?? []).map((t) => [t.id, t]));
  const used = { tracks: new Set<string>(), categories: new Set<string>() };
  for (const ev of doc.events) {
    if (ev.color) continue;
    const c = key.category(ev);
    if (c !== NONE && categories.get(c)?.color) used.categories.add(c);
    else {
      const t = key.track(ev);
      if (t !== NONE && tracks.get(t)?.color) used.tracks.add(t);
    }
  }
  const entries = (group: LegendEntry["group"], all: Map<string, { name: string; color?: string }>): LegendEntry[] =>
    [...all].filter(([id]) => used[group].has(id)).map(([id, x]) => ({ group, key: id, name: x.name, color: x.color! }));
  return [...entries("categories", categories), ...entries("tracks", tracks)];
}

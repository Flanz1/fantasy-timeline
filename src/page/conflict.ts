// What "Replace theirs" would overwrite. When a save hits the 409 conflict, the page fetches their version and the dialog
// lists, in a few short lines, what their copy has that yours would replace. Pure: no DOM, no API calls of its own.

import type { TimelineDoc } from "../core/types";

export const NO_THEIRS = "Couldn't load their version.";

/** How many names a line spells out. */
const NAMES = 3;
/** How many lines the dialog shows. */
const LINES = 5;

interface Item {
  id: string;
  name?: string;
}

/** The same JSON whatever the order of the keys. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

const byId = (items: Item[] | undefined): Map<string, Item> => new Map((items ?? []).map((x) => [x.id, x]));
const label = (x: Item): string => `“${x.name || x.id}”`;

export interface Changes {
  added: string[];
  changed: string[];
  removed: string[];
}

/**
 * What differs between the lists of events (or eras) in their copy and the others. With `started` (the version your changes
 * build on), their changes are what differs from it; without it, everything their copy has that yours lacks or words
 * differently. Anything where their copy equals yours is left out: replacing it loses nothing.
 */
export function listChanges(started: Item[] | undefined | null, theirs: Item[] | undefined, yours: Item[] | undefined): Changes {
  const t = byId(theirs);
  const y = byId(yours);
  const s = started ? byId(started) : null;
  const out: Changes = { added: [], changed: [], removed: [] };
  for (const [id, item] of t) {
    const mine = y.get(id);
    const before = s ? s.get(id) : mine;
    if (mine && stable(mine) === stable(item)) continue;
    if (s ? !before : !mine) out.added.push(label(item));
    else if (!s || stable(before) !== stable(item)) out.changed.push(label(item));
  }
  if (s) {
    for (const [id, item] of s) if (!t.has(id) && y.has(id)) out.removed.push(label(item));
  }
  return out;
}

function line(n: number, noun: string, verb: string, names: string[]): string {
  const shown = names.slice(0, NAMES).join(", ");
  const more = names.length > NAMES ? ` and ${names.length - NAMES} more` : "";
  return `${n} ${noun}${n === 1 ? "" : "s"} they ${verb}: ${shown}${more}`;
}

/** Everything in the document except the two lists, which are compared by item. */
const rest = (d: TimelineDoc): string => stable({ ...d, events: undefined, eras: undefined });

/** The few lines that say what their copy has that yours would overwrite. `started`: the version your changes build on, if known. */
export function lossLines(started: TimelineDoc | null, theirs: TimelineDoc, yours: TimelineDoc): string[] {
  const lines: string[] = [];
  const kinds = [
    ["event", listChanges(started?.events, theirs.events, yours.events)],
    ["era", listChanges(started?.eras, theirs.eras, yours.eras)],
  ] as const;
  for (const [noun, c] of kinds) {
    if (c.added.length) lines.push(line(c.added.length, noun, "added", c.added));
    if (c.changed.length) lines.push(line(c.changed.length, noun, "changed", c.changed));
    if (c.removed.length) lines.push(line(c.removed.length, noun, "removed", c.removed));
  }
  const other = started ? rest(started) !== rest(theirs) && rest(theirs) !== rest(yours) : rest(theirs) !== rest(yours);
  if (other) lines.push("Other settings of the timeline (title, tracks, calendars…) differ");
  if (!lines.length) return ["Nothing in their copy differs from yours."];
  return lines.length > LINES ? [...lines.slice(0, LINES - 1), `…and ${lines.length - LINES + 1} more kinds of change`] : lines;
}

/**
 * The lines for the conflict dialog. `current` is the newer file's blob sha from the API's 409 body: without it (GitHub's own
 * 409 or 422) there is nothing to load. `load` reads their version; when it can't, the dialog says so.
 */
export async function conflictDetails(opts: {
  body: Record<string, unknown>;
  load: () => Promise<TimelineDoc | null>;
  started: TimelineDoc | null;
  yours: TimelineDoc;
}): Promise<string[]> {
  if (typeof opts.body.current !== "string" || !opts.body.current) return [NO_THEIRS];
  try {
    const theirs = await opts.load();
    return theirs ? lossLines(opts.started, theirs, opts.yours) : [NO_THEIRS];
  } catch {
    return [NO_THEIRS];
  }
}

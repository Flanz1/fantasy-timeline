// The name every event and era must have. No DOM, so it can be tested alone.

import type { TimelineDoc } from "../core/types";

/** Ids of the events and eras whose name is missing or blank. The API refuses a timeline that has any. */
export function unnamed(doc: TimelineDoc): string[] {
  const blank = (x: { id: string; name?: unknown }) => typeof x.name !== "string" || !x.name.trim();
  return [...doc.events.filter(blank), ...(doc.eras ?? []).filter(blank)].map((x) => x.id);
}

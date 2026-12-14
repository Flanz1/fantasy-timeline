// What is wrong with a timeline, in words: the edit dock's overview and the About dialog both list it, each with its
// own markup. Nothing here touches the page.

/** One thing that could not be placed, or is worth a look: the id of the event, era or calendar, and what is wrong. */
export interface IssueLine {
  id?: string;
  message: string;
}

export interface IssueSummary {
  /** "3 things could not be placed on the timeline:" */
  heading: string;
  /** The first six, each as "id: what is wrong". */
  lines: string[];
  /** "…and 4 more.", or null. */
  more: string | null;
}

const SHOWN = 6;

export const countOf = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

function summary(list: readonly IssueLine[], noun: string, what: string): IssueSummary | null {
  if (!list.length) return null;
  return {
    heading: `${countOf(list.length, noun)} ${what}`,
    lines: list.slice(0, SHOWN).map((p) => `${p.id ? `${p.id}: ` : ""}${p.message}`),
    more: list.length > SHOWN ? `…and ${list.length - SHOWN} more.` : null,
  };
}

/** Content that could not be placed on the timeline. Null when there is none. */
export const errorSummary = (list: readonly IssueLine[]): IssueSummary | null => summary(list, "thing", "could not be placed on the timeline:");

/** Content that is odd but harmless. Null when there is none. */
export const warningSummary = (list: readonly IssueLine[]): IssueSummary | null => summary(list, "note", "worth a look (saving is still fine):");

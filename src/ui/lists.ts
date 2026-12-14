// The lists that name events the timeline has no room to write out: what a "+N events" button stands for, the periods
// behind a lane's "+N periods…" chip, and (src/ui/search.ts) what a search found. The first half shapes plain data
// from the timeline; the second is the floating panel that shows it. Every name reaches the page as text.

import type { CalendarRt } from "../core/calendar";
import { formatSpanCompact, formatYearCompact, formatYearsCompact } from "../core/format";
import type { REvent, Resolved } from "../core/model";
import { h } from "../shared/dom";
import { icon } from "./icons";
import { placeBy } from "./popover";

export interface ListRow {
  id: string;
  /** The full name: a row wraps, it never cuts a name short. */
  name: string;
  /** Under the name: the date, then what the list does not already say (the track, the category). */
  meta: string;
  /** The colour of the dot; null for an event with none, which gets a ring. */
  color: string | null;
}

export interface ListSection {
  title: string;
  rows: ListRow[];
}

export interface ListData {
  title: string;
  subtitle: string;
  sections: ListSection[];
}

/** The events behind one "+N events" button, as src/view tells them (GroupInfo). */
export interface GroupData {
  trackName: string;
  /** First and last day the group covers, inclusive. */
  start: number;
  end: number;
  hidden: readonly REvent[];
  labelled: readonly REvent[];
}

/** The periods of a lane that are not drawn (PeriodsInfo). */
export interface PeriodsData {
  trackName: string;
  /** The visible window, in days. */
  start: number;
  end: number;
  periods: readonly REvent[];
}

/** The heading for events that have no category, in a list sorted by it. */
export const NO_CATEGORY = "No category";
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const heading = (...parts: string[]): string => parts.filter(Boolean).join(" · ");

/** When an event is, short, in the calendar of the axis: "904 PA", "910 – 919 PA", "since 922 PA". */
export function eventWhen(e: REvent, cal: CalendarRt): string {
  if (e.startP.label) return e.startP.label;
  const circa = e.approx ? "c. " : "";
  if (e.ev.ongoing) return `since ${circa}${formatYearCompact(cal, cal.yearOf(e.start))}`;
  return circa + formatSpanCompact(cal, e.start, e.end);
}

/**
 * One row: the event's full name, its date and category. `track` adds its track, for a list that spans tracks;
 * `category: false` leaves the category out, for a list already sorted by it.
 */
export function eventRow(r: Resolved, e: REvent, opts: { track?: boolean; category?: boolean } = {}): ListRow {
  const category = r.doc.categories?.find((c) => c.id === e.ev.category);
  const track = r.doc.tracks?.find((t) => t.id === e.ev.track);
  const meta = [eventWhen(e, r.axisCal), opts.track ? (track?.name ?? "") : "", opts.category === false ? "" : (category?.name ?? NO_CATEGORY)];
  // The colour the timeline draws it in: its own, else its category's; a period also takes its track's.
  const color = e.ev.color ?? category?.color ?? (e.point ? undefined : track?.color);
  return { id: e.ev.id, name: e.ev.name, meta: heading(...meta), color: color ?? null };
}

/** The list behind a "+N events" button: first what has no label on the track, then what has. */
export function groupList(r: Resolved, g: GroupData): ListData {
  const n = g.hidden.length + g.labelled.length;
  const sections: ListSection[] = [];
  const add = (title: string, list: readonly REvent[]) => {
    if (list.length) sections.push({ title: `${title} (${list.length})`, rows: list.map((e) => eventRow(r, e)) });
  };
  add("Without a label on the track", g.hidden);
  add("Labelled on the track", g.labelled);
  return {
    title: heading(g.trackName, formatSpanCompact(r.axisCal, g.start, g.end)),
    subtitle: `${plural(n, "event starts", "events start")} here`,
    sections,
  };
}

/** What the back button of the details says after an event was chosen from a group: "904 – 905 PA, 12 events". */
export function groupSummary(r: Resolved, g: GroupData): string {
  return `${formatSpanCompact(r.axisCal, g.start, g.end)}, ${plural(g.hidden.length + g.labelled.length, "event")}`;
}

/** The list behind a lane's "+N periods…" chip: by category, in the document's order; those with none come last. */
export function periodList(r: Resolved, p: PeriodsData): ListData {
  const known = new Map((r.doc.categories ?? []).map((c) => [c.id, c.name]));
  const by = new Map<string, REvent[]>();
  for (const e of p.periods) {
    const key = e.ev.category !== undefined && known.has(e.ev.category) ? e.ev.category : "";
    by.set(key, [...(by.get(key) ?? []), e]);
  }
  const sections: ListSection[] = [];
  for (const [id, name] of [...known, ["", NO_CATEGORY] as [string, string]]) {
    const list = by.get(id);
    if (list) sections.push({ title: `${name} (${list.length})`, rows: list.map((e) => eventRow(r, e, { category: false })) });
  }
  // The window in view, in whole years, and no wider than the timeline itself.
  const from = Math.max(Math.ceil(p.start), r.extent.min);
  const to = Math.min(Math.floor(p.end) - 1, r.extent.max);
  const range = from <= to ? formatYearsCompact(r.axisCal, from, to) : formatYearsCompact(r.axisCal, Math.floor(p.start), Math.floor(p.start));
  return {
    title: heading(p.trackName, "periods"),
    subtitle: `${p.periods.length} running through ${range}, not drawn at this zoom`,
    sections,
  };
}

// ---- the panel -----------------------------------------------------------------

/** A row as a button: a dot in the event's colour (a ring when it has none), its full name, then the small print. */
export function rowButton(row: ListRow, current: boolean, onPick: (id: string) => void): HTMLButtonElement {
  const dot = h("span", { class: row.color ? "ldot" : "ldot none" });
  // A data colour, set as a property: it never reaches the page as markup.
  if (row.color) dot.style.backgroundColor = row.color;
  return h(
    "button",
    { class: "lrow", type: "button", "data-id": row.id, "aria-current": current ? "true" : undefined, onclick: () => onPick(row.id) },
    dot,
    h("span", { class: "ltext" }, h("span", { class: "lname" }, row.name), h("span", { class: "lmeta" }, row.meta)),
  );
}

/** Up, Down, Home and End move through the rows of a list. Returns false for any other key. */
export function rowKeys(list: HTMLElement, e: KeyboardEvent): boolean {
  const rows = [...list.querySelectorAll<HTMLButtonElement>("button.lrow")];
  const at = rows.indexOf(document.activeElement as HTMLButtonElement);
  let next: number;
  if (e.key === "ArrowDown") next = Math.min(at + 1, rows.length - 1);
  else if (e.key === "ArrowUp") next = at - 1;
  else if (e.key === "Home") next = 0;
  else if (e.key === "End") next = rows.length - 1;
  else return false;
  if (next < 0 || !rows[next]) return false;
  e.preventDefault();
  rows[next].focus();
  return true;
}

export interface ListOpen {
  data: ListData;
  /** What opened the list: it stays beside it, and gets the focus back when the list closes. */
  opener: HTMLElement;
  /** Names what the list is of, so pressing its opener again closes it instead of opening it anew. */
  key: string;
  /** The id of the selected event, to mark its row. */
  current: string | null;
  /** The part of the page the list stays over (the timeline, not the details beside it). */
  within?: () => DOMRect;
  onPick(id: string): void;
}

export interface ListPanel {
  open(o: ListOpen): void;
  close(): void;
  /** Marks the row of the selected event. */
  mark(id: string | null): void;
  /** Puts the panel beside its opener again, after the page changed shape. */
  place(): void;
  readonly isOpen: boolean;
}

const MAX_HEIGHT = 460;

/**
 * The floating panel for a group or a lane's periods: a popover, so Escape and a click outside close it. `rest` is
 * where the focus goes when the panel closes and what opened it is no longer in the page.
 */
export function wireListPanel(panel: HTMLElement, rest: () => HTMLElement): ListPanel {
  let now: ListOpen | null = null;
  /** The list a press on its own opener is about to close (a press outside a popover closes it): the click of that press must not open it again. */
  let pressed = "";
  const isOpen = () => panel.matches(":popover-open");
  const place = () => {
    if (now && isOpen()) placeBy(panel, now.opener, { within: now.within?.(), maxHeight: MAX_HEIGHT });
  };

  document.addEventListener(
    "pointerdown",
    (e) => {
      pressed = now && isOpen() && e.button === 0 && e.target instanceof Node && now.opener.contains(e.target) ? now.key : "";
    },
    true,
  );
  // A press that never became a click (dragged off, cancelled) must not swallow a later Enter or Space on the opener:
  // a click from the keyboard has no press before it, but it always has a key.
  const forget = () => {
    pressed = "";
  };
  document.addEventListener("keydown", forget, true);
  document.addEventListener("pointercancel", forget, true);
  panel.addEventListener("toggle", (e) => {
    if ((e as ToggleEvent).newState !== "closed") return;
    const was = now;
    now = null;
    panel.replaceChildren();
    // The focus goes back to what opened the list, unless it has already gone somewhere else.
    if (!was || (document.activeElement && document.activeElement !== document.body)) return;
    (was.opener.isConnected && was.opener.getClientRects().length ? was.opener : rest()).focus({ preventScroll: true });
  });
  panel.addEventListener("keydown", (e) => {
    rowKeys(panel, e);
  });

  return {
    open(o) {
      // The click that asks for it again is the click that just closed it. Only that one: closed with Escape, the
      // next click opens it, however soon.
      const closedIt = !isOpen() && pressed === o.key;
      pressed = "";
      if (closedIt) return;
      now = o;
      const close = h("button", { class: "text icon", type: "button", "aria-label": "Close", title: "Close (Esc)", onclick: () => panel.hidePopover() }, icon("close"));
      panel.replaceChildren(
        h("div", { class: "lhead" }, h("div", null, h("h2", { id: "list-title" }, o.data.title), h("p", { class: "muted small" }, o.data.subtitle)), close),
        h(
          "div",
          { class: "lbody" },
          ...o.data.sections.flatMap((s) => [h("h3", null, s.title), ...s.rows.map((row) => rowButton(row, row.id === o.current, (id) => now?.onPick(id)))]),
        ),
      );
      if (!isOpen()) panel.showPopover();
      place();
      (panel.querySelector<HTMLElement>('.lrow[aria-current="true"]') ?? panel.querySelector<HTMLElement>(".lrow") ?? close).focus({ preventScroll: true });
    },
    close() {
      if (isOpen()) panel.hidePopover();
    },
    mark(id) {
      for (const row of panel.querySelectorAll<HTMLElement>(".lrow")) {
        if (row.dataset.id === id) row.setAttribute("aria-current", "true");
        else row.removeAttribute("aria-current");
      }
    },
    place,
    get isOpen() {
      return isOpen();
    },
  };
}

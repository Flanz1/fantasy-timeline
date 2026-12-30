// The Chronicle: the timeline's events as a list to read, oldest first, with a section for every year something starts
// in. The first half shapes plain data from the timeline; the second builds the list and keeps one row open, the
// selected event's, with what is known about it. Every name reaches the page as text.

import type { CalendarRt } from "../core/calendar";
import { formatDuration, formatRange, formatYearCompact, formatYearSpan, formatYearsCompact } from "../core/format";
import type { REvent, Resolved } from "../core/model";
import { h } from "../shared/dom";
import { icon } from "./icons";
import { eventRow, eventWhen, NO_CATEGORY, type ListData, type ListSection } from "./lists";
import { isPhone } from "./popover";

export interface ChronEntry {
  id: string;
  /** The full name: a row wraps, it never cuts a name short. */
  name: string;
  /** Under the name: a period's dates and how long it ran, then the track and the category. */
  meta: string;
  /** The colour the timeline draws it in; null for an event with none. */
  color: string | null;
  /** A moment, a period that has ended, or one that is still going. */
  kind: "event" | "period" | "ongoing";
  /** Importance 4 and up is written bold, 1 and under quietly, as on the timeline. */
  tone: "strong" | "plain" | "quiet";
}

export interface ChronYear {
  kind: "year";
  /** The year as the axis calendar counts it (`CalendarRt.yearOf`), which is not always the number people write. */
  year: number;
  label: string;
  /** How many of the entries are moments, and how many are periods that begin this year. */
  events: number;
  periods: number;
  entries: ChronEntry[];
}

export type ChronItem =
  | { kind: "era"; id: string; name: string; when: string; color: string | null }
  /** A few years in a row in which nothing starts. */
  | { kind: "gap"; text: string }
  | ChronYear;

export interface ChronData {
  items: ChronItem[];
  /** How many events the list holds, and how many the timeline has. */
  shown: number;
  total: number;
}

/** Up to this many skipped years are named in a line of their own; a longer silence shows in the year headings. */
const GAP_MAX = 10;

const importance = (e: REvent): number => e.ev.importance ?? 3;
const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const byId = (a: REvent, b: REvent): number => (a.ev.id < b.ev.id ? -1 : a.ev.id > b.ev.id ? 1 : 0);
const byWeight = (a: REvent, b: REvent): number => importance(b) - importance(a) || a.start - b.start || byId(a, b);

/** What a row says about when: nothing for a moment dated to the year its section is headed with. */
function entryWhen(e: REvent, cal: CalendarRt): string {
  if (e.startP.label) return e.startP.label;
  const fine = e.startP.precision !== "year" || (e.endP !== undefined && e.endP.precision !== "year");
  if (e.ev.ongoing) return `${e.approx ? "began about this year · " : ""}still going`;
  if (e.point) {
    if (!fine) return e.approx ? "about this year" : "";
    return (e.approx ? "c. " : "") + formatRange(cal, e.start, e.end, e.startP.precision);
  }
  const years = cal.yearOf(e.end) - cal.yearOf(e.start);
  const long = fine ? formatDuration(cal, e.start, e.end) : years > 0 ? formatYearSpan(cal, e.start, e.end) : "";
  return [eventWhen(e, cal), long].filter(Boolean).join(" · ");
}

function entryOf(r: Resolved, e: REvent): ChronEntry {
  const row = eventRow(r, e, { track: true });
  const category = r.doc.categories?.find((c) => c.id === e.ev.category);
  const track = r.doc.tracks?.find((t) => t.id === e.ev.track);
  const rank = importance(e);
  return {
    id: row.id,
    name: row.name,
    meta: [entryWhen(e, r.axisCal), track?.name ?? "", category?.name ?? ""].filter(Boolean).join(" · "),
    color: row.color,
    kind: e.ev.ongoing ? "ongoing" : e.point ? "event" : "period",
    tone: rank >= 4 ? "strong" : rank <= 1 ? "quiet" : "plain",
  };
}

/**
 * The reading list of `shown` (the events the filter leaves): a section for each year of the axis calendar in which
 * something starts, oldest first. Within a year the weightiest come first, then the earliest, then the tracks in the
 * timeline's order. Before the year an era of `bands` begins in comes its heading (and before the first year, the
 * eras in force then); a few skipped years get a line saying so.
 */
export function chronicleOf(r: Resolved, shown: readonly REvent[], opts: { bands?: readonly string[]; filtered?: boolean } = {}): ChronData {
  const cal = r.axisCal;
  const trackAt = new Map((r.doc.tracks ?? []).map((t, i) => [t.id, i]));
  const lane = (e: REvent): number => trackAt.get(e.ev.track ?? "") ?? trackAt.size;
  const byYear = new Map<number, REvent[]>();
  for (const e of shown) {
    const y = cal.yearOf(e.start);
    const list = byYear.get(y);
    if (list) list.push(e);
    else byYear.set(y, [e]);
  }
  const years = [...byYear.keys()].sort((a, b) => a - b);
  const bands = opts.bands ?? r.bands;
  const eras = r.eras
    .filter((e) => bands.includes(e.band))
    .map((e) => ({ e, from: cal.yearOf(e.start), to: e.open ? Infinity : cal.yearOf(e.end) }))
    .sort((a, b) => a.from - b.from || bands.indexOf(a.e.band) - bands.indexOf(b.e.band));

  const items: ChronItem[] = [];
  let prev: number | null = null;
  for (const y of years) {
    const skipped = prev === null ? 0 : y - prev - 1;
    if (prev !== null && skipped >= 1 && skipped <= GAP_MAX) {
      const span = skipped === 1 ? formatYearCompact(cal, prev + 1) : formatYearsCompact(cal, cal.yearStart(prev + 1), cal.yearStart(y - 1));
      items.push({ kind: "gap", text: `${span}: no events${opts.filtered ? " with this filter" : ""}` });
    }
    for (const { e, from, to } of eras) {
      if (prev === null ? from > y || to < y : from <= prev || from > y) continue;
      const circa = e.approx ? "c. " : "";
      const when = e.open ? `${circa}${formatYearCompact(cal, from)} – present` : circa + formatYearsCompact(cal, e.start, e.end);
      items.push({ kind: "era", id: e.era.id, name: e.era.name, when, color: e.era.color ?? null });
    }
    const list = byYear.get(y)!.sort((a, b) => importance(b) - importance(a) || a.start - b.start || lane(a) - lane(b) || byId(a, b));
    const events = list.filter((e) => e.point && !e.ev.ongoing).length;
    items.push({ kind: "year", year: y, label: formatYearCompact(cal, y), events, periods: list.length - events, entries: list.map((e) => entryOf(r, e)) });
    prev = y;
  }
  return { items, shown: shown.length, total: r.events.length };
}

/**
 * The periods of `shown` that began before `year` and still run in it: those that end in it, and the rest. What else
 * was going on, which a list of what starts each year does not say.
 */
export function underWay(r: Resolved, shown: readonly REvent[], year: number): { ending: REvent[]; running: REvent[] } {
  const cal = r.axisCal;
  const ending: REvent[] = [];
  const running: REvent[] = [];
  for (const e of shown) {
    if ((e.point && !e.ev.ongoing) || cal.yearOf(e.start) >= year) continue;
    const to = e.ev.ongoing ? Infinity : cal.yearOf(e.end);
    if (to < year) continue;
    (to === year ? ending : running).push(e);
  }
  return { ending: ending.sort(byWeight), running: running.sort(byWeight) };
}

/** The list behind "N periods under way in 904 PA…": first those that end that year, then the rest by category. */
export function underWayList(r: Resolved, shown: readonly REvent[], year: number): ListData {
  const { ending, running } = underWay(r, shown, year);
  const label = formatYearCompact(r.axisCal, year);
  const sections: ListSection[] = [];
  if (ending.length) sections.push({ title: `Ending in ${label} (${ending.length})`, rows: ending.map((e) => eventRow(r, e, { track: true })) });
  const known = new Map((r.doc.categories ?? []).map((c) => [c.id, c.name]));
  const by = new Map<string, REvent[]>();
  for (const e of running) {
    const key = e.ev.category !== undefined && known.has(e.ev.category) ? e.ev.category : "";
    by.set(key, [...(by.get(key) ?? []), e]);
  }
  for (const [id, name] of [...known, ["", NO_CATEGORY] as [string, string]]) {
    const list = by.get(id);
    if (list) sections.push({ title: `${name} (${list.length})`, rows: list.map((e) => eventRow(r, e, { track: true, category: false })) });
  }
  const n = ending.length + running.length;
  return {
    title: `Under way in ${label}`,
    subtitle: n === 1 ? "1 period that began earlier" : `${n.toLocaleString("en")} periods that began earlier`,
    sections,
  };
}

// ---- the list ------------------------------------------------------------------

export interface ChronicleHost {
  data(): ChronData;
  /** The id of the selected event: its row is the open one. */
  selected(): string | null;
  select(id: string | null): void;
  /** Fills the open row with what is known about its event. */
  details(el: HTMLElement, id: string): void;
  /** The year at the top of the list changed (null: the list is empty). */
  onYear(year: number | null): void;
  showOnTimeline(): void;
  /** Takes the filter off: asked for where it leaves nothing to list. */
  showAll(): void;
}

export interface Chronicle {
  /** Builds the list again with the selected event's row open, scrolled to its start, or to `year` when one is given. */
  render(year?: number | null): void;
  /** Empties it, so nothing is left running in a list nobody sees. */
  clear(): void;
  /** Opens the selected event's row and closes any other. A row that has just opened is brought into sight. */
  sync(): void;
  /** Brings an event's row into sight; false when the list has no row for it. */
  show(id: string): boolean;
  has(id: string): boolean;
  /** Scrolls to a year, or to the first one after it that has a section. `focus` puts the focus on its heading. */
  goYear(year: number, focus?: boolean): void;
  /** The year whose section is at the top of the list. */
  topYear(): number | null;
  /** Where the focus rests in the list: the open row, else the first row in sight (the list itself when it is empty). */
  rest(): HTMLElement;
}

interface Section {
  year: number;
  el: HTMLElement;
  head: HTMLElement;
  rows: HTMLButtonElement[];
}

/**
 * The first year that starts on `day` or after it. `day` is read off the timeline's window, and the log scale gives a
 * day back a hair early or late: it is taken to the whole day it stands for, or a year that has only just begun is missed.
 */
export function firstWholeYear(cal: CalendarRt, day: number): number {
  const from = Math.round(day);
  const y = cal.yearOf(from);
  return cal.yearStart(y) < from ? y + 1 : y;
}

/** How far under the top edge a section must still reach to count as the one being read. */
const TOP_SLACK = 40;

function glyph(entry: ChronEntry): HTMLElement {
  const mark = entry.kind === "event" ? h("span", { class: entry.color ? "fc-dot" : "fc-dot none" }) : h("span", { class: entry.kind === "ongoing" ? "fc-bar going" : "fc-bar" });
  // A data colour, set as one property that takes nothing but a colour: the stylesheet draws with currentColor.
  if (entry.color) mark.style.color = entry.color;
  return h("span", { class: "fc-g" }, mark);
}

export function wireChronicle(root: HTMLElement, host: ChronicleHost): Chronicle {
  let sections: Section[] = [];
  let rows: HTMLButtonElement[] = [];
  const items = new Map<string, HTMLElement>();
  /** The id of the row that is open. */
  let open: string | null = null;
  /** The one row Tab stops at; the arrow keys move between the rows. */
  let stop: HTMLButtonElement | null = null;
  let told: number | null | undefined;
  /** Where the list was left when a row was brought into sight: -1 when it has not been, or not by this file. */
  let settled = -1;

  const rowOf = (id: string | null): HTMLButtonElement | null => (id ? ((items.get(id)?.firstElementChild as HTMLButtonElement | null) ?? null) : null);
  const idOf = (row: Element): string => (row.parentElement as HTMLElement).dataset.id ?? "";

  // ---- where the list is scrolled to ----

  /** The first section that still reaches under the top edge: the one being read. */
  const topIndex = (): number => {
    if (!sections.length) return -1;
    const edge = root.getBoundingClientRect().top + TOP_SLACK;
    let lo = 0;
    let hi = sections.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sections[mid].el.getBoundingClientRect().bottom > edge) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  const topYear = (): number | null => sections[topIndex()]?.year ?? null;
  const tell = () => {
    const year = topYear();
    if (year === told) return;
    told = year;
    host.onYear(year);
  };

  const firstInSight = (): HTMLButtonElement | null => {
    const at = topIndex();
    if (at < 0) return null;
    const top = root.getBoundingClientRect().top;
    for (const s of sections.slice(at, at + 2)) {
      for (const row of s.rows) if (row.getBoundingClientRect().top >= top) return row;
    }
    return sections[at].rows.at(-1) ?? null;
  };
  const setStop = (row: HTMLButtonElement | null) => {
    if (stop === row) return;
    if (stop) stop.tabIndex = -1;
    stop = row;
    if (row) row.tabIndex = 0;
  };
  const rove = () => setStop(rowOf(open) ?? firstInSight());

  /** The room a year's heading takes at the top: at phone width it is a bar that stays there, over the rows. */
  const headRoom = (el: Element): number => (isPhone() ? ((el.closest(".fc-year")?.querySelector<HTMLElement>(".fc-yh")?.offsetHeight ?? 0) + 4) : 8);

  /** Scrolls only as far as it takes to show all of `el`, or its start when it is taller than the list. */
  const keepInSight = (el: Element) => {
    const r = el.getBoundingClientRect();
    const c = root.getBoundingClientRect();
    const top = c.top + headRoom(el);
    if (r.top < top) root.scrollTop += r.top - top;
    else if (r.bottom > c.bottom - 8) root.scrollTop += Math.min(r.bottom - c.bottom + 8, r.top - top);
  };
  /** In sight already: only as far as it takes to show all of it. Out of sight: a quarter of the way down. */
  const bring = (el: Element) => {
    const r = el.getBoundingClientRect();
    const c = root.getBoundingClientRect();
    if (r.bottom < c.top || r.top > c.bottom) root.scrollTop += r.top - c.top - Math.max(headRoom(el), Math.min(140, c.height * 0.25));
    else keepInSight(el);
  };

  // The details of the open row grow as they arrive (the wiki note, the globe). While the reader has not scrolled
  // since the row came into sight, it is kept in sight.
  const grown = new ResizeObserver(() => {
    const item = open ? items.get(open) : undefined;
    if (!item || root.scrollTop !== settled) return;
    keepInSight(item);
    settled = root.scrollTop;
  });
  const bringItem = (item: Element) => {
    bring(item);
    settled = root.scrollTop;
  };

  // ---- building it ----

  const rowEl = (entry: ChronEntry, section: Section): HTMLElement => {
    const chevron = icon("chevron-right");
    chevron.classList.add("fc-chev");
    const row = h(
      "button",
      { class: entry.tone === "plain" ? "fc-row" : `fc-row ${entry.tone}`, type: "button", tabIndex: -1, "aria-expanded": "false" },
      glyph(entry),
      h("span", { class: "fc-t" }, h("span", { class: "fc-n" }, entry.name), entry.meta ? h("span", { class: "fc-m" }, entry.meta) : null),
      chevron,
    );
    const item = h("li", { class: "fc-item", "data-id": entry.id }, row);
    items.set(entry.id, item);
    rows.push(row);
    section.rows.push(row);
    return item;
  };

  const yearEl = (y: ChronYear, level: "h2" | "h3"): HTMLElement => {
    const head = h(
      level,
      { class: "fc-yh", tabIndex: -1 },
      y.label,
      " ",
      y.events ? h("small", null, plural(y.events, "event")) : null,
      y.periods ? h("small", null, plural(y.periods, "period begins", "periods begin")) : null,
    );
    // A plain section, not a named one: a landmark for every year would bury the page's own.
    const el = h("section", { class: "fc-year", "data-year": String(y.year) }, head);
    const section: Section = { year: y.year, el, head, rows: [] };
    el.append(h("ul", { class: "fc-list" }, ...y.entries.map((entry) => rowEl(entry, section))));
    sections.push(section);
    return el;
  };

  const eraEl = (era: Extract<ChronItem, { kind: "era" }>): HTMLElement => {
    const el = h("h2", { class: "fc-era" }, era.name, " ", h("span", { class: "muted" }, era.when));
    // A data colour: only what the browser reads as a colour is handed to the stylesheet.
    if (era.color && CSS.supports("color", era.color)) el.style.setProperty("--c", era.color);
    return el;
  };

  /** Opens or closes a row in the page; the selection itself is the host's. */
  const setOpen = (id: string | null) => {
    grown.disconnect();
    settled = -1;
    if (open) {
      const was = items.get(open);
      was?.classList.remove("open");
      was?.querySelector(".fc-more")?.remove();
      rowOf(open)?.setAttribute("aria-expanded", "false");
    }
    const item = id ? items.get(id) : undefined;
    open = item ? id : null;
    if (!item || !id) return;
    const more = h("div", { class: "fc-more" });
    host.details(more, id);
    more.append(h("div", { class: "fc-act" }, h("button", { class: "ghost", type: "button", onclick: () => host.showOnTimeline() }, "Show on timeline")));
    item.classList.add("open");
    item.append(more);
    rowOf(id)?.setAttribute("aria-expanded", "true");
    grown.observe(more);
  };

  /** Scrolls to a year's section, or to the first one after it; null when the list has none. */
  const toYear = (year: number): Section | null => {
    if (!sections.length) return null;
    let at = sections.findIndex((s) => s.year >= year);
    if (at < 0) at = sections.length - 1;
    const section = sections[at];
    // The heading of an era that begins with this year comes along; so does the line about the years skipped,
    // when the year asked for is one of them.
    let first: Element = section.el;
    while (first.previousElementSibling?.classList.contains("fc-era")) first = first.previousElementSibling;
    if (section.year !== year && first.previousElementSibling?.classList.contains("fc-gap")) first = first.previousElementSibling;
    root.scrollTop += first.getBoundingClientRect().top - root.getBoundingClientRect().top - (first === section.el ? 0 : 8);
    return section;
  };

  const render = (year?: number | null) => {
    const data = host.data();
    sections = [];
    rows = [];
    items.clear();
    open = null;
    stop = null;
    const col = h("div", { class: "fc-col" });
    if (!data.shown) {
      col.append(
        h(
          "div",
          { class: "fc-empty" },
          h("p", null, data.total ? "No events match the filter." : "This timeline has no events yet."),
          data.total ? h("button", { class: "ghost", type: "button", onclick: () => host.showAll() }, "Show all") : null,
        ),
      );
    } else {
      const n = data.shown === data.total ? plural(data.total, "event") : `${data.shown.toLocaleString("en")} of ${plural(data.total, "event")}`;
      col.append(h("p", { class: "fc-top muted small" }, `${n}, oldest first`));
      // The years come under the eras; a timeline without eras has the years one level up.
      const level = data.items.some((it) => it.kind === "era") ? "h3" : "h2";
      for (const it of data.items) col.append(it.kind === "year" ? yearEl(it, level) : it.kind === "era" ? eraEl(it) : h("p", { class: "fc-gap" }, it.text));
    }
    // What had the focus in the old list goes with it: the focus stays in the list.
    const hadFocus = root.contains(document.activeElement);
    root.replaceChildren(col);
    root.scrollTop = 0;
    setOpen(host.selected());
    // Built again where it was, before the tab stop is chosen: it is a row that is in sight there.
    if (year !== undefined && year !== null) toYear(year);
    rove();
    if (hadFocus) (stop ?? root).focus({ preventScroll: true });
    tell();
  };

  // ---- pointer and keys ----

  root.addEventListener("click", (e) => {
    const row = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".fc-row") : null;
    if (!row) return;
    const id = idOf(row);
    // Not every browser moves the focus to a button that is clicked.
    row.focus({ preventScroll: true });
    host.select(id === open ? null : id);
  });
  root.addEventListener("focusin", (e) => {
    if (e.target instanceof HTMLButtonElement && e.target.classList.contains("fc-row")) setStop(e.target);
  });
  root.addEventListener("keydown", (e) => {
    // AltGr (Ctrl+Alt on Windows) and Option (Alt on macOS) type [ and ] on European keyboards.
    const typed = e.altKey && !e.metaKey && (e.key === "[" || e.key === "]");
    if (((e.altKey || e.ctrlKey || e.metaKey) && !typed) || !(e.target instanceof Element)) return;
    // [ and ] step through the rows as they do through the events of the timeline.
    if (e.key === "[" || e.key === "]") {
      if (!rows.length) return;
      const at = rows.indexOf(rowOf(open)!);
      const next = at < 0 ? firstInSight() : rows[(at + (e.key === "]" ? 1 : -1) + rows.length) % rows.length];
      if (!next) return;
      e.preventDefault();
      host.select(idOf(next));
      next.focus({ preventScroll: true });
      return;
    }
    const row = e.target.closest<HTMLButtonElement>(".fc-row");
    if (!row) return;
    const at = rows.indexOf(row);
    let next: number;
    if (e.key === "ArrowDown") next = at + 1;
    else if (e.key === "ArrowUp") next = at - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else return;
    e.preventDefault();
    const to = rows[next];
    if (!to) return;
    to.focus({ preventScroll: true });
    keepInSight(to.parentElement!);
  });

  let frame = 0;
  let settle = 0;
  root.addEventListener(
    "scroll",
    () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tell);
      // Once the list has stopped: Tab comes in at a row that is in sight.
      clearTimeout(settle);
      settle = window.setTimeout(() => {
        if (!root.contains(document.activeElement)) rove();
      }, 120);
    },
    { passive: true },
  );

  return {
    render,
    clear() {
      // Nothing that was waiting on a scroll reports a year once the list is gone.
      cancelAnimationFrame(frame);
      clearTimeout(settle);
      sections = [];
      rows = [];
      items.clear();
      grown.disconnect();
      open = null;
      stop = null;
      told = undefined;
      root.replaceChildren();
    },
    sync() {
      const id = host.selected();
      const next = id && items.has(id) ? id : null;
      if (next === open) return;
      // Closing the row above the one being opened takes its details out of the page: what was pressed stays where
      // it is under the pointer.
      const anchor = rowOf(next) ?? rowOf(open);
      const before = anchor?.getBoundingClientRect().top ?? 0;
      setOpen(next);
      if (anchor) {
        root.scrollTop += anchor.getBoundingClientRect().top - before;
        bringItem(anchor.parentElement!);
        // Tab comes back in at the row that opened, or at the one that has just closed.
        setStop(anchor);
      }
      tell();
    },
    show(id) {
      const item = items.get(id);
      if (!item) return false;
      bringItem(item);
      tell();
      return true;
    },
    has: (id) => items.has(id),
    goYear(year, focus = false) {
      const section = toYear(year);
      if (!section) return;
      if (focus) section.head.focus({ preventScroll: true });
      if (!root.contains(document.activeElement) || focus) rove();
      tell();
    },
    topYear,
    rest: () => stop ?? root,
  };
}

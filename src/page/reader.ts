// Reading the timeline: the details beside it (closed until something is selected), the lists behind the "+N events"
// buttons and the "+N periods…" chips, Search events, Jump to year and About. The view tells this file what was
// pressed; this file opens the panels of src/ui with plain data and sends the choices back to the view. With the
// Chronicle showing in place of the timeline (src/page/chronicle.ts), a choice goes to its list instead.

import { matcher, NO_FILTER } from "../core/filter";
import { formatYearCompact } from "../core/format";
import { aboutDialog, aboutLabel } from "../ui/about";
import { icon } from "../ui/icons";
import { parseYear, wireJump } from "../ui/jump";
import { eventRow, groupList, groupSummary, periodList, wireListPanel } from "../ui/lists";
import { isPhone } from "../ui/popover";
import { searchEvents, wireSearch } from "../ui/search";
import type { GroupInfo, TimelineView } from "../view/timeline";
import { wireViewMode } from "./chronicle";
import { $ } from "./env";

/** A little longer than the view takes to glide to what `reveal` asked for. */
const GLIDE_MS = 320;

export interface Reader {
  /** The timeline or the filter changed: what the search found and what About says may have, too. */
  refresh(): void;
  /** The selection changed, edit mode did, or the details were drawn again. */
  sync(): void;
  /** The page shows the Chronicle, or is about to: its rows open with the details, so there are none beside it. */
  inChronicle(): boolean;
}

export function wireReader({ view, editing, redraw }: { view: TimelineView; editing: () => boolean; /** Draws the details again, then calls `sync()`. */ redraw: () => void }): Reader {
  const stage = view.root;
  const selectedEvent = () => (view.selection?.type === "event" ? view.selection.id : null);
  /** Where the focus rests when a panel closes: the timeline, or the Chronicle's list when that is showing. */
  const rest = (): HTMLElement => (mode.chronicle ? mode.rest() : view.canvas);
  const toCanvas = () => rest().focus({ preventScroll: true });

  // ---- details: Close, Previous, Next ------------------------------------------

  const closeDetails = () => {
    view.select(null);
    toCanvas();
  };
  $("details-close").onclick = closeDetails;
  $("details-prev").onclick = () => view.step(-1);
  $("details-next").onclick = () => view.step(1);
  // Escape closes the details from wherever the focus is (the canvas does it itself), except while typing in a field
  // or with a dialog, menu or list open: there it closes that.
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || editing() || !view.selection || e.target === view.canvas) return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
    if (document.querySelector("dialog[open], [popover]:popover-open")) return;
    e.preventDefault();
    closeDetails();
  });

  // ---- the lists behind "+N events" and "+N periods…" ---------------------------

  const lists = wireListPanel($("list-panel"), rest);
  const mode = wireViewMode({ view, editing, lists, changed: redraw });
  const within = () => stage.getBoundingClientRect();
  const backButton = $("details-back");
  /** The group the selected event was chosen from, at phone width: the details offer the way back to its list. */
  let back: { track: string | null; start: number; end: number; label: string; id: string } | null = null;

  const syncBack = () => {
    if (back && back.id !== selectedEvent()) back = null;
    backButton.hidden = !back;
    if (!back) return;
    backButton.replaceChildren(icon("chevron-left"), back.label);
    backButton.setAttribute("aria-label", `Back to the list: ${back.label}`);
  };

  /** Selects what was chosen in a list. Beside a sidebar the list stays open; over a phone's sheet it makes way. */
  const pickFrom = (group: GroupInfo | null) => (id: string) => {
    const sel = { type: "event" as const, id };
    back = null;
    if (isPhone()) {
      if (group) back = { track: group.track, start: group.start, end: group.end, label: groupSummary(view.resolved, group), id };
      lists.close();
    }
    view.select(sel);
    view.reveal(sel);
    lists.mark(id);
    syncBack();
  };
  const openGroup = (g: GroupInfo, opener: HTMLElement) =>
    lists.open({ data: groupList(view.resolved, g), opener, key: `group|${g.track ?? ""}|${g.start}|${g.end}`, current: selectedEvent(), within, onPick: pickFrom(g) });
  view.onGroup = openGroup;
  view.onPeriods = (p, opener) =>
    lists.open({ data: periodList(view.resolved, p), opener, key: `periods|${p.track ?? ""}`, current: selectedEvent(), within, onPick: pickFrom(null) });
  // Zooming or filtering regroups the events: a list still open would name a group that is no longer there.
  view.onRepack = () => queueMicrotask(() => lists.close());
  backButton.onclick = () => {
    if (!back) return;
    const g = view.groupAt(back.track, back.start, back.end);
    if (g) openGroup(g, backButton);
    else {
      // The zoom changed since: there is no such group to go back to.
      back = null;
      syncBack();
    }
  };

  // The details opening, closing or changing size changes the room the timeline has: keep what is selected in sight,
  // and the open list beside what opened it.
  let settle = 0;
  let glide = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(settle);
    settle = requestAnimationFrame(() => {
      if (view.selection) view.reveal(view.selection);
      lists.place();
      // Once more when the timeline has glided to what is selected, and the list's opener with it.
      clearTimeout(glide);
      glide = window.setTimeout(() => lists.place(), GLIDE_MS);
    });
  }).observe(stage);

  // ---- Search events -------------------------------------------------------------

  const searchInput = $<HTMLInputElement>("search");
  const search = wireSearch(searchInput, $("search-panel"), {
    find(query) {
      const r = view.resolved;
      const found = searchEvents(r.events, matcher(r.doc, view.filter), query);
      return { rows: found.hits.map((e) => eventRow(r, e, { track: true })), total: found.total, hidden: found.hidden };
    },
    current: selectedEvent,
    pick(id) {
      const sel = { type: "event" as const, id };
      if (mode.chronicle) mode.show(id);
      else {
        view.select(sel);
        view.reveal(sel);
      }
      syncBack();
      // Chosen from the list, the focus was on a row that is gone now.
      if (document.activeElement !== searchInput) toCanvas();
    },
    showAll: () => view.setFilter(NO_FILTER),
  });

  // ---- Jump to year --------------------------------------------------------------

  wireJump($<HTMLFormElement>("jump"), $<HTMLInputElement>("year"), $("year-error"), {
    read(text) {
      const r = view.resolved;
      const cal = r.axisCal;
      const year = (day: number) => formatYearCompact(cal, cal.yearOf(day));
      const day = parseYear(text, r.set, cal);
      if (day === null) return { error: `Enter a year, like ${year(r.now)}.` };
      if (cal.yearOf(day) < cal.yearOf(r.extent.min) || cal.yearOf(day) > cal.yearOf(r.extent.max)) {
        return { error: `This timeline runs from ${year(r.extent.min)} to ${year(r.extent.max)}.` };
      }
      return { day };
    },
    go(day) {
      if (mode.chronicle) return mode.goDay(day);
      // The zoom stays; the year comes a quarter of the way in from the left, with what follows it in view.
      view.showDay(day, 0.25);
      toCanvas();
    },
  });

  // ---- About ---------------------------------------------------------------------

  const about = $("about");
  const errors = () => view.resolved.issues.filter((i) => i.severity === "error");
  about.onclick = () => {
    const r = view.resolved;
    aboutDialog({
      title: r.doc.title,
      description: r.doc.description,
      events: r.events.length,
      eras: r.eras.length,
      errors: errors(),
      warnings: r.issues.filter((i) => i.severity === "warning"),
    });
  };

  return {
    refresh() {
      mode.sync();
      search.refresh();
      // A dot on About when something could not be placed, and its name says so: never the dot alone.
      const n = errors().length;
      const label = aboutLabel(n);
      about.toggleAttribute("data-alert", n > 0);
      about.setAttribute("aria-label", label);
      about.title = label;
    },
    sync() {
      mode.sync();
      syncBack();
      lists.mark(selectedEvent());
    },
    inChronicle: () => mode.chronicle,
  };
}

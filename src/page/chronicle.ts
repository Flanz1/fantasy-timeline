// Timeline or Chronicle: which of the two the page shows, the switch in the find bar that chooses, and what the two
// share. The Chronicle (src/ui/chronicle.ts) lists the events the timeline draws, under the same filter, with the same
// event selected; switching keeps the place in time. The timeline stays laid out behind the Chronicle (hidden, not
// removed), so it keeps its size, its zoom and where it was.

import { parseDate, spanOf } from "../core/calendar";
import { isFiltering, NO_FILTER } from "../core/filter";
import { formatYearCompact } from "../core/format";
import { tryStorage } from "../core/storage";
import { h } from "../shared/dom";
import { chronicleOf, underWay, underWayList, wireChronicle } from "../ui/chronicle";
import type { ListPanel } from "../ui/lists";
import { isPhone } from "../ui/popover";
import { renderInfo } from "../view/infobox";
import type { TimelineView } from "../view/timeline";
import { $, embedded, params, root, VIEW_STORE } from "./env";

type Shown = "timeline" | "chronicle";
const isShown = (v: unknown): v is Shown => v === "timeline" || v === "chronicle";

/**
 * What the page opens as. A link that says (`?view=`) wins, then what the reader last chose. Otherwise a phone opens
 * on the Chronicle, which reads better there, unless the link is to a place on the timeline (`?event=`, `?from=&to=`,
 * `?scale=`); anything wider opens on the Timeline.
 */
function opening(): Shown {
  const asked = params.get("view");
  if (isShown(asked)) return asked;
  const kept = tryStorage(() => localStorage.getItem(VIEW_STORE), null);
  if (isShown(kept)) return kept;
  const linked = params.has("event") || params.has("scale") || (params.has("from") && params.has("to"));
  return isPhone() && !linked ? "chronicle" : "timeline";
}

export interface ViewMode {
  /** The page shows the Chronicle, or is about to. Never in an embed, never while editing: both are the Timeline's. */
  readonly chronicle: boolean;
  /** The selection, the timeline, the filter or edit mode changed: shows the right one of the two, up to date. */
  sync(): void;
  /** Selects an event and brings its row into sight. */
  show(id: string): void;
  /** Scrolls the list to the year of `day`, and puts the focus on its heading. */
  goDay(day: number): void;
  /** Where the focus rests in the list. */
  rest(): HTMLElement;
}

export function wireViewMode(o: {
  view: TimelineView;
  editing: () => boolean;
  lists: ListPanel;
  /** The reader chose the other one: the details open or close with it. Ends in a `sync()`. */
  changed: () => void;
}): ViewMode {
  const { view, lists } = o;
  const stage = view.root;
  const pane = $("chronicle");
  const chip = $<HTMLButtonElement>("under");
  const buttons: Record<Shown, HTMLElement> = { timeline: $("view-timeline"), chronicle: $("view-chronicle") };

  let chosen = opening();
  /** What the page shows now. */
  let on = false;
  /** What the list was last built from: another timeline or another filter, and it is built again. */
  let drawn: { resolved: unknown; filter: unknown } | null = null;
  /** The year the list opened on. Left there, going back leaves the timeline exactly where it was. */
  let entered: number | null = null;
  /** The year at the top of the list. */
  let year: number | null = null;

  const wanted = () => !embedded && !o.editing() && chosen === "chronicle";
  const selected = () => (view.selection?.type === "event" ? view.selection.id : null);
  const yearLabel = (y: number) => formatYearCompact(view.resolved.axisCal, y);

  const list = wireChronicle(pane, {
    data: () => chronicleOf(view.resolved, view.shownEvents(), { bands: view.showEras ? view.visibleBands() : [], filtered: isFiltering(view.filter) }),
    selected,
    select: (id) => view.select(id ? { type: "event", id } : null),
    details: (el, id) => renderInfo(el, view.resolved, { type: "event", id }, { bare: true }),
    onYear(y) {
      year = y;
      // A list of what was under way in the year before would no longer say what the button does.
      lists.close();
      paintChip();
    },
    showOnTimeline: () => choose("timeline"),
    showAll: () => view.setFilter(NO_FILTER),
  });

  // ---- "N periods under way in 904 PA…" -----------------------------------------

  /** What else is going on: the periods that began before the year at the top of the list and still run through it. */
  function paintChip(): void {
    chip.hidden = year === null;
    if (year === null) return;
    const { ending, running } = underWay(view.resolved, view.shownEvents(), year);
    const n = ending.length + running.length;
    const count = n.toLocaleString("en");
    const what = n === 1 ? "period" : "periods";
    const name = `${count} ${what} under way in ${yearLabel(year)}`;
    chip.disabled = n === 0;
    // The words go where there is no room for them (the stylesheet hides .w); the name stays whole.
    chip.replaceChildren(h("span", null, count, h("span", { class: "w" }, ` ${what}`), " under way", h("span", { class: "w" }, ` in ${yearLabel(year)}`), n ? "…" : ""));
    chip.setAttribute("aria-label", n ? `${name}…` : name);
    chip.title = name;
  }
  chip.onclick = () => {
    if (year === null) return;
    lists.open({
      data: underWayList(view.resolved, view.shownEvents(), year),
      opener: chip,
      key: `under|${year}`,
      current: selected(),
      within: () => pane.getBoundingClientRect(),
      onPick(id) {
        lists.close();
        show(id);
        list.rest().focus({ preventScroll: true });
      },
    });
  };

  // ---- the two, and going between them --------------------------------------------

  /** The first day of the range the timeline itself asks to open on (`view.range`), if it names one. */
  function ownStart(): number | null {
    const range = view.resolved.doc.view?.range;
    if (!range) return null;
    try {
      return spanOf(parseDate(range.start, view.resolved.set)).start;
    } catch {
      return null;
    }
  }

  /** Where the list opens: the first whole year in the timeline's window. */
  function leftYear(): number {
    const r = view.resolved;
    const cal = r.axisCal;
    const { start, end } = view.visibleDays();
    // The timeline opens with a margin before its own range. The list starts with the range, not with the margin.
    const own = ownStart();
    if (own !== null && own >= start && own - start <= (end - start) * 0.2) return cal.yearOf(own);
    const from = Math.min(Math.max(start, r.extent.min), r.extent.max);
    const y = cal.yearOf(Math.floor(from));
    return cal.yearStart(y) < from ? y + 1 : y;
  }

  /** Runs `fn` once the timeline knows its width: a page that opens on the Chronicle asks before it has been laid out. */
  function whenSized(fn: () => void): void {
    if (view.w) return fn();
    const seen = new ResizeObserver(() => {
      if (!view.w) return;
      seen.disconnect();
      fn();
    });
    seen.observe(stage);
  }

  function build(): void {
    drawn = { resolved: view.resolved, filter: view.filter };
    list.render();
  }

  function paint(): void {
    root.classList.toggle("chronicle", on);
    stage.inert = on;
    pane.hidden = !on;
    buttons.timeline.setAttribute("aria-pressed", String(!on));
    buttons.chronicle.setAttribute("aria-pressed", String(on));
  }

  function apply(): void {
    lists.close();
    if (wanted()) {
      on = true;
      paint();
      build();
      entered = null;
      const id = selected();
      if (id && list.show(id)) entered = list.topYear();
      else {
        whenSized(() => {
          // Still as it was built, and not scrolled since: the reader has not been anywhere yet.
          if (!on || pane.scrollTop !== 0) return;
          list.goYear(leftYear());
          entered = list.topYear();
        });
      }
      return;
    }
    const top = list.topYear();
    on = false;
    paint();
    list.clear();
    drawn = null;
    year = null;
    chip.hidden = true;
    const sel = view.selection;
    // The selected event comes into view (once more when the details have opened beside the timeline: reader.ts).
    if (sel) view.reveal(sel);
    else if (top !== null && top !== entered) view.showDay(view.resolved.axisCal.yearStart(top), 0.25, false);
  }

  function choose(next: Shown): void {
    if (next === chosen) return;
    chosen = next;
    tryStorage(() => localStorage.setItem(VIEW_STORE, next), undefined);
    o.changed();
  }
  buttons.timeline.onclick = () => choose("timeline");
  buttons.chronicle.onclick = () => choose("chronicle");

  function sync(): void {
    if (wanted() !== on) return apply();
    if (!on) return;
    const id = selected();
    if (drawn?.resolved !== view.resolved || drawn.filter !== view.filter || (id !== null && !list.has(id) && view.shownEvents().some((e) => e.ev.id === id))) {
      // Built again where it was: the year at the top stays at the top.
      const top = list.topYear();
      build();
      if (top !== null) list.goYear(top);
    }
    list.sync();
    paintChip();
  }

  function show(id: string): void {
    view.select({ type: "event", id });
    // Already selected, nothing has moved yet: its row comes into sight all the same.
    list.show(id);
  }

  return {
    get chronicle() {
      return wanted();
    },
    sync,
    show,
    goDay: (day) => list.goYear(view.resolved.axisCal.yearOf(day), true),
    rest: () => list.rest(),
  };
}

// Search events: finds events by their full name, among those the filter shows, whether or not the timeline has room
// to write them out at this zoom. The matching is a plain function; the rest is the field and its floating results.

import type { REvent } from "../core/model";
import type { TimelineEvent } from "../core/types";
import { h } from "../shared/dom";
import { rowButton, rowKeys, type ListRow } from "./lists";

/** How many results the list shows. */
export const SEARCH_CAP = 40;

export interface SearchFound {
  /** The first `cap` matches the filter shows, in order of time. */
  hits: REvent[];
  /** How many matches the filter shows in all. */
  total: number;
  /** How many more the filter hides. */
  hidden: number;
}

/** Events whose name has `query` in it, whatever the case. `shows` says whether the filter shows an event. */
export function searchEvents(events: readonly REvent[], shows: (ev: TimelineEvent) => boolean, query: string, cap = SEARCH_CAP): SearchFound {
  const q = query.trim().toLowerCase();
  if (!q) return { hits: [], total: 0, hidden: 0 };
  const hits: REvent[] = [];
  let hidden = 0;
  for (const e of events) {
    if (!e.ev.name.toLowerCase().includes(q)) continue;
    if (shows(e.ev)) hits.push(e);
    else hidden++;
  }
  hits.sort((a, b) => a.start - b.start || a.end - b.end || (a.ev.id < b.ev.id ? -1 : a.ev.id > b.ev.id ? 1 : 0));
  return { hits: hits.slice(0, cap), total: hits.length, hidden };
}

/** What the results say above the rows: "3 events", "First 40 of 112 events". */
export function searchSummary(shown: number, total: number): string {
  return shown < total ? `First ${shown} of ${total} events` : `${total} ${total === 1 ? "event" : "events"}`;
}

export interface SearchHost {
  find(query: string): { rows: ListRow[]; total: number; hidden: number };
  /** The id of the selected event, to mark its row. */
  current(): string | null;
  pick(id: string): void;
  /** Clears the filter. */
  showAll(): void;
}

export function wireSearch(input: HTMLInputElement, panel: HTMLElement, host: SearchHost): { refresh(): void; close(): void } {
  const field = input.closest<HTMLElement>(".search") ?? input;
  const isOpen = () => panel.matches(":popover-open");
  const close = () => {
    if (isOpen()) panel.hidePopover();
  };
  const pick = (id: string) => {
    close();
    host.pick(id);
  };

  const render = () => {
    const query = input.value.trim();
    if (!query) return close();
    const { rows, total, hidden } = host.find(query);
    const current = host.current();
    if (rows.length) {
      panel.replaceChildren(
        h("p", { class: "lsum muted small", role: "status" }, searchSummary(rows.length, total)),
        h("div", { class: "lbody" }, ...rows.map((row) => rowButton(row, row.id === current, pick))),
      );
    } else {
      panel.replaceChildren(
        h(
          "div",
          { class: "lempty", role: "status" },
          h("p", null, `No event has “${query}” in its name.`),
          hidden ? h("p", { class: "muted small" }, `${hidden} ${hidden === 1 ? "match is" : "matches are"} hidden by the filter.`) : null,
          hidden
            ? h(
                "button",
                {
                  class: "ghost",
                  type: "button",
                  onclick: () => {
                    host.showAll();
                    render();
                    panel.querySelector<HTMLElement>(".lrow")?.focus({ preventScroll: true });
                  },
                },
                "Show all",
              )
            : null,
        ),
      );
    }
    if (!isOpen()) panel.showPopover();
    // Under the field, at least as wide as a result needs, and never taller than the room under it.
    const r = field.getBoundingClientRect();
    const w = Math.min(Math.max(r.width, 360), window.innerWidth - 16);
    panel.style.width = `${Math.round(w)}px`;
    panel.style.left = `${Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8)))}px`;
    panel.style.top = `${Math.round(r.bottom + 6)}px`;
    panel.style.maxHeight = `${Math.round(Math.max(120, Math.min(460, window.innerHeight - r.bottom - 14)))}px`;
  };

  /** Set while the focus is handed back to the field after Escape, which must not open the results again. */
  let quiet = false;
  input.addEventListener("input", render);
  input.addEventListener("focus", () => {
    if (!quiet) render();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen()) {
      // The first Escape closes the results and keeps what was typed.
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      if (!isOpen()) render();
      const first = panel.querySelector<HTMLElement>(".lrow, button");
      if (first) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    } else if (e.key === "Enter") {
      if (!isOpen()) render();
      const first = panel.querySelector<HTMLElement>(".lrow");
      if (first?.dataset.id) pick(first.dataset.id);
    }
  });
  panel.addEventListener("keydown", (e) => {
    const firstRow = panel.querySelector(".lrow, button");
    if (e.key === "Escape" || (e.key === "ArrowUp" && document.activeElement === firstRow)) {
      e.preventDefault();
      quiet = e.key === "Escape";
      if (quiet) close();
      input.focus({ preventScroll: true });
      quiet = false;
    } else rowKeys(panel, e);
  });
  // A click anywhere else, or the focus leaving for somewhere else, closes the results.
  document.addEventListener("pointerdown", (e) => {
    if (isOpen() && !panel.contains(e.target as Node) && !field.contains(e.target as Node)) close();
  });
  const left = (e: FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    if (to && !panel.contains(to) && !field.contains(to)) close();
  };
  input.addEventListener("focusout", left);
  panel.addEventListener("focusout", left);

  return {
    refresh() {
      if (isOpen()) render();
    },
    close,
  };
}

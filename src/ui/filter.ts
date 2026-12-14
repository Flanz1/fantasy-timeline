// The Filter panel: a popover by the Filter… button with one tick box per track and per category, and an Only button
// beside each to show it alone. It is also where the colours are explained: each category's row carries its swatch.
// It changes what the page shows, never the timeline.

import { filterCounts, filterKeys, isFiltering, NONE, NO_FILTER, toggleOnly, type Filter } from "../core/filter";
import type { TimelineDoc } from "../core/types";
import { h } from "../shared/dom";
import { placeBy } from "./popover";

export interface FilterHost {
  doc(): TimelineDoc;
  get(): Filter;
  set(f: Filter): void;
}

type Group = "tracks" | "categories";

interface Row {
  group: Group;
  key: string;
  box: HTMLInputElement;
  count: HTMLElement;
}

export function wireFilter(button: HTMLButtonElement, panel: HTMLElement, host: FilterHost): { refresh(): void } {
  let rows: Row[] = [];
  let summary: HTMLElement | null = null;
  let all: HTMLButtonElement | null = null;
  let keys = { tracks: [] as string[], categories: [] as string[] };

  const change = (group: Group, hidden: Set<string>): void => {
    host.set({ ...host.get(), [group]: hidden });
  };

  const section = (group: Group, title: string, names: Map<string, { name: string; color?: string }>): HTMLElement | null => {
    // One entry is nothing to choose between.
    if (keys[group].length < 2) return null;
    const none = group === "tracks" ? "No track" : "No category";
    return h(
      "fieldset",
      null,
      h("legend", null, title),
      ...keys[group].map((key) => {
        const item = key === NONE ? { name: none, color: undefined } : names.get(key)!;
        const box = h("input", {
          type: "checkbox",
          onchange: () => {
            const hidden = new Set(host.get()[group]);
            if (box.checked) hidden.delete(key);
            else hidden.add(key);
            change(group, hidden);
          },
        });
        const count = h("span", { class: "fcount muted" });
        rows.push({ group, key, box, count });
        // Categories are what the colours stand for, so every one of their rows has a swatch: a ring for a category
        // with no colour, and for the events with no category. A track only has one when it has a colour.
        const swatch = item.color || group === "categories" ? h("span", { class: item.color ? "swatch" : "swatch none" }) : null;
        // A data colour, set as a property: it never reaches the page as markup.
        if (swatch && item.color) swatch.style.background = item.color;
        return h(
          "div",
          { class: "frow" },
          h("label", { class: "check" }, box, swatch, h("span", { class: "fname" }, item.name), count),
          h("button", { class: "text", type: "button", "aria-label": `Show only ${item.name}`, title: `Show only ${item.name}`, onclick: () => change(group, toggleOnly(host.get()[group], keys[group], key)) }, "Only"),
        );
      }),
    );
  };

  const build = (): void => {
    const doc = host.doc();
    keys = filterKeys(doc);
    rows = [];
    summary = h("span", { class: "fsum muted small", role: "status" });
    all = h("button", { class: "text", type: "button", onclick: () => host.set(NO_FILTER) }, "Show all");
    const tracks = section("tracks", "Tracks", new Map((doc.tracks ?? []).map((t) => [t.id, t])));
    const coloured = (doc.categories ?? []).some((c) => c.color);
    const categories = section("categories", coloured ? "Categories and their colours" : "Categories", new Map((doc.categories ?? []).map((c) => [c.id, c])));
    panel.replaceChildren(
      h("div", { class: "fhead" }, h("h2", null, "Filter"), summary, all),
      tracks || categories ? h("div", { class: "fcols" }, tracks, categories) : h("p", { class: "muted small" }, "This timeline has no tracks or categories to filter by."),
    );
  };

  const refresh = (): void => {
    const f = host.get();
    const on = isFiltering(f);
    const open = panel.matches(":popover-open");
    // The timeline changed under the open panel (the saved version arrived, say): list what it has now.
    if (open) {
      const now = filterKeys(host.doc());
      if (String(now.tracks) !== String(keys.tracks) || String(now.categories) !== String(keys.categories)) build();
    }
    const counts = on || open ? filterCounts(host.doc(), f) : null;
    const label = on && counts ? `Filter… (showing ${counts.shown} of ${counts.total} events)` : "Filter…";
    button.setAttribute("aria-label", label);
    button.title = label;
    button.toggleAttribute("data-on", on);
    // The words on the button, where it has any: how much is showing while a filter is on.
    const words = button.querySelector(".w");
    if (words) words.textContent = on && counts ? `${counts.shown} of ${counts.total}` : "Filter…";
    if (!open || !counts) return;
    for (const row of rows) {
      row.box.checked = !f[row.group].has(row.key);
      row.count.textContent = String(counts[row.group].get(row.key) ?? 0);
    }
    if (summary) summary.textContent = on ? `${counts.shown} of ${counts.total} events` : `All ${counts.total} events`;
    if (all) {
      all.disabled = !on;
      all.title = on ? "" : "Everything is showing";
    }
  };

  panel.addEventListener("toggle", (e) => {
    const isOpen = (e as ToggleEvent).newState === "open";
    button.setAttribute("aria-expanded", String(isOpen));
    if (!isOpen) return;
    build();
    refresh();
    // Under the button, or above it where it sits at the bottom (an embed), and never taller than the room there is.
    placeBy(panel, button);
    panel.querySelector<HTMLElement>("input, button:not(:disabled)")?.focus();
  });

  refresh();
  return { refresh };
}

// The colour legend: a strip under the timeline naming what each event colour stands for. Each entry works as the
// filter's Only: click it to show that category (or track) alone, again to bring the rest back.

import { filterKeys, legendEntries, toggleOnly, type Filter, type LegendEntry } from "../core/filter";
import type { TimelineDoc } from "../core/types";
import { h } from "../view/dom";

export interface LegendHost {
  doc(): TimelineDoc;
  get(): Filter;
  set(f: Filter): void;
}

export function wireLegend(strip: HTMLElement, host: LegendHost): { refresh(): void } {
  let shape = "";
  let items: { entry: LegendEntry; button: HTMLButtonElement }[] = [];

  const build = (entries: LegendEntry[]): void => {
    items = entries.map((entry) => {
      const swatch = h("span", { class: "swatch" });
      // A data colour, set as a property: it never reaches the page as markup.
      swatch.style.setProperty("--sw", entry.color);
      const button = h(
        "button",
        {
          type: "button",
          class: "lchip",
          onclick: () => {
            const doc = host.doc();
            const f = host.get();
            host.set({ ...f, [entry.group]: toggleOnly(f[entry.group], filterKeys(doc)[entry.group], entry.key) });
          },
        },
        swatch,
        h("span", { class: "lname" }, entry.name),
      );
      return { entry, button };
    });
    strip.replaceChildren(...items.map((i) => i.button));
  };

  const refresh = (): void => {
    const entries = legendEntries(host.doc());
    const now = JSON.stringify(entries);
    if (now !== shape) {
      shape = now;
      build(entries);
    }
    strip.hidden = entries.length === 0;
    const f = host.get();
    for (const { entry, button } of items) {
      const hidden = f[entry.group].has(entry.key);
      const keys = filterKeys(host.doc())[entry.group];
      const alone = !hidden && keys.every((k) => k === entry.key || f[entry.group].has(k));
      const what = entry.group === "tracks" ? "tracks" : "categories";
      button.toggleAttribute("data-off", hidden);
      button.title = alone ? `Show all ${what} again` : `Show only ${entry.name}`;
      button.setAttribute("aria-label", `${entry.name}${hidden ? " (hidden)" : ""}: ${button.title}`);
    }
  };

  refresh();
  return { refresh };
}

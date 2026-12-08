// The colour legend: a strip under the timeline naming what each event colour stands for. Each entry works as the
// filter's Only: click it to show that category (or track) alone, again to bring the rest back.

import { filterKeys, legendEntries, toggleOnly, type Filter, type LegendEntry } from "../core/filter";
import type { TimelineDoc } from "../core/types";
import { h } from "../shared/dom";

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
    const all = filterKeys(host.doc());
    for (const { entry, button } of items) {
      const keys = all[entry.group];
      const hidden = f[entry.group].has(entry.key);
      button.toggleAttribute("data-off", hidden);
      // The only entry in its group: there is nothing to show it apart from, so it just names the colour.
      if (keys.length < 2) {
        button.title = entry.name;
        button.setAttribute("aria-label", entry.name);
        continue;
      }
      const alone = !hidden && keys.every((k) => k === entry.key || f[entry.group].has(k));
      button.title = alone ? `Show all ${entry.group} again` : `Show only ${entry.name}`;
      button.setAttribute("aria-label", `${entry.name}${hidden ? " (hidden)" : ""}: ${button.title}`);
    }
  };

  refresh();
  return { refresh };
}
